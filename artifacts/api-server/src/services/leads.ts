import { and, asc, desc, eq, gte, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import {
  activitiesTable,
  auditar,
  clientesTable,
  conversationsTable,
  empresasTable,
  followUpTasksTable,
  leadsTable,
  membrosTable,
  usuariosTable,
  type Acesso,
  type Lead,
  type LeadEtapa,
  type Tx,
} from "@workspace/db";
import { mudarEtapa, diasParado as calcularDiasParado, type MudancaDeEtapa } from "./funil";
import { documentoParaQuemLe } from "./documento";
import { travarLimite } from "./limiteDeClientes";
import { normalizePhone } from "./phone";

type Etapa = LeadEtapa;
type Stage = Lead["stage"];

export interface FiltroDeLeads {
  search?: string;
  etapa?: Etapa;
  stage?: Stage;
  state?: Lead["state"];
  customerType?: Lead["customerType"];
  minBill?: number;
  origem?: string;
  /** 0 = sem responsável. */
  responsavelMembroId?: number;
}

/** O lead como a API o entrega: a linha do banco mais o que se calcula ou se junta. */
export type LeadDaApi = Lead & {
  origemDetalhe: string;
  responsavelNome: string | null;
  diasParado: number | null;
  clienteId: number | null;
  proximaAcao: { titulo: string; em: Date } | null;
};

export type LeadDaLista = LeadDaApi;

export interface ResumoDosLeads {
  porEtapa: Record<Etapa, number>;
  parados: number;
  semResponsavel: number;
}

const ETAPAS: readonly Etapa[] = [
  "novo_lead",
  "fatura_recebida",
  "proposta_enviada",
  "assinatura",
  "cliente_ativo",
  "perdido",
];

async function diasLeadParado(acesso: Acesso, tx: Tx): Promise<number> {
  const [empresa] = await tx
    .select({ configuracoes: empresasTable.configuracoes })
    .from(empresasTable)
    .where(eq(empresasTable.id, acesso.empresaId));
  const dias = empresa?.configuracoes.diasLeadParado;
  if (typeof dias !== "number") throw new Error("Empresa sem diasLeadParado nas configurações");
  return dias;
}

/**
 * "Parado" no SQL: mesma regra de diasParado() em funil.ts (etapa aberta e movimentação com pelo
 * menos `dias` dias inteiros, contados em horas para não depender de fuso ou horário de verão).
 */
function paradoSql(dias: number, agora: Date): SQL {
  return sql`(${leadsTable.etapa} not in ('perdido', 'cliente_ativo')
    and ${leadsTable.ultimaMovimentacaoEm} <= ${agora.toISOString()}::timestamptz - make_interval(hours => ${dias * 24}))`;
}

function selecionarLeads(tx: Tx) {
  return tx
    .select({
      lead: leadsTable,
      responsavelNome: sql<string | null>`coalesce(${usuariosTable.nome}, ${usuariosTable.email})`,
      clienteId: clientesTable.id,
    })
    .from(leadsTable)
    .leftJoin(
      membrosTable,
      and(eq(membrosTable.id, leadsTable.responsavelMembroId), eq(membrosTable.empresaId, leadsTable.empresaId)),
    )
    .leftJoin(usuariosTable, eq(usuariosTable.id, membrosTable.usuarioId))
    .leftJoin(
      clientesTable,
      and(eq(clientesTable.leadId, leadsTable.id), eq(clientesTable.empresaId, leadsTable.empresaId)),
    );
}

async function lerLeads(
  acesso: Acesso,
  tx: Tx,
  agora: Date,
  onde: SQL | undefined,
  ordem: SQL[],
  diasJaLidos?: number,
): Promise<LeadDaApi[]> {
  const dias = diasJaLidos ?? (await diasLeadParado(acesso, tx));
  const linhas = await selecionarLeads(tx)
    .where(and(eq(leadsTable.empresaId, acesso.empresaId), onde))
    .orderBy(...ordem);
  const ids = linhas.map((linha) => linha.lead.id);
  const proximas = ids.length
    ? await tx
        .selectDistinctOn([followUpTasksTable.leadId], {
          leadId: followUpTasksTable.leadId,
          titulo: followUpTasksTable.title,
          em: followUpTasksTable.dueAt,
        })
        .from(followUpTasksTable)
        .where(and(eq(followUpTasksTable.completed, false), inArray(followUpTasksTable.leadId, ids)))
        .orderBy(followUpTasksTable.leadId, asc(followUpTasksTable.dueAt))
    : [];
  const proximaDoLead = new Map(proximas.map((p) => [p.leadId, { titulo: p.titulo, em: p.em }]));
  return linhas.map(({ lead, responsavelNome, clienteId }) => ({
    ...lead,
    // Único ponto por onde um lead sai para a API (lista, ficha e toda rota que o devolve):
    // o documento inteiro é só do administrador, a mesma regra do cliente.
    cpfCnpj: documentoParaQuemLe(lead.cpfCnpj, acesso.perfil),
    origemDetalhe: lead.source,
    responsavelNome,
    diasParado: calcularDiasParado(lead.ultimaMovimentacaoEm, lead.etapa, dias, agora),
    clienteId,
    proximaAcao: proximaDoLead.get(lead.id) ?? null,
  }));
}

/** O lead do id, como o chamador o enxerga; null se não existe ou está fora da carteira dele. */
export async function lerLead(
  acesso: Acesso,
  tx: Tx,
  leadId: number,
  agora: Date = new Date(),
): Promise<LeadDaApi | null> {
  const [lead] = await lerLeads(acesso, tx, agora, eq(leadsTable.id, leadId), [asc(leadsTable.id)]);
  return lead ?? null;
}

export function listarLeads(
  acesso: Acesso,
  filtro: FiltroDeLeads,
  agora: Date = new Date(),
): Promise<LeadDaLista[]> {
  return acesso.run(async (tx) => {
    const dias = await diasLeadParado(acesso, tx);
    const condicoes: Array<SQL | undefined> = [];
    if (filtro.search) {
      const termo = `%${filtro.search}%`;
      condicoes.push(or(ilike(leadsTable.name, termo), ilike(leadsTable.phone, termo)));
    }
    if (filtro.etapa) condicoes.push(eq(leadsTable.etapa, filtro.etapa));
    if (filtro.stage) condicoes.push(eq(leadsTable.stage, filtro.stage));
    if (filtro.state) condicoes.push(eq(leadsTable.state, filtro.state));
    if (filtro.customerType) condicoes.push(eq(leadsTable.customerType, filtro.customerType));
    if (filtro.minBill !== undefined) condicoes.push(gte(leadsTable.averageBill, filtro.minBill));
    if (filtro.origem) condicoes.push(eq(leadsTable.origem, filtro.origem));
    if (filtro.responsavelMembroId !== undefined) {
      condicoes.push(
        filtro.responsavelMembroId === 0
          ? isNull(leadsTable.responsavelMembroId)
          : eq(leadsTable.responsavelMembroId, filtro.responsavelMembroId),
      );
    }
    const parado = paradoSql(dias, agora);
    // Primeiro os parados (movimentação mais antiga primeiro), depois os demais, do mais novo ao mais antigo.
    const ordem = [
      desc(sql`case when ${parado} then 1 else 0 end`),
      asc(sql`case when ${parado} then ${leadsTable.ultimaMovimentacaoEm} end`),
      desc(leadsTable.createdAt),
      desc(leadsTable.id),
    ];
    return lerLeads(acesso, tx, agora, and(...condicoes), ordem, dias);
  });
}

export function resumoDosLeads(acesso: Acesso, agora: Date = new Date()): Promise<ResumoDosLeads> {
  return acesso.run(async (tx) => {
    const dias = await diasLeadParado(acesso, tx);
    const porEtapaLinhas = await tx
      .select({ etapa: leadsTable.etapa, n: sql<string>`count(*)` })
      .from(leadsTable)
      .where(eq(leadsTable.empresaId, acesso.empresaId))
      .groupBy(leadsTable.etapa);
    const [totais] = await tx
      .select({
        parados: sql<string>`count(*) filter (where ${paradoSql(dias, agora)})`,
        semResponsavel: sql<string>`count(*) filter (where ${leadsTable.responsavelMembroId} is null)`,
      })
      .from(leadsTable)
      .where(eq(leadsTable.empresaId, acesso.empresaId));
    const porEtapa = Object.fromEntries(ETAPAS.map((etapa) => [etapa, 0])) as Record<Etapa, number>;
    for (const linha of porEtapaLinhas) porEtapa[linha.etapa] = Number(linha.n);
    return {
      porEtapa,
      parados: Number(totais?.parados ?? 0),
      semResponsavel: Number(totais?.semResponsavel ?? 0),
    };
  });
}

export interface DadosDoCadastro {
  name: string;
  phone: string;
  origem?: string;
  customerType?: Lead["customerType"];
  cpfCnpj?: string;
  company?: string;
  state?: Lead["state"];
  city?: string;
  distributor?: string;
  averageBill?: number;
  notes?: string;
}

export type ResultadoDoCadastro =
  | { ok: true; lead: LeadDaApi }
  | { ok: false; erro: "lead_ja_existe"; leadId: number }
  | { ok: false; erro: "contato_em_atendimento" }
  | { ok: false; erro: "origem_invalida" | "telefone_invalido" };

/** A origem de todo lead cadastrado por um vendedor; não depende da lista da empresa. */
const ORIGEM_DO_VENDEDOR = "vendedor";
const SOURCE_DO_CADASTRO = "painel";

export async function cadastrarLead(acesso: Acesso, dados: DadosDoCadastro): Promise<ResultadoDoCadastro> {
  const vendedor = acesso.perfil === "vendedor";
  if (!vendedor && acesso.perfil !== "administrador") {
    throw new Error("Cadastro de lead é só do administrador e do vendedor");
  }
  const telefone = normalizePhone(dados.phone);
  if (!telefone) return { ok: false, erro: "telefone_invalido" };

  return acesso.run(async (tx): Promise<ResultadoDoCadastro> => {
    let origem = ORIGEM_DO_VENDEDOR;
    if (!vendedor) {
      const [empresa] = await tx
        .select({ configuracoes: empresasTable.configuracoes })
        .from(empresasTable)
        .where(eq(empresasTable.id, acesso.empresaId));
      if (!dados.origem || !empresa?.configuracoes.origensLead.includes(dados.origem)) {
        return { ok: false, erro: "origem_invalida" };
      }
      origem = dados.origem;
    }

    // Primeiro o que o chamador enxerga: o lead dele (ou, para o administrador, da empresa).
    const [visivel] = await tx
      .select({ id: leadsTable.id })
      .from(leadsTable)
      .where(and(eq(leadsTable.phone, telefone), eq(leadsTable.empresaId, acesso.empresaId)));
    if (visivel) return { ok: false, erro: "lead_ja_existe", leadId: visivel.id };

    // Sem alvo de conflito: até a migração de contração há dois índices únicos de telefone
    // (o global antigo e o da empresa).
    const [criado] = await tx
      .insert(leadsTable)
      .values({
        empresaId: acesso.empresaId,
        name: dados.name,
        phone: telefone,
        customerType: dados.customerType,
        cpfCnpj: dados.cpfCnpj,
        company: dados.company,
        state: dados.state,
        city: dados.city,
        distributor: dados.distributor,
        averageBill: dados.averageBill,
        notes: dados.notes,
        source: SOURCE_DO_CADASTRO,
        origem,
        responsavelMembroId: vendedor ? acesso.membroId : null,
      })
      .onConflictDoNothing()
      .returning();
    if (!criado) {
      // O telefone existe fora do alcance do chamador: o administrador é avisado, e o chamador
      // não recebe nada do lead.
      await tx.execute(sql`select app.avisar_contato_repetido(${telefone})`);
      return { ok: false, erro: "contato_em_atendimento" };
    }

    await auditar(acesso, tx, {
      acao: "lead.criar",
      entidade: "lead",
      entidadeId: criado.id,
      depois: {
        name: criado.name,
        phone: criado.phone,
        origem: criado.origem,
        etapa: criado.etapa,
        responsavelMembroId: criado.responsavelMembroId,
      },
    });
    const lead = await lerLead(acesso, tx, criado.id);
    if (!lead) throw new Error("Lead cadastrado não foi lido de volta");
    return { ok: true, lead };
  });
}

export type ResultadoDaAlteracao =
  | { ok: true; lead: LeadDaApi }
  | { ok: false; erro: "nao_encontrado" | "telefone_invalido" | "perfil_sem_permissao" | "contato_em_atendimento" }
  | { ok: false; erro: "lead_ja_existe"; leadId: number };

export interface AlteracaoDoLead {
  name?: string;
  phone?: string;
  customerType?: Lead["customerType"];
  cpfCnpj?: string | null;
  company?: string | null;
  state?: Lead["state"];
  city?: string | null;
  distributor?: string | null;
  averageBill?: number | null;
  nextFollowUpAt?: Date | null;
  notes?: string | null;
  /** Contrato antigo: convertido em etapa pela função do banco; só o administrador. */
  stage?: Stage;
}

const CAMPOS_DE_DADOS = [
  "name",
  "phone",
  "customerType",
  "cpfCnpj",
  "company",
  "state",
  "city",
  "distributor",
  "averageBill",
  "nextFollowUpAt",
  "notes",
] as const;

function codigoDoBanco(erro: unknown): string | undefined {
  return typeof erro === "object" && erro !== null ? (erro as { cause?: { code?: string } }).cause?.code : undefined;
}

export async function alterarLead(
  acesso: Acesso,
  leadId: number,
  alteracao: AlteracaoDoLead,
): Promise<ResultadoDaAlteracao> {
  // A etapa é do administrador; o gatilho do banco é a segunda barreira.
  if (alteracao.stage !== undefined && acesso.perfil !== "administrador") {
    return { ok: false, erro: "perfil_sem_permissao" };
  }
  let telefone: string | undefined;
  if (alteracao.phone !== undefined) {
    const normalizado = normalizePhone(alteracao.phone);
    if (!normalizado) return { ok: false, erro: "telefone_invalido" };
    telefone = normalizado;
  }

  try {
    return await acesso.run(async (tx): Promise<ResultadoDaAlteracao> => {
      let etapaDoStage: Etapa | undefined;
      if (alteracao.stage !== undefined) {
        const resultado = await tx.execute<{ etapa: Etapa }>(
          sql`select app.etapa_de_stage(${alteracao.stage}::lead_stage) as etapa`,
        );
        etapaDoStage = resultado.rows[0]?.etapa;
        if (!etapaDoStage) throw new Error("Conversão de stage para etapa sem resultado");
        // Mesma ordem da conversão e do funil: trinco do limite de clientes antes da linha do lead.
        if (etapaDoStage === "cliente_ativo") await travarLimite(acesso, tx);
      }
      const [atual] = await tx
        .select()
        .from(leadsTable)
        .where(and(eq(leadsTable.id, leadId), eq(leadsTable.empresaId, acesso.empresaId)))
        .for("update");
      if (!atual) return { ok: false, erro: "nao_encontrado" };

      if (telefone !== undefined && telefone !== atual.phone) {
        const [repetido] = await tx
          .select({ id: leadsTable.id })
          .from(leadsTable)
          .where(and(eq(leadsTable.phone, telefone), eq(leadsTable.empresaId, acesso.empresaId)));
        if (repetido) return { ok: false, erro: "lead_ja_existe", leadId: repetido.id };
      }

      const novos: Record<string, unknown> = {};
      const antes: Record<string, unknown> = {};
      const depois: Record<string, unknown> = {};
      for (const campo of CAMPOS_DE_DADOS) {
        const enviado = campo === "phone" ? telefone : alteracao[campo];
        if (enviado === undefined) continue;
        // Quem não é administrador lê o documento mascarado e a ficha o devolve ao gravar: a máscara
        // do documento guardado não é um valor novo, o documento fica como está. (Para o
        // administrador, documentoParaQuemLe é o próprio documento e o `igual` abaixo já o pula.)
        if (campo === "cpfCnpj" && atual.cpfCnpj !== null && enviado === documentoParaQuemLe(atual.cpfCnpj, acesso.perfil)) {
          continue;
        }
        const valorAtual = atual[campo];
        const igual =
          enviado instanceof Date && valorAtual instanceof Date
            ? enviado.getTime() === valorAtual.getTime()
            : enviado === valorAtual;
        if (igual) continue;
        novos[campo] = enviado;
        antes[campo] = valorAtual;
        depois[campo] = enviado;
      }
      if (Object.keys(novos).length > 0) {
        await tx
          .update(leadsTable)
          .set(novos)
          .where(and(eq(leadsTable.id, leadId), eq(leadsTable.empresaId, acesso.empresaId)));
        await auditar(acesso, tx, {
          acao: "lead.alterar",
          entidade: "lead",
          entidadeId: leadId,
          antes,
          depois,
        });
      }

      if (etapaDoStage) await mudarEtapa(acesso, tx, leadId, { etapa: etapaDoStage });

      const lead = await lerLead(acesso, tx, leadId);
      if (!lead) return { ok: false, erro: "nao_encontrado" };
      return { ok: true, lead };
    });
  } catch (erro) {
    // O telefone já existe em um lead fora do alcance do chamador: nada dele é revelado.
    const codigo = codigoDoBanco(erro);
    if (codigo === "23505") return { ok: false, erro: "contato_em_atendimento" };
    throw erro;
  }
}

export function mudarEtapaDoLead(acesso: Acesso, leadId: number, mudanca: MudancaDeEtapa): Promise<LeadDaApi | null> {
  return acesso.run(async (tx) => {
    const lead = await mudarEtapa(acesso, tx, leadId, mudanca);
    return lead ? lerLead(acesso, tx, leadId) : null;
  });
}

const nomeDoMembro = sql<string | null>`coalesce(${usuariosTable.nome}, ${usuariosTable.email})`;

async function nomeDeQuemRespondia(tx: Tx, empresaId: number, membroId: number | null): Promise<string | null> {
  if (membroId === null) return null;
  const [membro] = await tx
    .select({ nome: nomeDoMembro })
    .from(membrosTable)
    .innerJoin(usuariosTable, eq(usuariosTable.id, membrosTable.usuarioId))
    .where(and(eq(membrosTable.id, membroId), eq(membrosTable.empresaId, empresaId)));
  return membro?.nome ?? null;
}

/** Membro ativo da empresa com perfil de administrador ou vendedor: quem pode responder por um lead ou cliente. */
export async function responsavelValido(
  tx: Tx,
  empresaId: number,
  membroId: number,
): Promise<{ nome: string | null } | undefined> {
  const [membro] = await tx
    .select({ nome: nomeDoMembro })
    .from(membrosTable)
    .innerJoin(usuariosTable, eq(usuariosTable.id, membrosTable.usuarioId))
    .where(
      and(
        eq(membrosTable.id, membroId),
        eq(membrosTable.empresaId, empresaId),
        eq(membrosTable.ativo, true),
        inArray(membrosTable.perfil, ["administrador", "vendedor"]),
      ),
    );
  return membro;
}

export function definirResponsavel(
  acesso: Acesso,
  leadId: number,
  membroId: number | null,
): Promise<LeadDaApi | null | "responsavel_invalido"> {
  return acesso.run(async (tx) => {
    const [lead] = await tx
      .select()
      .from(leadsTable)
      .where(and(eq(leadsTable.id, leadId), eq(leadsTable.empresaId, acesso.empresaId)))
      .for("update");
    if (!lead) return null;

    let novoNome: string | null = null;
    if (membroId !== null) {
      const membro = await responsavelValido(tx, acesso.empresaId, membroId);
      if (!membro) return "responsavel_invalido";
      novoNome = membro.nome;
    }

    if (lead.responsavelMembroId !== membroId) {
      const nomeAntigo = await nomeDeQuemRespondia(tx, acesso.empresaId, lead.responsavelMembroId);
      await tx
        .update(leadsTable)
        .set({ responsavelMembroId: membroId })
        .where(and(eq(leadsTable.id, leadId), eq(leadsTable.empresaId, acesso.empresaId)));
      await tx.insert(activitiesTable).values({
        empresaId: acesso.empresaId,
        leadId,
        type: "mudanca_responsavel",
        content: `Responsável alterado de ${nomeAntigo ?? "ninguém"} para ${novoNome ?? "ninguém"}.`,
        autorMembroId: acesso.membroId,
      });
      await auditar(acesso, tx, {
        acao: "lead.responsavel",
        entidade: "lead",
        entidadeId: leadId,
        antes: { responsavelMembroId: lead.responsavelMembroId },
        depois: { responsavelMembroId: membroId },
      });
    }
    return lerLead(acesso, tx, leadId);
  });
}

export function excluirLead(acesso: Acesso, leadId: number): Promise<boolean> {
  return acesso.run(async (tx) => {
    // Ordem de travas do webhook: conversa primeiro, depois o lead (o gatilho de mensagem trava o lead).
    await tx
      .select({ id: conversationsTable.id })
      .from(conversationsTable)
      .where(and(eq(conversationsTable.leadId, leadId), eq(conversationsTable.empresaId, acesso.empresaId)))
      .for("update");
    await tx
      .select({ id: leadsTable.id })
      .from(leadsTable)
      .where(and(eq(leadsTable.id, leadId), eq(leadsTable.empresaId, acesso.empresaId)))
      .for("update");
    // O lead apagado leva o histórico inteiro: as mensagens saem em cascata com a conversa.
    // Apaga por predicado, já com o lead travado: conversa ligada a ele entre uma leitura e outra não sobra órfã.
    // Descadastros (opt_outs) e contatos de campanha não são do lead e ficam.
    await tx
      .delete(conversationsTable)
      .where(and(eq(conversationsTable.leadId, leadId), eq(conversationsTable.empresaId, acesso.empresaId)));
    const [apagado] = await tx
      .delete(leadsTable)
      .where(and(eq(leadsTable.id, leadId), eq(leadsTable.empresaId, acesso.empresaId)))
      .returning({ id: leadsTable.id, etapa: leadsTable.etapa, origem: leadsTable.origem });
    if (!apagado) return false;
    // Sem nome, telefone nem documento: só o que identifica o registro e o estado em que estava.
    await auditar(acesso, tx, {
      acao: "lead.excluir",
      entidade: "lead",
      entidadeId: apagado.id,
      antes: { etapa: apagado.etapa, origem: apagado.origem },
    });
    return true;
  });
}

export async function detalharLead(acesso: Acesso, leadId: number) {
  return acesso.run(async (tx) => {
    const lead = await lerLead(acesso, tx, leadId);
    if (!lead) return null;
    const activities = await tx
      .select()
      .from(activitiesTable)
      .where(eq(activitiesTable.leadId, leadId))
      .orderBy(desc(activitiesTable.createdAt), desc(activitiesTable.id));
    const tasks = await tx
      .select()
      .from(followUpTasksTable)
      .where(eq(followUpTasksTable.leadId, leadId))
      .orderBy(asc(followUpTasksTable.dueAt));
    return { ...lead, activities, tasks };
  });
}
