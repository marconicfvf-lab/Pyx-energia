import { and, desc, eq, ilike, or, asc, sql, type SQL } from "drizzle-orm";
import {
  auditar,
  clientesTable,
  entidadesFaturadorasTable,
  leadsTable,
  unidadesConsumidorasTable,
  type Acesso,
  type Cliente,
  type Tx,
  type UnidadeConsumidora,
} from "@workspace/db";
import { garantirEntidadePropria } from "./cadastros";
import { documentoParaQuemLe, normalizarDocumento } from "./documento";
import { mudarEtapa } from "./funil";
import { responsavelValido } from "./leads";
import { conferirLimite, LimiteDeClientes, travarLimite, TRAVA_CLIENTES } from "./limiteDeClientes";

export { LimiteDeClientes, TRAVA_CLIENTES };

export type ErroDeCliente =
  | "documento_invalido"
  | "documento_em_uso"
  | "responsavel_invalido"
  | "entidade_invalida"
  | "conversao_indisponivel"
  | "lead_ja_convertido"
  | "unidade_em_uso"
  | "corpo_invalido";

export type SituacaoDoCliente = Cliente["situacao"];

export interface DadosDoCliente {
  nome: string;
  cpfCnpj: string;
  email?: string | null;
  telefone?: string | null;
  responsavelMembroId?: number | null;
  entidadeFaturadoraId?: number;
}

export interface MudancaDoCliente extends Partial<DadosDoCliente> {
  situacao?: SituacaoDoCliente;
}

export interface DadosDaConversao {
  nome?: string;
  cpfCnpj?: string;
  email?: string | null;
  entidadeFaturadoraId?: number;
}

export type ClienteDetalhado = Cliente & { unidades: UnidadeConsumidora[] };

const ETAPAS_QUE_CONVERTEM = ["proposta_enviada", "assinatura"] as const;

interface ErroDoBanco {
  codigo: string | undefined;
  restricao: string | undefined;
}

function erroDoBanco(erro: unknown): ErroDoBanco {
  const causa = typeof erro === "object" && erro !== null ? (erro as { cause?: { code?: string; constraint?: string } }).cause : undefined;
  return { codigo: causa?.code, restricao: causa?.constraint };
}

/**
 * Erro do banco que é culpa dos dados enviados vira resultado; qualquer outro segue adiante.
 * 23505: documento, lead ou unidade repetidos (pela restrição); 23503: responsável, entidade ou
 * distribuidora que deixou de existir entre a conferência e a gravação.
 */
function traduzirErroDeCliente(erro: unknown): ErroDeCliente {
  const { codigo, restricao } = erroDoBanco(erro);
  if (codigo === "23505") {
    if (restricao === "clientes_empresa_id_lead_id") return "lead_ja_convertido";
    if (restricao === "unidades_consumidoras_empresa_distribuidora_numero") return "unidade_em_uso";
    if (restricao === "clientes_empresa_id_cpf_cnpj") return "documento_em_uso";
    throw erro;
  }
  if (codigo === "23503") {
    if (restricao === "clientes_responsavel_da_empresa_fk") return "responsavel_invalido";
    if (restricao === "clientes_entidade_da_empresa_fk") return "entidade_invalida";
    return "corpo_invalido";
  }
  throw erro;
}

async function comTraducao<T>(fn: () => Promise<T>): Promise<T | ErroDeCliente> {
  try {
    return await fn();
  } catch (erro) {
    return traduzirErroDeCliente(erro);
  }
}

function textoOpcional(valor: string | null | undefined): string | null | undefined {
  if (valor === undefined || valor === null) return valor;
  const aparado = valor.trim();
  return aparado === "" ? null : aparado;
}

const CHAVES_DO_CLIENTE = [
  "id",
  "tipoPessoa",
  "nome",
  "cpfCnpj",
  "email",
  "telefone",
  "responsavelMembroId",
  "entidadeFaturadoraId",
  "leadId",
  "situacao",
] as const;

function paraAuditoriaDoCliente(c: Cliente, chaves: readonly string[] = CHAVES_DO_CLIENTE) {
  const completo: Record<string, unknown> = { ...c };
  return Object.fromEntries(chaves.map((chave) => [chave, completo[chave]]));
}

// ---------- conferências compartilhadas ----------

/** A entidade pedida (da empresa) ou, sem pedido, a `propria` mais antiga; null se não existe. */
async function entidadeDoCliente(acesso: Acesso, tx: Tx, entidadeId: number | undefined): Promise<number | null> {
  if (entidadeId !== undefined) {
    const [entidade] = await tx
      .select({ id: entidadesFaturadorasTable.id })
      .from(entidadesFaturadorasTable)
      .where(and(eq(entidadesFaturadorasTable.id, entidadeId), eq(entidadesFaturadorasTable.empresaId, acesso.empresaId)));
    return entidade?.id ?? null;
  }
  await garantirEntidadePropria(acesso, tx);
  const [propria] = await tx
    .select({ id: entidadesFaturadorasTable.id })
    .from(entidadesFaturadorasTable)
    .where(and(eq(entidadesFaturadorasTable.tipo, "propria"), eq(entidadesFaturadorasTable.empresaId, acesso.empresaId)))
    .orderBy(asc(entidadesFaturadorasTable.id))
    .limit(1);
  return propria?.id ?? null;
}

// ---------- leitura ----------

export type ClienteDaLista = Cliente & { quantidadeDeUnidades: number };

export function listarClientes(
  acesso: Acesso,
  filtro: { search?: string; situacao?: SituacaoDoCliente },
): Promise<ClienteDaLista[]> {
  return acesso.run((tx) => {
    const condicoes: Array<SQL | undefined> = [eq(clientesTable.empresaId, acesso.empresaId)];
    const busca = filtro.search?.trim();
    if (busca) {
      const digitos = busca.replace(/\D/g, "");
      condicoes.push(
        or(ilike(clientesTable.nome, `%${busca}%`), digitos ? ilike(clientesTable.cpfCnpj, `%${digitos}%`) : undefined),
      );
    }
    if (filtro.situacao) condicoes.push(eq(clientesTable.situacao, filtro.situacao));
    // Uma consulta só: a contagem de unidades vem de uma subconsulta correlacionada, na mesma
    // transação (as políticas de linha valem para as duas tabelas).
    // Nomes qualificados à mão: o drizzle imprime as colunas sem a tabela dentro da subconsulta, e
    // `id` viraria o da própria unidade.
    const quantidadeDeUnidades = sql<number>`(
      select count(*)::int from unidades_consumidoras u
      where u.cliente_id = clientes.id and u.empresa_id = ${acesso.empresaId}
    )`.as("quantidade_de_unidades");
    return tx
      .select({ cliente: clientesTable, quantidadeDeUnidades })
      .from(clientesTable)
      .where(and(...condicoes))
      .orderBy(desc(clientesTable.id))
      .then((linhas) =>
        linhas.map((l) => ({
          ...l.cliente,
          cpfCnpj: documentoParaQuemLe(l.cliente.cpfCnpj, acesso.perfil),
          quantidadeDeUnidades: l.quantidadeDeUnidades,
        })),
      );
  });
}

export function detalharCliente(acesso: Acesso, clienteId: number): Promise<ClienteDetalhado | null> {
  return acesso.run(async (tx) => {
    const [cliente] = await tx
      .select()
      .from(clientesTable)
      .where(and(eq(clientesTable.id, clienteId), eq(clientesTable.empresaId, acesso.empresaId)));
    if (!cliente) return null;
    const unidades = await tx
      .select()
      .from(unidadesConsumidorasTable)
      .where(and(eq(unidadesConsumidorasTable.clienteId, clienteId), eq(unidadesConsumidorasTable.empresaId, acesso.empresaId)))
      .orderBy(asc(unidadesConsumidorasTable.id));
    return {
      ...cliente,
      cpfCnpj: documentoParaQuemLe(cliente.cpfCnpj, acesso.perfil),
      unidades: unidades.map((u) => ({ ...u, titularDocumento: documentoParaQuemLe(u.titularDocumento, acesso.perfil) })),
    };
  });
}

// ---------- criar ----------

export function criarCliente(acesso: Acesso, dados: DadosDoCliente): Promise<Cliente | ErroDeCliente> {
  const documento = normalizarDocumento(dados.cpfCnpj);
  if (!documento) return Promise.resolve("documento_invalido");
  const nome = dados.nome.trim();
  if (nome.length < 2) return Promise.resolve("corpo_invalido");

  return comTraducao(() =>
    acesso.run(async (tx): Promise<Cliente | ErroDeCliente> => {
      await travarLimite(acesso, tx);
      const responsavel = dados.responsavelMembroId ?? null;
      if (responsavel !== null && !(await responsavelValido(tx, acesso.empresaId, responsavel))) {
        return "responsavel_invalido";
      }
      const entidadeId = await entidadeDoCliente(acesso, tx, dados.entidadeFaturadoraId);
      if (entidadeId === null) return "entidade_invalida";
      await conferirLimite(acesso, tx);

      const [criado] = await tx
        .insert(clientesTable)
        .values({
          empresaId: acesso.empresaId,
          tipoPessoa: documento.tipo,
          nome,
          cpfCnpj: documento.digitos,
          email: textoOpcional(dados.email) ?? null,
          telefone: textoOpcional(dados.telefone) ?? null,
          responsavelMembroId: responsavel,
          entidadeFaturadoraId: entidadeId,
        })
        .returning();
      await auditar(acesso, tx, {
        acao: "cliente.criar",
        entidade: "cliente",
        entidadeId: criado!.id,
        depois: paraAuditoriaDoCliente(criado!),
      });
      return criado!;
    }),
  );
}

// ---------- converter lead ----------

export function converterLead(
  acesso: Acesso,
  leadId: number,
  dados: DadosDaConversao,
): Promise<Cliente | null | ErroDeCliente> {
  return comTraducao(() =>
    acesso.run(async (tx): Promise<Cliente | null | ErroDeCliente> => {
      await travarLimite(acesso, tx);
      const [lead] = await tx
        .select()
        .from(leadsTable)
        .where(and(eq(leadsTable.id, leadId), eq(leadsTable.empresaId, acesso.empresaId)))
        .for("update");
      if (!lead) return null;

      const [jaTem] = await tx
        .select({ id: clientesTable.id })
        .from(clientesTable)
        .where(and(eq(clientesTable.leadId, lead.id), eq(clientesTable.empresaId, acesso.empresaId)));
      if (jaTem) return "lead_ja_convertido";
      if (!(ETAPAS_QUE_CONVERTEM as readonly string[]).includes(lead.etapa)) return "conversao_indisponivel";

      const bruto = dados.cpfCnpj ?? lead.cpfCnpj;
      const documento = bruto ? normalizarDocumento(bruto) : null;
      if (!documento) return "documento_invalido";
      const nome = dados.nome === undefined ? lead.name : dados.nome.trim();
      if (dados.nome !== undefined && nome.length < 2) return "corpo_invalido";

      const entidadeId = await entidadeDoCliente(acesso, tx, dados.entidadeFaturadoraId);
      if (entidadeId === null) return "entidade_invalida";
      await conferirLimite(acesso, tx);
      // O responsável do lead pode ter saído da empresa ou mudado de perfil: só segue se ainda vale.
      const responsavel =
        lead.responsavelMembroId !== null && (await responsavelValido(tx, acesso.empresaId, lead.responsavelMembroId))
          ? lead.responsavelMembroId
          : null;

      const [criado] = await tx
        .insert(clientesTable)
        .values({
          empresaId: acesso.empresaId,
          tipoPessoa: documento.tipo,
          nome,
          cpfCnpj: documento.digitos,
          email: textoOpcional(dados.email) ?? null,
          telefone: lead.phone,
          responsavelMembroId: responsavel,
          entidadeFaturadoraId: entidadeId,
          leadId: lead.id,
          consentimentoEm: lead.consentAt,
          consentimentoTexto: lead.consentText,
        })
        .returning();
      await auditar(acesso, tx, {
        acao: "cliente.criar",
        entidade: "cliente",
        entidadeId: criado!.id,
        depois: paraAuditoriaDoCliente(criado!),
      });
      return criado!;
    }),
  );
}

// ---------- alterar ----------

export function alterarCliente(
  acesso: Acesso,
  clienteId: number,
  mudanca: MudancaDoCliente,
): Promise<Cliente | null | ErroDeCliente> {
  const campos: Partial<typeof clientesTable.$inferInsert> = {};
  if (mudanca.nome !== undefined) {
    const nome = mudanca.nome.trim();
    if (nome.length < 2) return Promise.resolve("corpo_invalido");
    campos.nome = nome;
  }
  if (mudanca.cpfCnpj !== undefined) {
    const documento = normalizarDocumento(mudanca.cpfCnpj);
    if (!documento) return Promise.resolve("documento_invalido");
    campos.cpfCnpj = documento.digitos;
    campos.tipoPessoa = documento.tipo;
  }
  if (mudanca.email !== undefined) campos.email = textoOpcional(mudanca.email);
  if (mudanca.telefone !== undefined) campos.telefone = textoOpcional(mudanca.telefone);
  if (mudanca.responsavelMembroId !== undefined) campos.responsavelMembroId = mudanca.responsavelMembroId;
  if (mudanca.situacao !== undefined) campos.situacao = mudanca.situacao;
  const situacaoPedida = mudanca.situacao;

  return comTraducao(() =>
    acesso.run(async (tx): Promise<Cliente | null | ErroDeCliente> => {
      // Quem pode virar cliente que conta para o limite passa pelo trinco antes de travar a linha.
      if (situacaoPedida !== undefined && situacaoPedida !== "inativo") await travarLimite(acesso, tx);
      const [atual] = await tx
        .select()
        .from(clientesTable)
        .where(and(eq(clientesTable.id, clienteId), eq(clientesTable.empresaId, acesso.empresaId)))
        .for("update");
      if (!atual) return null;

      if (campos.responsavelMembroId != null && !(await responsavelValido(tx, acesso.empresaId, campos.responsavelMembroId))) {
        return "responsavel_invalido";
      }
      if (mudanca.entidadeFaturadoraId !== undefined) {
        const entidadeId = await entidadeDoCliente(acesso, tx, mudanca.entidadeFaturadoraId);
        if (entidadeId === null) return "entidade_invalida";
        campos.entidadeFaturadoraId = entidadeId;
      }
      if (atual.situacao === "inativo" && situacaoPedida !== undefined && situacaoPedida !== "inativo") {
        await conferirLimite(acesso, tx);
      }

      const [novo] = await tx
        .update(clientesTable)
        .set(campos)
        .where(and(eq(clientesTable.id, clienteId), eq(clientesTable.empresaId, acesso.empresaId)))
        .returning();
      const alteradas = Object.keys(campos);
      await auditar(acesso, tx, {
        acao: "cliente.alterar",
        entidade: "cliente",
        entidadeId: clienteId,
        antes: paraAuditoriaDoCliente(atual, alteradas),
        depois: paraAuditoriaDoCliente(novo!, alteradas),
      });
      return novo!;
    }),
  );
}

// ---------- excluir ----------

export function excluirCliente(acesso: Acesso, clienteId: number): Promise<boolean> {
  return acesso.run(async (tx) => {
    const daEmpresa = and(eq(clientesTable.id, clienteId), eq(clientesTable.empresaId, acesso.empresaId));
    const [visto] = await tx.select({ leadId: clientesTable.leadId }).from(clientesTable).where(daEmpresa);
    if (!visto) return false;

    // Mesma ordem do funil: primeiro a linha do lead, depois a do cliente.
    let etapaDoLead: string | undefined;
    if (visto.leadId !== null) {
      const [lead] = await tx
        .select({ etapa: leadsTable.etapa })
        .from(leadsTable)
        .where(and(eq(leadsTable.id, visto.leadId), eq(leadsTable.empresaId, acesso.empresaId)))
        .for("update");
      etapaDoLead = lead?.etapa;
    }
    const [cliente] = await tx.select().from(clientesTable).where(daEmpresa).for("update");
    if (!cliente) return false;

    // Primeiro o lead, porque mudarEtapa atualiza a linha do cliente ligado; depois o cliente some.
    if (cliente.leadId !== null && etapaDoLead === "cliente_ativo") {
      const lead = await mudarEtapa(acesso, tx, cliente.leadId, { etapa: "assinatura" });
      if (lead?.etapa !== "assinatura") throw new Error("O lead do cliente excluído não voltou para assinatura");
    }

    // As unidades saem junto pela chave estrangeira em cascata.
    await tx.delete(clientesTable).where(daEmpresa);
    // Só o identificador: nome, documento e contato não ficam na auditoria de uma exclusão.
    await auditar(acesso, tx, { acao: "cliente.excluir", entidade: "cliente", entidadeId: clienteId });
    return true;
  });
}

// ---------- unidades consumidoras ----------

export interface DadosDaUnidade {
  numero: string;
  distribuidoraId: number;
  uf: UnidadeConsumidora["uf"];
  cidade: string;
  endereco?: string | null;
  classe?: string | null;
  subgrupo?: string | null;
  titularNome?: string | null;
  titularDocumento?: string | null;
}

export interface MudancaDaUnidade extends Partial<DadosDaUnidade> {
  situacao?: UnidadeConsumidora["situacao"];
}

const CHAVES_DA_UNIDADE = [
  "id",
  "clienteId",
  "numero",
  "distribuidoraId",
  "uf",
  "cidade",
  "endereco",
  "classe",
  "subgrupo",
  "titularNome",
  "titularDocumento",
  "situacao",
] as const;

function paraAuditoriaDaUnidade(u: UnidadeConsumidora, chaves: readonly string[] = CHAVES_DA_UNIDADE) {
  const completo: Record<string, unknown> = { ...u };
  return Object.fromEntries(chaves.map((chave) => [chave, completo[chave]]));
}

/** Campos da escrita da unidade já limpos; "documento_invalido" se o documento do titular não serve. */
function prepararUnidade(
  dados: MudancaDaUnidade,
): { campos: Partial<typeof unidadesConsumidorasTable.$inferInsert> } | ErroDeCliente {
  const campos: Partial<typeof unidadesConsumidorasTable.$inferInsert> = {};
  for (const chave of ["numero", "cidade"] as const) {
    if (dados[chave] !== undefined) {
      const texto = dados[chave].trim();
      if (texto === "") return "corpo_invalido";
      campos[chave] = texto;
    }
  }
  if (dados.distribuidoraId !== undefined) campos.distribuidoraId = dados.distribuidoraId;
  if (dados.uf !== undefined) campos.uf = dados.uf;
  if (dados.situacao !== undefined) campos.situacao = dados.situacao;
  for (const chave of ["endereco", "classe", "subgrupo", "titularNome"] as const) {
    if (dados[chave] !== undefined) campos[chave] = textoOpcional(dados[chave]);
  }
  if (dados.titularDocumento !== undefined) {
    const bruto = textoOpcional(dados.titularDocumento);
    if (bruto === null || bruto === undefined) {
      campos.titularDocumento = null;
    } else {
      const documento = normalizarDocumento(bruto);
      if (!documento) return "documento_invalido";
      campos.titularDocumento = documento.digitos;
    }
  }
  return { campos };
}

export function criarUnidade(
  acesso: Acesso,
  clienteId: number,
  dados: DadosDaUnidade,
): Promise<UnidadeConsumidora | null | ErroDeCliente> {
  const preparado = prepararUnidade(dados);
  if (typeof preparado === "string") return Promise.resolve(preparado);
  return comTraducao(() =>
    acesso.run(async (tx): Promise<UnidadeConsumidora | null> => {
      const [cliente] = await tx
        .select({ id: clientesTable.id })
        .from(clientesTable)
        .where(and(eq(clientesTable.id, clienteId), eq(clientesTable.empresaId, acesso.empresaId)));
      if (!cliente) return null;
      const [criada] = await tx
        .insert(unidadesConsumidorasTable)
        .values({
          ...preparado.campos,
          empresaId: acesso.empresaId,
          clienteId,
          numero: preparado.campos.numero as string,
          distribuidoraId: dados.distribuidoraId,
          uf: dados.uf,
          cidade: preparado.campos.cidade as string,
        })
        .returning();
      await auditar(acesso, tx, {
        acao: "unidade.criar",
        entidade: "unidade",
        entidadeId: criada!.id,
        depois: paraAuditoriaDaUnidade(criada!),
      });
      return criada!;
    }),
  );
}

export function alterarUnidade(
  acesso: Acesso,
  unidadeId: number,
  mudanca: MudancaDaUnidade,
): Promise<UnidadeConsumidora | null | ErroDeCliente> {
  const preparado = prepararUnidade(mudanca);
  if (typeof preparado === "string") return Promise.resolve(preparado);
  return comTraducao(() =>
    acesso.run(async (tx): Promise<UnidadeConsumidora | null> => {
      const [atual] = await tx
        .select()
        .from(unidadesConsumidorasTable)
        .where(and(eq(unidadesConsumidorasTable.id, unidadeId), eq(unidadesConsumidorasTable.empresaId, acesso.empresaId)))
        .for("update");
      if (!atual) return null;
      const [nova] = await tx
        .update(unidadesConsumidorasTable)
        .set(preparado.campos)
        .where(and(eq(unidadesConsumidorasTable.id, unidadeId), eq(unidadesConsumidorasTable.empresaId, acesso.empresaId)))
        .returning();
      const alteradas = Object.keys(preparado.campos);
      await auditar(acesso, tx, {
        acao: "unidade.alterar",
        entidade: "unidade",
        entidadeId: unidadeId,
        antes: paraAuditoriaDaUnidade(atual, alteradas),
        depois: paraAuditoriaDaUnidade(nova!, alteradas),
      });
      return nova!;
    }),
  );
}

export function excluirUnidade(acesso: Acesso, unidadeId: number): Promise<boolean> {
  return acesso.run(async (tx) => {
    const [apagada] = await tx
      .delete(unidadesConsumidorasTable)
      .where(and(eq(unidadesConsumidorasTable.id, unidadeId), eq(unidadesConsumidorasTable.empresaId, acesso.empresaId)))
      .returning({ id: unidadesConsumidorasTable.id });
    if (!apagada) return false;
    await auditar(acesso, tx, { acao: "unidade.excluir", entidade: "unidade", entidadeId: apagada.id });
    return true;
  });
}
