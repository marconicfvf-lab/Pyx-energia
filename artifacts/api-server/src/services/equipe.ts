import { and, asc, count, eq, sql } from "drizzle-orm";
import {
  auditar,
  convitesTable,
  empresasTable,
  membrosTable,
  planosTable,
  usuariosTable,
  type Acesso,
  type Perfil,
  type Tx,
} from "@workspace/db";
import { convitePendente, LimiteDoPlano, TRAVA_CONVITES } from "./identidade";

export class MembroNaoEncontrado extends Error {
  constructor() {
    super("Membro não encontrado");
    this.name = "MembroNaoEncontrado";
  }
}

export class UltimoAdministrador extends Error {
  constructor() {
    super("A empresa precisa de ao menos um administrador ativo");
    this.name = "UltimoAdministrador";
  }
}

const TRAVA_ADMINISTRADORES = 6_102;

const colunasDoMembro = {
  id: membrosTable.id,
  usuarioId: membrosTable.usuarioId,
  nome: usuariosTable.nome,
  email: usuariosTable.email,
  perfil: membrosTable.perfil,
  ativo: membrosTable.ativo,
  criadoEm: membrosTable.criadoEm,
};

export function listarMembros(acesso: Acesso) {
  return acesso.run((tx) =>
    tx
      .select(colunasDoMembro)
      .from(membrosTable)
      .innerJoin(usuariosTable, eq(usuariosTable.id, membrosTable.usuarioId))
      .where(eq(membrosTable.empresaId, acesso.empresaId))
      .orderBy(asc(membrosTable.id)),
  );
}

export function listarConvitesPendentes(acesso: Acesso) {
  return acesso.run((tx) =>
    tx
      .select({
        id: convitesTable.id,
        email: convitesTable.email,
        perfil: convitesTable.perfil,
        expiraEm: convitesTable.expiraEm,
        criadoEm: convitesTable.criadoEm,
      })
      .from(convitesTable)
      .where(and(eq(convitesTable.empresaId, acesso.empresaId), convitePendente()))
      .orderBy(asc(convitesTable.id)),
  );
}

async function garantirLugarNoPlano(tx: Tx, empresaId: number): Promise<void> {
  const [plano] = await tx
    .select({ limiteUsuarios: planosTable.limiteUsuarios })
    .from(empresasTable)
    .innerJoin(planosTable, eq(planosTable.id, empresasTable.planoId))
    .where(eq(empresasTable.id, empresaId));
  if (!plano) throw new Error("Empresa não encontrada");
  if (plano.limiteUsuarios === null) return;
  const [ativos] = await tx
    .select({ n: count() })
    .from(membrosTable)
    .where(and(eq(membrosTable.empresaId, empresaId), eq(membrosTable.ativo, true)));
  const [pendentes] = await tx
    .select({ n: count() })
    .from(convitesTable)
    .where(and(eq(convitesTable.empresaId, empresaId), convitePendente()));
  if (ativos.n + pendentes.n >= plano.limiteUsuarios) throw new LimiteDoPlano();
}

async function revogarConvitesCriadosPor(acesso: Acesso, tx: Tx, membroId: number): Promise<void> {
  const revogados = await tx
    .update(convitesTable)
    .set({ revogadoEm: sql`now()` })
    .where(
      and(
        eq(convitesTable.empresaId, acesso.empresaId),
        eq(convitesTable.criadoPorMembroId, membroId),
        convitePendente(),
      ),
    )
    .returning({ id: convitesTable.id, revogadoEm: convitesTable.revogadoEm });
  for (const convite of revogados.sort((a, b) => a.id - b.id)) {
    await auditar(acesso, tx, {
      acao: "convite.revogado",
      entidade: "convite",
      entidadeId: convite.id,
      antes: { revogadoEm: null },
      depois: { revogadoEm: convite.revogadoEm },
    });
  }
}

export async function alterarMembro(
  acesso: Acesso,
  membroId: number,
  mudanca: { perfil?: Perfil; ativo?: boolean },
) {
  return acesso.run(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${TRAVA_CONVITES}::int, ${acesso.empresaId}::int)`);
    await tx.execute(sql`select pg_advisory_xact_lock(${TRAVA_ADMINISTRADORES}::int, ${acesso.empresaId}::int)`);

    const [atual] = await tx
      .select()
      .from(membrosTable)
      .where(and(eq(membrosTable.id, membroId), eq(membrosTable.empresaId, acesso.empresaId)))
      .for("update");
    if (!atual) throw new MembroNaoEncontrado();

    const perfil = mudanca.perfil ?? atual.perfil;
    const ativo = mudanca.ativo ?? atual.ativo;
    if (perfil !== atual.perfil || ativo !== atual.ativo) {
      if (ativo && !atual.ativo) await garantirLugarNoPlano(tx, acesso.empresaId);
      await tx.update(membrosTable).set({ perfil, ativo }).where(eq(membrosTable.id, atual.id));
      if (atual.perfil === "administrador" && atual.ativo && (perfil !== "administrador" || !ativo)) {
        const [restantes] = await tx
          .select({ n: count() })
          .from(membrosTable)
          .where(
            and(
              eq(membrosTable.empresaId, acesso.empresaId),
              eq(membrosTable.perfil, "administrador"),
              eq(membrosTable.ativo, true),
            ),
          );
        if (restantes.n === 0) throw new UltimoAdministrador();
      }
      await auditar(acesso, tx, {
        acao: "membro.alterado",
        entidade: "membro",
        entidadeId: atual.id,
        antes: { perfil: atual.perfil, ativo: atual.ativo },
        depois: { perfil, ativo },
      });
      if (atual.ativo && !ativo) await revogarConvitesCriadosPor(acesso, tx, atual.id);
    }

    const [membro] = await tx
      .select(colunasDoMembro)
      .from(membrosTable)
      .innerJoin(usuariosTable, eq(usuariosTable.id, membrosTable.usuarioId))
      .where(eq(membrosTable.id, atual.id));
    return membro;
  });
}
