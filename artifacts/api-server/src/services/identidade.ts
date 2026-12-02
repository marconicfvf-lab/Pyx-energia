import { randomBytes } from "node:crypto";
import { and, asc, count, eq, gt, isNull, ne, sql } from "drizzle-orm";
import {
  auditar,
  CONFIGURACOES_PADRAO,
  ConfiguracoesEmpresa,
  convitesTable,
  empresasTable,
  membrosTable,
  perfilMembroValues,
  planosTable,
  plataforma,
  registrarAuditoria,
  usuariosTable,
  type Acesso,
  type ContextoUsuario,
  type EventoDeAuditoria,
  type Perfil,
  type Tx,
  type Usuario,
} from "@workspace/db";
import type { Dependencias, UsuarioClerk } from "../dependencias";
import { env } from "../lib/env";
import { logger } from "../lib/logger";

export interface UsuarioResolvido {
  id: number;
  email: string;
  nome: string | null;
  superAdmin: boolean;
  vinculos: Array<{
    membroId: number;
    empresaId: number;
    empresaNome: string;
    perfil: Perfil;
    situacao: "ativa" | "suspensa";
    assinaturaVencida: boolean;
  }>;
}

export type ErroDeAcesso = "sem_acesso" | "empresa_invalida" | "empresa_suspensa";

export class LimiteDoPlano extends Error {
  readonly limite = "usuarios" as const;
  constructor() {
    super("O plano da empresa atingiu o limite de usuários");
    this.name = "LimiteDoPlano";
  }
}

export class JaEMembro extends Error {
  constructor() {
    super("Esta pessoa já tem vínculo com a empresa; reative o vínculo em vez de convidar");
    this.name = "JaEMembro";
  }
}

export class ConviteNaoEncontrado extends Error {
  constructor() {
    super("Convite não encontrado ou já encerrado");
    this.name = "ConviteNaoEncontrado";
  }
}

const DIA_MS = 86_400_000;
export const TRAVA_CONVITES = 6_101;
export const FORMATO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const normalizarEmail = (email: string) => email.trim().toLowerCase();

export const convitePendente = () =>
  and(isNull(convitesTable.aceitoEm), isNull(convitesTable.revogadoEm), gt(convitesTable.expiraEm, sql`now()`));

export async function empresaPadraoId(tx: Tx): Promise<number | null> {
  if (env.empresaPadraoSlug) {
    const [empresa] = await tx
      .select({ id: empresasTable.id })
      .from(empresasTable)
      .where(eq(empresasTable.slug, env.empresaPadraoSlug));
    return empresa?.id ?? null;
  }
  const empresas = await tx.select({ id: empresasTable.id }).from(empresasTable).limit(2);
  return empresas.length === 1 ? empresas[0].id : null;
}

function auditarSistema(tx: Tx, usuarioId: number, empresaId: number | null, evento: EventoDeAuditoria) {
  return registrarAuditoria(tx, { empresaId, usuarioId, membroId: null, perfil: "sistema" }, evento);
}

async function rebaixarSeForaDaLista(tx: Tx, usuario: Usuario): Promise<Usuario> {
  if (!usuario.superAdmin || env.superAdminEmails.includes(usuario.email)) return usuario;
  const [rebaixado] = await tx
    .update(usuariosTable)
    .set({ superAdmin: false })
    .where(and(eq(usuariosTable.id, usuario.id), eq(usuariosTable.superAdmin, true)))
    .returning();
  if (!rebaixado) return { ...usuario, superAdmin: false };
  await auditarSistema(tx, usuario.id, null, {
    acao: "usuario.alterado",
    entidade: "usuario",
    entidadeId: usuario.id,
    antes: { superAdmin: true },
    depois: { superAdmin: false },
  });
  return rebaixado;
}

async function precisaDoClerk(tx: Tx, usuario: Usuario): Promise<boolean> {
  if (!FORMATO_EMAIL.test(usuario.email)) return false;
  if (env.superAdminEmails.includes(usuario.email)) {
    if (!usuario.superAdmin) return true;
    const padrao = await empresaPadraoId(tx);
    if (padrao !== null) {
      const [vinculo] = await tx
        .select({ id: membrosTable.id })
        .from(membrosTable)
        .where(and(eq(membrosTable.empresaId, padrao), eq(membrosTable.usuarioId, usuario.id)));
      if (!vinculo) return true;
    }
  }
  const [convite] = await tx
    .select({ id: convitesTable.id })
    .from(convitesTable)
    .where(and(eq(convitesTable.email, usuario.email), convitePendente()))
    .limit(1);
  return convite !== undefined;
}

async function garantirVinculo(
  tx: Tx,
  usuarioId: number,
  empresaId: number,
  perfil: Perfil,
  reativar: boolean,
): Promise<boolean> {
  const [novo] = await tx
    .insert(membrosTable)
    .values({ empresaId, usuarioId, perfil })
    .onConflictDoNothing({ target: [membrosTable.empresaId, membrosTable.usuarioId] })
    .returning();
  if (novo) {
    await auditarSistema(tx, usuarioId, empresaId, {
      acao: "membro.criado",
      entidade: "membro",
      entidadeId: novo.id,
      depois: { id: novo.id, empresaId, usuarioId, perfil: novo.perfil, ativo: novo.ativo },
    });
    return true;
  }
  if (!reativar) return false;
  const [atual] = await tx
    .select()
    .from(membrosTable)
    .where(and(eq(membrosTable.empresaId, empresaId), eq(membrosTable.usuarioId, usuarioId)))
    .for("update");
  if (!atual || (atual.perfil === perfil && atual.ativo)) return false;
  await tx.update(membrosTable).set({ perfil, ativo: true }).where(eq(membrosTable.id, atual.id));
  await auditarSistema(tx, usuarioId, empresaId, {
    acao: "membro.alterado",
    entidade: "membro",
    entidadeId: atual.id,
    antes: { perfil: atual.perfil, ativo: atual.ativo },
    depois: { perfil, ativo: true },
  });
  return false;
}

async function sincronizar(tx: Tx, clerkUserId: string, pessoa: UsuarioClerk): Promise<Usuario> {
  const emailClerk = normalizarEmail(typeof pessoa.email === "string" ? pessoa.email : "");
  const bemFormado = emailClerk.length <= 254 && FORMATO_EMAIL.test(emailClerk);
  const verificado = pessoa.emailVerificado === true && bemFormado;
  const email = bemFormado ? emailClerk : "";
  const nome = pessoa.nome?.trim() || null;
  const superAdmin = verificado && env.superAdminEmails.includes(email);

  const [inserido] = await tx
    .insert(usuariosTable)
    .values({ clerkUserId, email, nome, superAdmin })
    .onConflictDoNothing({ target: usuariosTable.clerkUserId })
    .returning();

  let usuario: Usuario;
  let promovido = false;
  if (inserido) {
    usuario = inserido;
    promovido = superAdmin;
    await auditarSistema(tx, usuario.id, null, {
      acao: "usuario.criado",
      entidade: "usuario",
      entidadeId: usuario.id,
      depois: { id: usuario.id, email, nome, superAdmin },
    });
  } else {
    const [existente] = await tx
      .select()
      .from(usuariosTable)
      .where(eq(usuariosTable.clerkUserId, clerkUserId))
      .for("update");
    usuario = existente;
    const mudancas: Partial<Pick<Usuario, "email" | "nome" | "superAdmin">> = {};
    if (verificado && existente.email !== email) mudancas.email = email;
    if (existente.nome !== nome) mudancas.nome = nome;
    // O super administrador vale para este usuário do Clerk enquanto o Clerk confirmar um
    // e-mail verificado da lista: reavaliado sempre que o Clerk é consultado e, sem consultá-lo,
    // quando o e-mail guardado sai da lista.
    if (superAdmin && !existente.superAdmin) {
      mudancas.superAdmin = true;
      promovido = true;
    } else if (!superAdmin && existente.superAdmin) {
      mudancas.superAdmin = false;
    }
    if (Object.keys(mudancas).length > 0) {
      const antes = Object.fromEntries(
        Object.keys(mudancas).map((chave) => [chave, existente[chave as keyof typeof mudancas]]),
      );
      [usuario] = await tx
        .update(usuariosTable)
        .set(mudancas)
        .where(eq(usuariosTable.id, existente.id))
        .returning();
      await auditarSistema(tx, usuario.id, null, {
        acao: "usuario.alterado",
        entidade: "usuario",
        entidadeId: usuario.id,
        antes,
        depois: mudancas,
      });
    }
  }

  if (verificado) {
    const aceitos = await tx
      .update(convitesTable)
      .set({ aceitoEm: sql`now()` })
      .where(and(eq(convitesTable.email, email), convitePendente()))
      .returning();
    for (const convite of aceitos.sort((a, b) => a.id - b.id)) {
      const criou = await garantirVinculo(tx, usuario.id, convite.empresaId, convite.perfil, false);
      await auditarSistema(tx, usuario.id, convite.empresaId, {
        acao: criou ? "convite.aceito" : "convite.descartado",
        entidade: "convite",
        entidadeId: convite.id,
        antes: { aceitoEm: null },
        depois: { aceitoEm: convite.aceitoEm },
      });
    }
  }

  if (superAdmin) {
    const padrao = await empresaPadraoId(tx);
    if (padrao !== null) await garantirVinculo(tx, usuario.id, padrao, "administrador", promovido);
  }

  return usuario;
}

/**
 * A assinatura venceu quando o instante do vencimento já passou (vencer exatamente agora ainda vale).
 * É a comparação única do modo somente leitura e da parada dos envios automáticos.
 */
export function assinaturaVencida(venceEm: Date | null, agora: number): boolean {
  return venceEm !== null && venceEm.getTime() < agora;
}

async function resolvido(tx: Tx, usuario: Usuario): Promise<UsuarioResolvido> {
  const linhas = await tx
    .select({
      membroId: membrosTable.id,
      empresaId: membrosTable.empresaId,
      empresaNome: empresasTable.nome,
      perfil: membrosTable.perfil,
      situacao: empresasTable.situacao,
      assinaturaVenceEm: empresasTable.assinaturaVenceEm,
    })
    .from(membrosTable)
    .innerJoin(empresasTable, eq(empresasTable.id, membrosTable.empresaId))
    .where(and(eq(membrosTable.usuarioId, usuario.id), eq(membrosTable.ativo, true)))
    .orderBy(asc(membrosTable.empresaId));
  const agora = Date.now();
  return {
    id: usuario.id,
    email: usuario.email,
    nome: usuario.nome,
    superAdmin: usuario.superAdmin,
    vinculos: linhas.map(({ assinaturaVenceEm, ...vinculo }) => ({
      ...vinculo,
      assinaturaVencida: assinaturaVencida(assinaturaVenceEm, agora),
    })),
  };
}

export async function resolverUsuario(
  clerkUserId: string,
  deps: Dependencias,
): Promise<UsuarioResolvido> {
  if (typeof clerkUserId !== "string" || clerkUserId.length === 0) {
    throw new Error("Usuário do Clerk inválido");
  }
  const atual = await plataforma(async (tx) => {
    const [encontrado] = await tx
      .select()
      .from(usuariosTable)
      .where(eq(usuariosTable.clerkUserId, clerkUserId));
    if (!encontrado) return null;
    const usuario = await rebaixarSeForaDaLista(tx, encontrado);
    return { resultado: await resolvido(tx, usuario), precisa: await precisaDoClerk(tx, usuario) };
  });
  if (atual && !atual.precisa) return atual.resultado;

  let pessoa: UsuarioClerk;
  try {
    pessoa = await deps.clerk.buscarUsuario(clerkUserId);
  } catch (erro) {
    if (!atual) throw erro;
    logger.warn(
      { usuarioId: atual.resultado.id, erro: erro instanceof Error ? erro.name : typeof erro },
      "Clerk indisponível ao atualizar o usuário; seguindo com o que está gravado",
    );
    return atual.resultado;
  }
  return plataforma(async (tx) => resolvido(tx, await sincronizar(tx, clerkUserId, pessoa)));
}

export function montarContexto(
  usuario: UsuarioResolvido,
  empresaPedida: string | undefined,
): { ok: true; contexto: ContextoUsuario } | { ok: false; erro: ErroDeAcesso } {
  if (usuario.vinculos.length === 0) return { ok: false, erro: "sem_acesso" };

  let vinculo: UsuarioResolvido["vinculos"][number] | undefined;
  if (empresaPedida === undefined) {
    if (usuario.vinculos.length > 1) return { ok: false, erro: "empresa_invalida" };
    vinculo = usuario.vinculos[0];
  } else {
    const empresaId = /^[1-9]\d*$/.test(empresaPedida) ? Number(empresaPedida) : NaN;
    if (!Number.isSafeInteger(empresaId)) return { ok: false, erro: "empresa_invalida" };
    vinculo = usuario.vinculos.find((v) => v.empresaId === empresaId);
    if (!vinculo) return { ok: false, erro: "sem_acesso" };
  }

  if (vinculo.situacao === "suspensa") return { ok: false, erro: "empresa_suspensa" };
  return {
    ok: true,
    contexto: {
      empresaId: vinculo.empresaId,
      usuarioId: usuario.id,
      membroId: vinculo.membroId,
      perfil: vinculo.perfil,
      somenteLeitura: vinculo.assinaturaVencida,
    },
  };
}

export async function criarConvite(
  acesso: Acesso,
  dados: { email: string; perfil: Perfil },
  deps: Dependencias,
): Promise<{ id: number; token: string; expiraEm: Date; link: string | null }> {
  const email = normalizarEmail(typeof dados.email === "string" ? dados.email : "");
  if (email.length > 254 || !FORMATO_EMAIL.test(email)) throw new Error("E-mail inválido");
  if (!perfilMembroValues.includes(dados.perfil)) throw new Error("Perfil inválido");
  const perfil = dados.perfil;
  const token = randomBytes(32).toString("base64url");

  const convite = await acesso.run(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${TRAVA_CONVITES}::int, ${acesso.empresaId}::int)`);
    const [empresa] = await tx
      .select({ configuracoes: empresasTable.configuracoes, limiteUsuarios: planosTable.limiteUsuarios })
      .from(empresasTable)
      .innerJoin(planosTable, eq(planosTable.id, empresasTable.planoId))
      .where(eq(empresasTable.id, acesso.empresaId));
    if (!empresa) throw new Error("Empresa não encontrada");

    const [jaMembro] = await tx
      .select({ id: membrosTable.id })
      .from(membrosTable)
      .innerJoin(usuariosTable, eq(usuariosTable.id, membrosTable.usuarioId))
      .where(and(eq(membrosTable.empresaId, acesso.empresaId), eq(usuariosTable.email, email)))
      .limit(1);
    if (jaMembro) throw new JaEMembro();

    if (empresa.limiteUsuarios !== null) {
      const [membros] = await tx
        .select({ n: count() })
        .from(membrosTable)
        .where(and(eq(membrosTable.empresaId, acesso.empresaId), eq(membrosTable.ativo, true)));
      const [pendentes] = await tx
        .select({ n: count() })
        .from(convitesTable)
        .where(
          and(eq(convitesTable.empresaId, acesso.empresaId), ne(convitesTable.email, email), convitePendente()),
        );
      if (membros.n + pendentes.n >= empresa.limiteUsuarios) throw new LimiteDoPlano();
    }

    const substituidos = await tx
      .update(convitesTable)
      .set({ revogadoEm: sql`now()` })
      .where(
        and(eq(convitesTable.empresaId, acesso.empresaId), eq(convitesTable.email, email), convitePendente()),
      )
      .returning({ id: convitesTable.id, revogadoEm: convitesTable.revogadoEm });
    for (const antigo of substituidos) {
      await auditar(acesso, tx, {
        acao: "convite.substituido",
        entidade: "convite",
        entidadeId: antigo.id,
        antes: { revogadoEm: null },
        depois: { revogadoEm: antigo.revogadoEm },
      });
    }

    const validade = ConfiguracoesEmpresa.shape.validadeConviteDias.safeParse(
      empresa.configuracoes?.validadeConviteDias,
    );
    const dias = validade.success ? validade.data : CONFIGURACOES_PADRAO.validadeConviteDias;
    const [novo] = await tx
      .insert(convitesTable)
      .values({
        empresaId: acesso.empresaId,
        email,
        perfil,
        token,
        criadoPorMembroId: acesso.membroId,
        expiraEm: new Date(Date.now() + dias * DIA_MS),
      })
      .returning({ id: convitesTable.id, expiraEm: convitesTable.expiraEm });
    await auditar(acesso, tx, {
      acao: "convite.criado",
      entidade: "convite",
      entidadeId: novo.id,
      depois: { id: novo.id, email, perfil, expiraEm: novo.expiraEm },
    });
    return novo;
  });

  let link: string | null = null;
  try {
    link = (await deps.clerk.convidar(email, `${env.appUrl}/sign-up`)).url;
  } catch (erro) {
    logger.warn(
      { conviteId: convite.id, empresaId: acesso.empresaId, erro: erro instanceof Error ? erro.name : typeof erro },
      "Clerk não enviou o convite; o convite ficou gravado sem link",
    );
    link = null;
  }
  return { id: convite.id, token, expiraEm: convite.expiraEm, link };
}

export async function revogarConvite(acesso: Acesso, conviteId: number): Promise<void> {
  if (!Number.isSafeInteger(conviteId) || conviteId <= 0) throw new ConviteNaoEncontrado();
  await acesso.run(async (tx) => {
    const [convite] = await tx
      .update(convitesTable)
      .set({ revogadoEm: sql`now()` })
      .where(
        and(
          eq(convitesTable.id, conviteId),
          eq(convitesTable.empresaId, acesso.empresaId),
          isNull(convitesTable.aceitoEm),
          isNull(convitesTable.revogadoEm),
        ),
      )
      .returning({ id: convitesTable.id, revogadoEm: convitesTable.revogadoEm });
    if (!convite) throw new ConviteNaoEncontrado();
    await auditar(acesso, tx, {
      acao: "convite.revogado",
      entidade: "convite",
      entidadeId: convite.id,
      antes: { revogadoEm: null },
      depois: { revogadoEm: convite.revogadoEm },
    });
  });
}
