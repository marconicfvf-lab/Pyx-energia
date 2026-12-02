import { vi } from "vitest";
import request from "supertest";
import { randomBytes } from "node:crypto";
import { conectar, criarBancoDeTeste, urlDeAdministracao, type BancoDeTeste } from "@workspace/db/teste";
import { sqlDoUsuarioDaApi } from "@workspace/db/usuario-da-api";
import type { Dependencias } from "../src/dependencias";

export type { BancoDeTeste };

type Agente = ReturnType<typeof request.agent>;

export interface AppDeTeste {
  /** Agente autenticado como `clerkUserId` (ou anônimo quando for null). */
  agente: Agente;
  /** Agente sempre anônimo, para checar o que exige login. */
  anonimo: Agente;
  banco: BancoDeTeste;
  /** Agente autenticado como outro usuário do Clerk. */
  comoUsuario(clerkUserId: string): Agente;
  encerrar(): Promise<void>;
}

export type PerfilDeTeste = "administrador" | "vendedor" | "gerador" | "cliente";

const MARCA_DE_TESTE = {
  nomeExibicao: "Empresa de Teste",
  corPrimaria: "#111111",
  corFundo: "#FFFFFF",
  corDestaque: "#2563EB",
  feitoComPyx: true,
};

const CONFIGURACOES_DE_TESTE = {
  estadosAtendidos: [],
  diasLeadParado: 3,
  origensLead: ["site"],
  motivosPerda: ["Outro"],
  validadeConviteDias: 7,
};

const emailDeTeste = (clerkUserId: string) =>
  `${clerkUserId.toLowerCase().replace(/[^a-z0-9]/g, "")}@exemplo.test`;

/** Clerk falso: todo usuário existe, com e-mail verificado em exemplo.test. */
export function clerkFalso(): Dependencias["clerk"] {
  return {
    async buscarUsuario(clerkUserId) {
      return { email: emailDeTeste(clerkUserId), emailVerificado: true, nome: null };
    },
    async convidar() {
      return { url: null };
    },
  };
}

/** Banco descartável com todas as migrações e o ambiente de teste, sem subir o app. */
export async function iniciarBanco(variaveis: Record<string, string> = {}): Promise<BancoDeTeste> {
  const banco = await criarBancoDeTeste();
  process.env.DATABASE_URL = banco.url;
  process.env.WHATSAPP_PROVIDER = "log";
  process.env.GEMINI_API_KEY = "";
  process.env.WHATSAPP_WEBHOOK_TOKEN = "teste";
  process.env.CRON_SECRET = "teste";
  process.env.LOG_LEVEL = "silent";
  Object.assign(process.env, variaveis);

  vi.stubGlobal("fetch", () => {
    throw new Error("Chamada de rede bloqueada nos testes");
  });
  return banco;
}

/** Cria uma empresa direto no banco (como dono) e devolve o id. */
export async function criarEmpresa(
  banco: BancoDeTeste,
  slug: string,
  opcoes: { situacao?: "ativa" | "suspensa"; assinaturaVenceEm?: Date | null } = {},
): Promise<number> {
  const { rows } = await banco.sql.query(
    `insert into empresas (nome, slug, situacao, plano_id, assinatura_vence_em, marca, configuracoes)
     select $1, $2, $3, id, $4, $5, $6 from planos where nome = 'Interno' returning id`,
    [
      `Empresa ${slug}`,
      slug,
      opcoes.situacao ?? "ativa",
      opcoes.assinaturaVenceEm ?? null,
      JSON.stringify(MARCA_DE_TESTE),
      JSON.stringify(CONFIGURACOES_DE_TESTE),
    ],
  );
  return rows[0].id as number;
}

/** Garante o usuário do Clerk no banco e o vincula à empresa com o perfil dado. */
export async function vincularUsuario(
  banco: BancoDeTeste,
  clerkUserId: string,
  empresaId: number,
  perfil: PerfilDeTeste,
): Promise<{ usuarioId: number; membroId: number }> {
  const { rows: usuarios } = await banco.sql.query(
    `insert into usuarios (clerk_user_id, email) values ($1, $2)
     on conflict (clerk_user_id) do update set email = excluded.email returning id`,
    [clerkUserId, emailDeTeste(clerkUserId)],
  );
  const usuarioId = usuarios[0].id as number;
  const { rows: membros } = await banco.sql.query(
    "insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, $3) returning id",
    [empresaId, usuarioId, perfil],
  );
  return { usuarioId, membroId: membros[0].id as number };
}

export interface UsuarioDaApiDeTeste {
  nome: string;
  /** Conecta como o papel criado pelo script, o mesmo que a API usa na homologação. */
  url: string;
  /** Apaga o papel; só depois de destruir o banco, porque ele tem privilégios nele. */
  remover(): Promise<void>;
}

/**
 * Cria o papel da API com o script de verdade, conectado como o dono do banco (o mesmo papel
 * que roda as migrações), e devolve a cadeia de conexão dele. A senha só existe em memória.
 */
export async function criarUsuarioDaApi(banco: BancoDeTeste): Promise<UsuarioDaApiDeTeste> {
  const nome = `pyx_api_t_${randomBytes(5).toString("hex")}`;
  const senha = randomBytes(24).toString("base64url");
  const dono = await conectar(banco.url);
  try {
    await dono.query(sqlDoUsuarioDaApi(nome, senha));
  } finally {
    await dono.end();
  }
  const url = new URL(banco.url);
  url.username = nome;
  url.password = senha;
  return {
    nome,
    url: url.toString(),
    async remover() {
      const adm = await conectar(urlDeAdministracao().toString());
      try {
        await adm.query(`drop role if exists "${nome}"`);
      } finally {
        await adm.end();
      }
    },
  };
}

export async function iniciarApp(
  opcoes: { clerkUserId?: string | null; variaveis?: Record<string, string> } = {},
): Promise<AppDeTeste> {
  const banco = await iniciarBanco(opcoes.variaveis);

  const clerkUserId = opcoes.clerkUserId === undefined ? "user_teste" : opcoes.clerkUserId;
  if (clerkUserId) {
    const { rows } = await banco.sql.query("select id from empresas where slug = 'pyx'");
    await vincularUsuario(banco, clerkUserId, rows[0].id as number, "administrador");
  }

  const bd = await import("@workspace/db");
  const { criarApp } = await import("../src/app");
  const clerk = clerkFalso();
  const comoUsuario = (id: string | null) =>
    request.agent(criarApp({ autenticar: () => id, clerk }));

  return {
    agente: comoUsuario(clerkUserId),
    anonimo: comoUsuario(null),
    banco,
    comoUsuario,
    async encerrar() {
      await bd.encerrarConexoes();
      await banco.destruir();
      vi.unstubAllGlobals();
    },
  };
}

/** Repete a leitura até ela devolver algo; o webhook processa fora do tempo da resposta. */
export async function esperar<T>(
  ler: () => Promise<T | null | undefined | false>,
  limiteMs = 10_000,
): Promise<T> {
  const fim = Date.now() + limiteMs;
  for (;;) {
    const valor = await ler();
    if (valor) return valor;
    if (Date.now() > fim) throw new Error("Tempo esgotado esperando o estado no banco");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** Lê o corpo bruto; no Node o `res` que o superagent passa ao parser é o fluxo da resposta. */
export function baixarBytes(
  res: request.Response,
  callback: (erro: Error | null, corpo: Buffer) => void,
): void {
  const fluxo = res as unknown as NodeJS.ReadableStream;
  const partes: Buffer[] = [];
  fluxo.on("data", (parte: Buffer) => partes.push(parte));
  fluxo.on("end", () => callback(null, Buffer.concat(partes)));
}
