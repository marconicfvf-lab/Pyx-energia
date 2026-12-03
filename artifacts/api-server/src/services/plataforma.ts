import { randomBytes } from "node:crypto";
import { asc, eq, ne, and, sql } from "drizzle-orm";
import {
  CONFIGURACOES_PADRAO,
  convitesTable,
  distribuidorasTable,
  empresasTable,
  marcaPadrao,
  planosTable,
  plataforma,
  registrarAuditoria,
  type EventoDeAuditoria,
  type Tx,
} from "@workspace/db";
import type { Dependencias } from "../dependencias";
import { env } from "../lib/env";
import { logger } from "../lib/logger";
import { FORMATO_EMAIL, normalizarEmail } from "./identidade";

export class DadosInvalidos extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "DadosInvalidos";
  }
}
export class SlugEmUso extends Error {
  constructor() {
    super("Este identificador já está em uso por outra empresa");
    this.name = "SlugEmUso";
  }
}
export class NomeDePlanoEmUso extends Error {
  constructor() {
    super("Já existe um plano com este nome");
    this.name = "NomeDePlanoEmUso";
  }
}
export class PlanoInexistente extends Error {
  constructor() {
    super("Plano não encontrado");
    this.name = "PlanoInexistente";
  }
}
export class DistribuidoraEmUso extends Error {
  constructor() {
    super("Já existe uma distribuidora com este nome neste estado");
    this.name = "DistribuidoraEmUso";
  }
}
export class DistribuidoraInexistente extends Error {
  constructor() {
    super("Distribuidora não encontrada");
    this.name = "DistribuidoraInexistente";
  }
}
export class EmpresaPadraoIndefinida extends Error {
  constructor() {
    super("EMPRESA_PADRAO_SLUG não aponta para uma empresa existente");
    this.name = "EmpresaPadraoIndefinida";
  }
}
export class EmpresaNaoEncontrada extends Error {
  constructor() {
    super("Empresa não encontrada");
    this.name = "EmpresaNaoEncontrada";
  }
}

const DIA_MS = 86_400_000;

export interface SuperAdmin {
  usuarioId: number;
}

function auditarComoSuperAdmin(tx: Tx, quem: SuperAdmin, empresaId: number | null, evento: EventoDeAuditoria) {
  return registrarAuditoria(tx, { empresaId, usuarioId: quem.usuarioId, membroId: null, perfil: "super_admin" }, evento);
}

const colunasDaEmpresa = {
  id: empresasTable.id,
  nome: empresasTable.nome,
  slug: empresasTable.slug,
  situacao: empresasTable.situacao,
  planoId: planosTable.id,
  planoNome: planosTable.nome,
  assinaturaVenceEm: empresasTable.assinaturaVenceEm,
  usuarios: sql<number>`(select usuarios from app.uso_da_empresa(${empresasTable.id}))`,
  leads: sql<number>`(select leads from app.uso_da_empresa(${empresasTable.id}))`,
  clientes: sql<number>`(select clientes from app.uso_da_empresa(${empresasTable.id}))`,
};

async function lerEmpresas(tx: Tx, empresaId?: number) {
  const linhas = await tx
    .select(colunasDaEmpresa)
    .from(empresasTable)
    .innerJoin(planosTable, eq(planosTable.id, empresasTable.planoId))
    .where(empresaId === undefined ? undefined : eq(empresasTable.id, empresaId))
    .orderBy(asc(empresasTable.id));
  return linhas.map((l) => ({
    id: l.id,
    nome: l.nome,
    slug: l.slug,
    situacao: l.situacao,
    plano: { id: l.planoId, nome: l.planoNome },
    assinaturaVenceEm: l.assinaturaVenceEm,
    uso: { usuarios: l.usuarios, leads: l.leads, clientes: l.clientes },
  }));
}

export type EmpresaDaPlataforma = Awaited<ReturnType<typeof lerEmpresas>>[number];

async function garantirPlano(tx: Tx, planoId: number): Promise<void> {
  const [plano] = await tx.select({ id: planosTable.id }).from(planosTable).where(eq(planosTable.id, planoId));
  if (!plano) throw new PlanoInexistente();
}

// Com duas empresas e nenhuma padrão, site, chat e webhook deixam de saber a quem atender.
async function garantirEmpresaPadrao(tx: Tx): Promise<void> {
  if (!env.empresaPadraoSlug) throw new EmpresaPadraoIndefinida();
  const [padrao] = await tx
    .select({ id: empresasTable.id })
    .from(empresasTable)
    .where(eq(empresasTable.slug, env.empresaPadraoSlug));
  if (!padrao) throw new EmpresaPadraoIndefinida();
}

export function listarEmpresas(): Promise<EmpresaDaPlataforma[]> {
  return plataforma((tx) => lerEmpresas(tx));
}

export async function criarEmpresa(
  quem: SuperAdmin,
  dados: { nome: string; slug: string; planoId: number; administradorEmail: string },
  deps: Dependencias,
): Promise<{ empresa: EmpresaDaPlataforma; convite: { id: number; expiraEm: Date; link: string | null } }> {
  const nome = dados.nome.trim();
  const email = normalizarEmail(dados.administradorEmail);
  if (nome.length < 2) throw new DadosInvalidos("Nome inválido");
  if (email.length > 254 || !FORMATO_EMAIL.test(email)) throw new DadosInvalidos("E-mail inválido");
  const token = randomBytes(32).toString("base64url");

  const criada = await plataforma(async (tx) => {
    await garantirEmpresaPadrao(tx);
    await garantirPlano(tx, dados.planoId);
    const [empresa] = await tx
      .insert(empresasTable)
      .values({
        nome,
        slug: dados.slug,
        planoId: dados.planoId,
        marca: marcaPadrao(nome),
        configuracoes: CONFIGURACOES_PADRAO,
      })
      .onConflictDoNothing({ target: empresasTable.slug })
      .returning({ id: empresasTable.id });
    if (!empresa) throw new SlugEmUso();
    await auditarComoSuperAdmin(tx, quem, empresa.id, {
      acao: "empresa.criada",
      entidade: "empresa",
      entidadeId: empresa.id,
      depois: { id: empresa.id, slug: dados.slug, situacao: "ativa", planoId: dados.planoId },
    });
    const [convite] = await tx
      .insert(convitesTable)
      .values({
        empresaId: empresa.id,
        email,
        perfil: "administrador",
        token,
        criadoPorMembroId: null,
        expiraEm: new Date(Date.now() + CONFIGURACOES_PADRAO.validadeConviteDias * DIA_MS),
      })
      .returning({ id: convitesTable.id, expiraEm: convitesTable.expiraEm });
    await auditarComoSuperAdmin(tx, quem, empresa.id, {
      acao: "convite.criado",
      entidade: "convite",
      entidadeId: convite.id,
      depois: { id: convite.id, email, perfil: "administrador", expiraEm: convite.expiraEm },
    });
    const [lida] = await lerEmpresas(tx, empresa.id);
    return { empresa: lida, convite };
  });

  let link: string | null = null;
  try {
    link = (await deps.clerk.convidar(email, `${env.appUrl}/sign-up`)).url;
  } catch (erro) {
    logger.warn(
      { conviteId: criada.convite.id, empresaId: criada.empresa.id, erro: erro instanceof Error ? erro.name : typeof erro },
      "Clerk não enviou o convite; o convite ficou gravado sem link",
    );
  }
  return { empresa: criada.empresa, convite: { id: criada.convite.id, expiraEm: criada.convite.expiraEm, link } };
}

export async function alterarEmpresa(
  quem: SuperAdmin,
  empresaId: number,
  mudanca: { situacao?: "ativa" | "suspensa"; planoId?: number; assinaturaVenceEm?: Date | null },
): Promise<EmpresaDaPlataforma> {
  return plataforma(async (tx) => {
    const [atual] = await tx.select().from(empresasTable).where(eq(empresasTable.id, empresaId)).for("update");
    if (!atual) throw new EmpresaNaoEncontrada();
    if (mudanca.planoId !== undefined) await garantirPlano(tx, mudanca.planoId);
    const antes: Record<string, unknown> = {};
    const depois: Record<string, unknown> = {};
    if (mudanca.situacao !== undefined) {
      antes.situacao = atual.situacao;
      depois.situacao = mudanca.situacao;
    }
    if (mudanca.planoId !== undefined) {
      antes.planoId = atual.planoId;
      depois.planoId = mudanca.planoId;
    }
    if (mudanca.assinaturaVenceEm !== undefined) {
      antes.assinaturaVenceEm = atual.assinaturaVenceEm;
      depois.assinaturaVenceEm = mudanca.assinaturaVenceEm;
    }
    await tx.update(empresasTable).set(depois).where(eq(empresasTable.id, empresaId));
    await auditarComoSuperAdmin(tx, quem, empresaId, {
      acao: "empresa.alterada",
      entidade: "empresa",
      entidadeId: empresaId,
      antes,
      depois,
    });
    const [lida] = await lerEmpresas(tx, empresaId);
    return lida;
  });
}

type Limites = { limiteUsuarios?: number | null; limiteClientes?: number | null; limiteMensagensMes?: number | null };

const colunasDoPlano = {
  id: planosTable.id,
  nome: planosTable.nome,
  limiteUsuarios: planosTable.limiteUsuarios,
  limiteClientes: planosTable.limiteClientes,
  limiteMensagensMes: planosTable.limiteMensagensMes,
  criadoEm: planosTable.criadoEm,
};

export function listarPlanos() {
  return plataforma((tx) => tx.select(colunasDoPlano).from(planosTable).orderBy(asc(planosTable.id)));
}

export async function criarPlano(quem: SuperAdmin, dados: { nome: string } & Limites) {
  const nome = dados.nome.trim();
  if (nome.length < 2) throw new DadosInvalidos("Nome inválido");
  return plataforma(async (tx) => {
    const [plano] = await tx
      .insert(planosTable)
      .values({
        nome,
        limiteUsuarios: dados.limiteUsuarios ?? null,
        limiteClientes: dados.limiteClientes ?? null,
        limiteMensagensMes: dados.limiteMensagensMes ?? null,
      })
      .onConflictDoNothing({ target: planosTable.nome })
      .returning(colunasDoPlano);
    if (!plano) throw new NomeDePlanoEmUso();
    await auditarComoSuperAdmin(tx, quem, null, {
      acao: "plano.criado",
      entidade: "plano",
      entidadeId: plano.id,
      depois: {
        id: plano.id,
        nome: plano.nome,
        limiteUsuarios: plano.limiteUsuarios,
        limiteClientes: plano.limiteClientes,
        limiteMensagensMes: plano.limiteMensagensMes,
      },
    });
    return plano;
  });
}

function violacaoUnica(erro: unknown): boolean {
  return typeof erro === "object" && erro !== null && (erro as { cause?: { code?: string } }).cause?.code === "23505";
}

export async function alterarPlano(quem: SuperAdmin, planoId: number, mudanca: { nome?: string } & Limites) {
  const nome = mudanca.nome?.trim();
  if (nome !== undefined && nome.length < 2) throw new DadosInvalidos("Nome inválido");
  return alterarPlanoNaPlataforma(quem, planoId, mudanca, nome).catch((erro: unknown) => {
    throw violacaoUnica(erro) ? new NomeDePlanoEmUso() : erro;
  });
}

async function alterarPlanoNaPlataforma(
  quem: SuperAdmin,
  planoId: number,
  mudanca: Limites,
  nome: string | undefined,
) {
  return plataforma(async (tx) => {
    const [atual] = await tx.select(colunasDoPlano).from(planosTable).where(eq(planosTable.id, planoId)).for("update");
    if (!atual) throw new PlanoInexistente();
    const novos: Record<string, unknown> = {};
    if (nome !== undefined) novos.nome = nome;
    for (const chave of ["limiteUsuarios", "limiteClientes", "limiteMensagensMes"] as const) {
      if (mudanca[chave] !== undefined) novos[chave] = mudanca[chave];
    }
    if (typeof novos.nome === "string") {
      const [igual] = await tx
        .select({ id: planosTable.id })
        .from(planosTable)
        .where(and(eq(planosTable.nome, novos.nome), ne(planosTable.id, planoId)));
      if (igual) throw new NomeDePlanoEmUso();
    }
    const antes = Object.fromEntries(Object.keys(novos).map((chave) => [chave, atual[chave as keyof typeof atual]]));
    const [plano] = await tx.update(planosTable).set(novos).where(eq(planosTable.id, planoId)).returning(colunasDoPlano);
    await auditarComoSuperAdmin(tx, quem, null, {
      acao: "plano.alterado",
      entidade: "plano",
      entidadeId: planoId,
      antes,
      depois: novos,
    });
    return plano;
  });
}

const colunasDaDistribuidora = {
  id: distribuidorasTable.id,
  nome: distribuidorasTable.nome,
  uf: distribuidorasTable.uf,
};

export async function criarDistribuidora(quem: SuperAdmin, dados: { nome: string; uf: string }) {
  const nome = dados.nome.trim();
  if (nome.length < 2) throw new DadosInvalidos("Nome inválido");
  return plataforma(async (tx) => {
    const [distribuidora] = await tx
      .insert(distribuidorasTable)
      .values({ nome, uf: dados.uf })
      .onConflictDoNothing({ target: [distribuidorasTable.nome, distribuidorasTable.uf] })
      .returning(colunasDaDistribuidora);
    if (!distribuidora) throw new DistribuidoraEmUso();
    await auditarComoSuperAdmin(tx, quem, null, {
      acao: "distribuidora.criar",
      entidade: "distribuidora",
      entidadeId: distribuidora.id,
      depois: { ...distribuidora },
    });
    return distribuidora;
  });
}

export async function alterarDistribuidora(quem: SuperAdmin, id: number, mudanca: { nome?: string; uf?: string }) {
  const nome = mudanca.nome?.trim();
  if (nome !== undefined && nome.length < 2) throw new DadosInvalidos("Nome inválido");
  return alterarDistribuidoraNaPlataforma(quem, id, { ...(nome !== undefined ? { nome } : {}), ...(mudanca.uf !== undefined ? { uf: mudanca.uf } : {}) }).catch(
    (erro: unknown) => {
      throw violacaoUnica(erro) ? new DistribuidoraEmUso() : erro;
    },
  );
}

async function alterarDistribuidoraNaPlataforma(quem: SuperAdmin, id: number, novos: { nome?: string; uf?: string }) {
  return plataforma(async (tx) => {
    const [atual] = await tx.select(colunasDaDistribuidora).from(distribuidorasTable).where(eq(distribuidorasTable.id, id)).for("update");
    if (!atual) throw new DistribuidoraInexistente();
    const antes = Object.fromEntries(Object.keys(novos).map((chave) => [chave, atual[chave as keyof typeof atual]]));
    const [distribuidora] = await tx.update(distribuidorasTable).set(novos).where(eq(distribuidorasTable.id, id)).returning(colunasDaDistribuidora);
    await auditarComoSuperAdmin(tx, quem, null, {
      acao: "distribuidora.alterar",
      entidade: "distribuidora",
      entidadeId: id,
      antes,
      depois: novos,
    });
    return distribuidora;
  });
}
