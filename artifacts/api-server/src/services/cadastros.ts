import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import {
  auditar,
  distribuidorasTable,
  empresasTable,
  entidadesFaturadorasTable,
  geradoresTable,
  usinasTable,
  type Acesso,
  type EntidadeFaturadora,
  type Gerador,
  type Tx,
  type Usina,
} from "@workspace/db";
import { normalizarDocumento } from "./documento";

export type ErroDeCadastro =
  | "nao_encontrado"
  | "corpo_invalido"
  | "documento_invalido"
  | "documento_em_uso"
  | "entidade_propria_existente"
  | "valores_invalidos";

export type Resultado<T> = { ok: true; valor: T } | { ok: false; erro: ErroDeCadastro };

const ok = <T>(valor: T): Resultado<T> => ({ ok: true, valor });
const falha = (erro: ErroDeCadastro): { ok: false; erro: ErroDeCadastro } => ({ ok: false, erro });

function codigoDoBanco(erro: unknown): string | undefined {
  return typeof erro === "object" && erro !== null ? (erro as { cause?: { code?: string } }).cause?.code : undefined;
}

/**
 * Erro do banco que é culpa dos dados enviados vira resultado; qualquer outro segue adiante.
 * 23514: restrição CHECK ou gatilho da margem efetiva; 22003: número grande demais para a coluna;
 * 23505: CNPJ já cadastrado na empresa; 23503: distribuidora inexistente.
 */
function traduzirErroDoBanco(erro: unknown): { ok: false; erro: ErroDeCadastro } {
  switch (codigoDoBanco(erro)) {
    case "23514":
    case "22003":
      return falha("valores_invalidos");
    case "23505":
      // A única restrição de unicidade de entidades_faturadoras é a da entidade própria.
      return falha(
        (erro as { cause?: { constraint?: string } }).cause?.constraint === "entidades_faturadoras_uma_propria_por_empresa"
          ? "entidade_propria_existente"
          : "documento_em_uso",
      );
    case "23503":
      return falha("corpo_invalido");
    default:
      throw erro;
  }
}

async function comTraducao<T>(fn: () => Promise<Resultado<T>>): Promise<Resultado<T>> {
  try {
    return await fn();
  } catch (erro) {
    return traduzirErroDoBanco(erro);
  }
}

/** undefined = não mexer; null = limpar; texto = CNPJ (14 dígitos) guardado só com dígitos. */
function lerCnpj(valor: string | null | undefined): { ok: true; digitos: string | null | undefined } | { ok: false } {
  if (valor === undefined || valor === null) return { ok: true, digitos: valor };
  const documento = normalizarDocumento(valor);
  return documento?.tipo === "juridica" ? { ok: true, digitos: documento.digitos } : { ok: false };
}

function textoOpcional(valor: string | null | undefined): string | null | undefined {
  if (valor === undefined || valor === null) return valor;
  const aparado = valor.trim();
  return aparado === "" ? null : aparado;
}

// ---------- distribuidoras ----------

export function listarDistribuidoras(acesso: Acesso, uf?: string) {
  return acesso.run((tx) =>
    tx
      .select({ id: distribuidorasTable.id, nome: distribuidorasTable.nome, uf: distribuidorasTable.uf })
      .from(distribuidorasTable)
      .where(uf === undefined ? undefined : eq(distribuidorasTable.uf, uf))
      .orderBy(asc(distribuidorasTable.uf), asc(distribuidorasTable.nome), asc(distribuidorasTable.id)),
  );
}

// ---------- geradores ----------

type Situacao = Gerador["situacao"];

export interface DadosDoGerador {
  nome: string;
  cnpj?: string | null;
  contatoNome?: string | null;
  contatoEmail?: string | null;
  contatoTelefone?: string | null;
  situacao?: Situacao;
  margemPadrao: number;
  pisoSpreadPadrao: number;
}

export type MudancaDoGerador = Partial<DadosDoGerador>;

export type UsinaDaApi = Usina & { margemEfetiva: number; pisoEfetivo: number };
export type GeradorDaApi = Gerador;
export type GeradorComUsinas = Gerador & { usinas: UsinaDaApi[] };

const CHAVES_DO_GERADOR = [
  "id",
  "nome",
  "cnpj",
  "contatoNome",
  "contatoEmail",
  "contatoTelefone",
  "situacao",
  "margemPadrao",
  "pisoSpreadPadrao",
] as const;

/** Campos da escrita do gerador já limpos; devolve null se o nome ou o CNPJ não servem. */
function prepararGerador(
  dados: MudancaDoGerador,
): { ok: true; campos: Partial<typeof geradoresTable.$inferInsert> } | { ok: false; erro: ErroDeCadastro } {
  const campos: Record<string, unknown> = {};
  if (dados.nome !== undefined) {
    const nome = dados.nome.trim();
    if (nome.length < 2) return falha("corpo_invalido");
    campos.nome = nome;
  }
  if (dados.cnpj !== undefined) {
    const cnpj = lerCnpj(dados.cnpj);
    if (!cnpj.ok) return falha("documento_invalido");
    campos.cnpj = cnpj.digitos;
  }
  for (const chave of ["contatoNome", "contatoEmail", "contatoTelefone"] as const) {
    if (dados[chave] !== undefined) campos[chave] = textoOpcional(dados[chave]);
  }
  for (const chave of ["situacao", "margemPadrao", "pisoSpreadPadrao"] as const) {
    if (dados[chave] !== undefined) campos[chave] = dados[chave];
  }
  return { ok: true, campos };
}

function paraAuditoriaDoGerador(g: Gerador, chaves: readonly string[] = CHAVES_DO_GERADOR) {
  const completo: Record<string, unknown> = { ...g };
  return Object.fromEntries(chaves.map((chave) => [chave, completo[chave]]));
}

function comEfetivos(usina: Usina, gerador: Pick<Gerador, "margemPadrao" | "pisoSpreadPadrao">): UsinaDaApi {
  return {
    ...usina,
    margemEfetiva: usina.margemMaxima ?? gerador.margemPadrao,
    pisoEfetivo: usina.pisoSpread ?? gerador.pisoSpreadPadrao,
  };
}

async function lerUsinas(tx: Tx, onde: SQL | undefined): Promise<UsinaDaApi[]> {
  const linhas = await tx
    .select({ usina: usinasTable, gerador: geradoresTable })
    .from(usinasTable)
    .innerJoin(
      geradoresTable,
      and(eq(geradoresTable.empresaId, usinasTable.empresaId), eq(geradoresTable.id, usinasTable.geradorId)),
    )
    .where(onde)
    .orderBy(asc(usinasTable.id));
  return linhas.map(({ usina, gerador }) => comEfetivos(usina, gerador));
}

export function listarGeradores(acesso: Acesso): Promise<Gerador[]> {
  return acesso.run((tx) => tx.select().from(geradoresTable).orderBy(asc(geradoresTable.id)));
}

export function detalharGerador(acesso: Acesso, id: number): Promise<GeradorComUsinas | null> {
  return acesso.run(async (tx) => {
    const [gerador] = await tx.select().from(geradoresTable).where(eq(geradoresTable.id, id));
    if (!gerador) return null;
    return { ...gerador, usinas: await lerUsinas(tx, eq(usinasTable.geradorId, id)) };
  });
}

export function criarGerador(acesso: Acesso, dados: DadosDoGerador): Promise<Resultado<Gerador>> {
  const preparado = prepararGerador(dados);
  if (!preparado.ok) return Promise.resolve(preparado);
  return comTraducao(() =>
    acesso.run(async (tx) => {
      const [gerador] = await tx
        .insert(geradoresTable)
        .values({
          ...preparado.campos,
          nome: preparado.campos.nome as string,
          margemPadrao: dados.margemPadrao,
          pisoSpreadPadrao: dados.pisoSpreadPadrao,
        })
        .returning();
      await auditar(acesso, tx, {
        acao: "gerador.criar",
        entidade: "gerador",
        entidadeId: gerador!.id,
        depois: paraAuditoriaDoGerador(gerador!),
      });
      return ok(gerador!);
    }),
  );
}

export function alterarGerador(acesso: Acesso, id: number, mudanca: MudancaDoGerador): Promise<Resultado<Gerador>> {
  const preparado = prepararGerador(mudanca);
  if (!preparado.ok) return Promise.resolve(preparado);
  return comTraducao(() =>
    acesso.run(async (tx) => {
      const [atual] = await tx.select().from(geradoresTable).where(eq(geradoresTable.id, id)).for("update");
      if (!atual) return falha("nao_encontrado");
      const [novo] = await tx.update(geradoresTable).set(preparado.campos).where(eq(geradoresTable.id, id)).returning();
      const alteradas = Object.keys(preparado.campos);
      await auditar(acesso, tx, {
        acao: "gerador.alterar",
        entidade: "gerador",
        entidadeId: id,
        antes: paraAuditoriaDoGerador(atual, alteradas),
        depois: paraAuditoriaDoGerador(novo!, alteradas),
      });
      return ok(novo!);
    }),
  );
}

// ---------- usinas ----------

export interface DadosDaUsina {
  nome: string;
  distribuidoraId: number;
  uf: string;
  capacidadeKwp: number;
  geracaoPrevistaKwhMes: number;
  energiaLivreKwhMes: number;
  modalidade?: Usina["modalidade"];
  margemMaxima?: number | null;
  pisoSpread?: number | null;
  situacao?: Situacao;
}

export type MudancaDaUsina = Partial<DadosDaUsina>;

const CHAVES_DA_USINA = [
  "id",
  "geradorId",
  "nome",
  "distribuidoraId",
  "uf",
  "capacidadeKwp",
  "geracaoPrevistaKwhMes",
  "energiaLivreKwhMes",
  "modalidade",
  "margemMaxima",
  "pisoSpread",
  "situacao",
] as const;

function paraAuditoriaDaUsina(u: Usina, chaves: readonly string[] = CHAVES_DA_USINA) {
  const completo: Record<string, unknown> = { ...u };
  return Object.fromEntries(chaves.map((chave) => [chave, completo[chave]]));
}

function prepararUsina(dados: MudancaDaUsina): { ok: true; campos: Record<string, unknown> } | { ok: false; erro: ErroDeCadastro } {
  const campos: Record<string, unknown> = {};
  if (dados.nome !== undefined) {
    const nome = dados.nome.trim();
    if (nome.length < 2) return falha("corpo_invalido");
    campos.nome = nome;
  }
  for (const chave of [
    "distribuidoraId",
    "uf",
    "capacidadeKwp",
    "geracaoPrevistaKwhMes",
    "energiaLivreKwhMes",
    "modalidade",
    "margemMaxima",
    "pisoSpread",
    "situacao",
  ] as const) {
    if (dados[chave] !== undefined) campos[chave] = dados[chave];
  }
  return { ok: true, campos };
}

export function criarUsina(acesso: Acesso, geradorId: number, dados: DadosDaUsina): Promise<Resultado<UsinaDaApi>> {
  const preparado = prepararUsina(dados);
  if (!preparado.ok) return Promise.resolve(preparado);
  return comTraducao(() =>
    acesso.run(async (tx) => {
      const [gerador] = await tx.select({ id: geradoresTable.id }).from(geradoresTable).where(eq(geradoresTable.id, geradorId));
      if (!gerador) return falha("nao_encontrado");
      const [criada] = await tx
        .insert(usinasTable)
        .values({
          geradorId,
          nome: preparado.campos.nome as string,
          distribuidoraId: dados.distribuidoraId,
          uf: dados.uf,
          capacidadeKwp: dados.capacidadeKwp,
          geracaoPrevistaKwhMes: dados.geracaoPrevistaKwhMes,
          energiaLivreKwhMes: dados.energiaLivreKwhMes,
          ...(dados.modalidade !== undefined ? { modalidade: dados.modalidade } : {}),
          ...(dados.margemMaxima !== undefined ? { margemMaxima: dados.margemMaxima } : {}),
          ...(dados.pisoSpread !== undefined ? { pisoSpread: dados.pisoSpread } : {}),
          ...(dados.situacao !== undefined ? { situacao: dados.situacao } : {}),
        })
        .returning();
      await auditar(acesso, tx, {
        acao: "usina.criar",
        entidade: "usina",
        entidadeId: criada!.id,
        depois: paraAuditoriaDaUsina(criada!),
      });
      const [lida] = await lerUsinas(tx, eq(usinasTable.id, criada!.id));
      return ok(lida!);
    }),
  );
}

export function alterarUsina(acesso: Acesso, id: number, mudanca: MudancaDaUsina): Promise<Resultado<UsinaDaApi>> {
  const preparado = prepararUsina(mudanca);
  if (!preparado.ok) return Promise.resolve(preparado);
  return comTraducao(() =>
    acesso.run(async (tx) => {
      const [atual] = await tx.select().from(usinasTable).where(eq(usinasTable.id, id)).for("update");
      if (!atual) return falha("nao_encontrado");
      const [nova] = await tx.update(usinasTable).set(preparado.campos).where(eq(usinasTable.id, id)).returning();
      const alteradas = Object.keys(preparado.campos);
      await auditar(acesso, tx, {
        acao: "usina.alterar",
        entidade: "usina",
        entidadeId: id,
        antes: paraAuditoriaDaUsina(atual, alteradas),
        depois: paraAuditoriaDaUsina(nova!, alteradas),
      });
      const [lida] = await lerUsinas(tx, eq(usinasTable.id, id));
      return ok(lida!);
    }),
  );
}

// ---------- entidades faturadoras ----------

const CHAVES_DA_ENTIDADE = ["id", "nome", "tipo", "cnpj"] as const;

function paraAuditoriaDaEntidade(e: EntidadeFaturadora, chaves: readonly string[] = CHAVES_DA_ENTIDADE) {
  const completo: Record<string, unknown> = { ...e };
  return Object.fromEntries(chaves.map((chave) => [chave, completo[chave]]));
}

// Chave do trinco que serializa a criação da entidade própria da empresa (par com o id da empresa).
const TRINCO_DA_ENTIDADE_PROPRIA = 7001;

async function temEntidadePropria(acesso: Acesso, tx: Tx): Promise<boolean> {
  const linhas = await tx
    .select({ id: entidadesFaturadorasTable.id })
    .from(entidadesFaturadorasTable)
    .where(and(eq(entidadesFaturadorasTable.tipo, "propria"), eq(entidadesFaturadorasTable.empresaId, acesso.empresaId)))
    .limit(1);
  return linhas.length > 0;
}

async function travarEntidadePropria(acesso: Acesso, tx: Tx): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${TRINCO_DA_ENTIDADE_PROPRIA}, ${acesso.empresaId})`);
}

/**
 * Toda empresa tem uma entidade faturadora `propria`, com o nome dela. A plataforma não grava em
 * tabelas de negócio, então quem cria a entidade é o lado da empresa, aqui, na primeira leitura.
 * Só o administrador cria e só quando a empresa pode gravar: com a assinatura vencida a leitura
 * devolve o que existe. O trinco evita duas entidades próprias com duas leituras ao mesmo tempo.
 */
export async function garantirEntidadePropria(acesso: Acesso, tx: Tx): Promise<void> {
  if (acesso.perfil !== "administrador") return;
  const jaTem = () => temEntidadePropria(acesso, tx);
  if (await jaTem()) return;
  const [{ pode }] = (await tx.execute(sql`select app.pode_gravar() as pode`)).rows as Array<{ pode: boolean }>;
  if (!pode) return;
  await travarEntidadePropria(acesso, tx);
  if (await jaTem()) return;
  const [empresa] = await tx.select({ nome: empresasTable.nome }).from(empresasTable).where(eq(empresasTable.id, acesso.empresaId));
  if (!empresa) throw new Error("Empresa do acesso não encontrada");
  const [criada] = await tx
    .insert(entidadesFaturadorasTable)
    .values({ nome: empresa.nome, tipo: "propria" })
    .returning();
  await auditar(acesso, tx, {
    acao: "entidade_faturadora.criar",
    entidade: "entidade_faturadora",
    entidadeId: criada!.id,
    depois: paraAuditoriaDaEntidade(criada!),
  });
}

export function listarEntidadesFaturadoras(acesso: Acesso): Promise<EntidadeFaturadora[]> {
  return acesso.run(async (tx) => {
    await garantirEntidadePropria(acesso, tx);
    return tx.select().from(entidadesFaturadorasTable).orderBy(asc(entidadesFaturadorasTable.id));
  });
}

export interface DadosDaEntidade {
  nome: string;
  tipo: EntidadeFaturadora["tipo"];
  cnpj?: string | null;
}

export function criarEntidadeFaturadora(acesso: Acesso, dados: DadosDaEntidade): Promise<Resultado<EntidadeFaturadora>> {
  const nome = dados.nome.trim();
  if (nome.length < 2) return Promise.resolve(falha("corpo_invalido"));
  const cnpj = lerCnpj(dados.cnpj);
  if (!cnpj.ok) return Promise.resolve(falha("documento_invalido"));
  return comTraducao(() =>
    acesso.run(async (tx) => {
      if (dados.tipo === "propria") {
        // Mesmo trinco da criação automática: as duas vias se enfileiram e uma só vence.
        await travarEntidadePropria(acesso, tx);
        if (await temEntidadePropria(acesso, tx)) return falha("entidade_propria_existente");
      }
      const [criada] = await tx
        .insert(entidadesFaturadorasTable)
        .values({ nome, tipo: dados.tipo, cnpj: cnpj.digitos ?? null })
        .returning();
      await auditar(acesso, tx, {
        acao: "entidade_faturadora.criar",
        entidade: "entidade_faturadora",
        entidadeId: criada!.id,
        depois: paraAuditoriaDaEntidade(criada!),
      });
      return ok(criada!);
    }),
  );
}

export function alterarEntidadeFaturadora(
  acesso: Acesso,
  id: number,
  mudanca: { nome?: string; cnpj?: string | null },
): Promise<Resultado<EntidadeFaturadora>> {
  const campos: Partial<typeof entidadesFaturadorasTable.$inferInsert> = {};
  if (mudanca.nome !== undefined) {
    const nome = mudanca.nome.trim();
    if (nome.length < 2) return Promise.resolve(falha("corpo_invalido"));
    campos.nome = nome;
  }
  if (mudanca.cnpj !== undefined) {
    const cnpj = lerCnpj(mudanca.cnpj);
    if (!cnpj.ok) return Promise.resolve(falha("documento_invalido"));
    campos.cnpj = cnpj.digitos;
  }
  return comTraducao(() =>
    acesso.run(async (tx) => {
      const [atual] = await tx.select().from(entidadesFaturadorasTable).where(eq(entidadesFaturadorasTable.id, id)).for("update");
      if (!atual) return falha("nao_encontrado");
      const [nova] = await tx.update(entidadesFaturadorasTable).set(campos).where(eq(entidadesFaturadorasTable.id, id)).returning();
      const alteradas = Object.keys(campos);
      await auditar(acesso, tx, {
        acao: "entidade_faturadora.alterar",
        entidade: "entidade_faturadora",
        entidadeId: id,
        antes: paraAuditoriaDaEntidade(atual, alteradas),
        depois: paraAuditoriaDaEntidade(nova!, alteradas),
      });
      return ok(nova!);
    }),
  );
}
