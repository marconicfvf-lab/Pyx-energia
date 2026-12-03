import { and, desc, eq, isNull, lt, sql, type SQL } from "drizzle-orm";
import {
  auditar,
  auditoriaTable,
  avisosTable,
  leadsTable,
  membrosTable,
  usuariosTable,
  type Acesso,
  type Tx,
} from "@workspace/db";

const nomeDoMembro = sql<string | null>`coalesce(${usuariosTable.nome}, ${usuariosTable.email})`;

function selecionarAvisos(tx: Tx) {
  return tx
    .select({
      id: avisosTable.id,
      tipo: avisosTable.tipo,
      leadId: avisosTable.leadId,
      leadNome: leadsTable.name,
      solicitanteNome: nomeDoMembro,
      criadoEm: avisosTable.criadoEm,
      resolvidoEm: avisosTable.resolvidoEm,
    })
    .from(avisosTable)
    .leftJoin(
      leadsTable,
      and(eq(leadsTable.id, avisosTable.leadId), eq(leadsTable.empresaId, avisosTable.empresaId)),
    )
    .leftJoin(
      membrosTable,
      and(
        eq(membrosTable.id, avisosTable.solicitanteMembroId),
        eq(membrosTable.empresaId, avisosTable.empresaId),
      ),
    )
    .leftJoin(usuariosTable, eq(usuariosTable.id, membrosTable.usuarioId));
}

export function listarAvisos(acesso: Acesso, filtro: { abertos?: boolean }) {
  return acesso.run((tx) => {
    const condicoes: SQL[] = [eq(avisosTable.empresaId, acesso.empresaId)];
    if (filtro.abertos) condicoes.push(isNull(avisosTable.resolvidoEm));
    return selecionarAvisos(tx)
      .where(and(...condicoes))
      .orderBy(desc(avisosTable.criadoEm), desc(avisosTable.id));
  });
}

/** Fecha o aviso; fechar de novo um aviso já fechado devolve o mesmo aviso. Null se não existe. */
export function resolverAviso(acesso: Acesso, avisoId: number) {
  return acesso.run(async (tx) => {
    const [atual] = await tx
      .select({ id: avisosTable.id, leadId: avisosTable.leadId, resolvidoEm: avisosTable.resolvidoEm })
      .from(avisosTable)
      .where(and(eq(avisosTable.id, avisoId), eq(avisosTable.empresaId, acesso.empresaId)))
      .for("update");
    if (!atual) return null;
    if (!atual.resolvidoEm) {
      await tx
        .update(avisosTable)
        .set({ resolvidoEm: sql`now()`, resolvidoPorMembroId: acesso.membroId })
        .where(and(eq(avisosTable.id, avisoId), eq(avisosTable.empresaId, acesso.empresaId)));
      await auditar(acesso, tx, {
        acao: "aviso.resolver",
        entidade: "aviso",
        entidadeId: avisoId,
        depois: { leadId: atual.leadId },
      });
    }
    const [aviso] = await selecionarAvisos(tx).where(eq(avisosTable.id, avisoId));
    return aviso ?? null;
  });
}

export function listarAuditoria(acesso: Acesso, filtro: { antesDe?: number; limite: number }) {
  return acesso.run((tx) => {
    const condicoes: SQL[] = [eq(auditoriaTable.empresaId, acesso.empresaId)];
    if (filtro.antesDe !== undefined) condicoes.push(lt(auditoriaTable.id, filtro.antesDe));
    return tx
      .select({
        id: auditoriaTable.id,
        quando: auditoriaTable.criadoEm,
        membroNome: nomeDoMembro,
        perfil: auditoriaTable.perfil,
        acao: auditoriaTable.acao,
        entidade: auditoriaTable.entidade,
        entidadeId: auditoriaTable.entidadeId,
        antes: auditoriaTable.antes,
        depois: auditoriaTable.depois,
      })
      .from(auditoriaTable)
      .leftJoin(
        membrosTable,
        and(eq(membrosTable.id, auditoriaTable.membroId), eq(membrosTable.empresaId, auditoriaTable.empresaId)),
      )
      .leftJoin(usuariosTable, eq(usuariosTable.id, membrosTable.usuarioId))
      .where(and(...condicoes))
      .orderBy(desc(auditoriaTable.id))
      .limit(filtro.limite);
  });
}
