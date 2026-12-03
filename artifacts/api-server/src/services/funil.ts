import { and, eq } from "drizzle-orm";
import {
  activitiesTable,
  auditar,
  clientesTable,
  empresasTable,
  leadsTable,
  type Acesso,
  type Lead,
  type LeadEtapa,
  type Tx,
} from "@workspace/db";
import { conferirLimite, travarLimite } from "./limiteDeClientes";

export const ETAPAS_ABERTAS: readonly LeadEtapa[] = [
  "novo_lead",
  "fatura_recebida",
  "proposta_enviada",
  "assinatura",
];

export const NOME_DA_ETAPA: Record<LeadEtapa, string> = {
  novo_lead: "Novo lead",
  fatura_recebida: "Fatura recebida",
  proposta_enviada: "Proposta enviada",
  assinatura: "Assinatura",
  cliente_ativo: "Cliente ativo",
  perdido: "Perdido",
};

export type ErroDoFunil = "motivo_obrigatorio" | "motivo_invalido" | "cliente_obrigatorio";

export class RegraDoFunil extends Error {
  constructor(readonly codigo: ErroDoFunil) {
    super(codigo);
    this.name = "RegraDoFunil";
  }
}

export interface MudancaDeEtapa {
  etapa: LeadEtapa;
  motivoPerda?: string;
  observacaoPerda?: string;
}

export interface MudancaPlanejada {
  etapa: LeadEtapa;
  motivoPerda: string | null;
  observacaoPerda: string | null;
}

/** Puro: valida a mudança contra o estado atual; devolve os campos a gravar ou lança RegraDoFunil. */
export function planejarMudanca(
  atual: { etapa: LeadEtapa },
  mudanca: MudancaDeEtapa,
  contexto: { motivosPerda: readonly string[]; temCliente: boolean },
): MudancaPlanejada | null {
  if (mudanca.etapa === atual.etapa) return null;
  if (mudanca.etapa === "perdido") {
    if (!mudanca.motivoPerda) throw new RegraDoFunil("motivo_obrigatorio");
    if (!contexto.motivosPerda.includes(mudanca.motivoPerda)) throw new RegraDoFunil("motivo_invalido");
    return {
      etapa: "perdido",
      motivoPerda: mudanca.motivoPerda,
      observacaoPerda: mudanca.observacaoPerda || null,
    };
  }
  if (mudanca.etapa === "cliente_ativo" && !contexto.temCliente) {
    throw new RegraDoFunil("cliente_obrigatorio");
  }
  return { etapa: mudanca.etapa, motivoPerda: null, observacaoPerda: null };
}

type SituacaoDoCliente = "em_adesao" | "ativo" | "inativo";

/**
 * Só mudanças que entram ou saem de cliente_ativo mexem no cliente; as demais devolvem null.
 * Ao sair, só um cliente ativo muda: um inativo (ou em adesão) fica como está, senão voltaria a
 * contar para o limite do plano sem conferência.
 */
function situacaoDoCliente(
  de: LeadEtapa,
  para: LeadEtapa,
  atual: SituacaoDoCliente | undefined,
): SituacaoDoCliente | null {
  if (para === "cliente_ativo") return "ativo";
  if (de !== "cliente_ativo" || atual !== "ativo") return null;
  return para === "perdido" ? "inativo" : "em_adesao";
}

/** Grava a mudança já planejada, a atividade, o efeito no cliente e a auditoria; o lead já está travado. */
async function aplicar(
  acesso: Acesso,
  tx: Tx,
  lead: Lead,
  plano: MudancaPlanejada,
  sufixoDoTexto: string,
  situacaoAtualDoCliente?: SituacaoDoCliente,
): Promise<Lead> {
  const [atualizado] = await tx
    .update(leadsTable)
    .set({
      etapa: plano.etapa,
      motivoPerda: plano.motivoPerda,
      observacaoPerda: plano.observacaoPerda,
    })
    .where(and(eq(leadsTable.id, lead.id), eq(leadsTable.empresaId, acesso.empresaId)))
    .returning();

  await tx.insert(activitiesTable).values({
    empresaId: acesso.empresaId,
    leadId: lead.id,
    type: "mudanca_etapa",
    content: `Etapa alterada de ${NOME_DA_ETAPA[lead.etapa]} para ${NOME_DA_ETAPA[plano.etapa]}${sufixoDoTexto}.`,
    autorMembroId: acesso.membroId,
  });

  const situacao = situacaoDoCliente(lead.etapa, plano.etapa, situacaoAtualDoCliente);
  if (situacao) {
    const saindo = lead.etapa === "cliente_ativo";
    await tx
      .update(clientesTable)
      .set({ situacao })
      .where(
        and(
          eq(clientesTable.leadId, lead.id),
          eq(clientesTable.empresaId, acesso.empresaId),
          // Ao sair, a escrita só vale se o cliente ainda estiver ativo.
          saindo ? eq(clientesTable.situacao, "ativo") : undefined,
        ),
      );
  }

  await auditar(acesso, tx, {
    acao: "lead.etapa",
    entidade: "lead",
    entidadeId: lead.id,
    antes: { etapa: lead.etapa, motivoPerda: lead.motivoPerda },
    depois: { etapa: plano.etapa, motivoPerda: plano.motivoPerda },
  });
  return atualizado;
}

async function travarLead(acesso: Acesso, tx: Tx, leadId: number): Promise<Lead | undefined> {
  const [lead] = await tx
    .select()
    .from(leadsTable)
    .where(and(eq(leadsTable.id, leadId), eq(leadsTable.empresaId, acesso.empresaId)))
    .for("update");
  return lead;
}

/** Aplica a mudança, a atividade, o efeito no cliente e a auditoria na transação. Devolve o lead ou null se não existe. */
export async function mudarEtapa(
  acesso: Acesso,
  tx: Tx,
  leadId: number,
  mudanca: MudancaDeEtapa,
): Promise<Lead | null> {
  // Entrar em cliente ativo pode aumentar o número de clientes que contam para o plano: o trinco
  // do limite vem antes da linha do lead, a mesma ordem da conversão.
  if (mudanca.etapa === "cliente_ativo") await travarLimite(acesso, tx);
  const lead = await travarLead(acesso, tx, leadId);
  if (!lead) return null;

  const [empresa] = await tx
    .select({ configuracoes: empresasTable.configuracoes })
    .from(empresasTable)
    .where(eq(empresasTable.id, acesso.empresaId));
  const [cliente] = await tx
    .select({ id: clientesTable.id, situacao: clientesTable.situacao })
    .from(clientesTable)
    .where(and(eq(clientesTable.leadId, lead.id), eq(clientesTable.empresaId, acesso.empresaId)));

  const plano = planejarMudanca(
    lead,
    mudanca,
    { motivosPerda: empresa?.configuracoes.motivosPerda ?? [], temCliente: Boolean(cliente) },
  );
  if (!plano) return lead;
  // Um cliente inativo que volta a ativo passa a contar para o limite; em adesão já contava.
  if (plano.etapa === "cliente_ativo" && cliente?.situacao === "inativo") await conferirLimite(acesso, tx);
  return aplicar(acesso, tx, lead, plano, "", cliente?.situacao);
}

const POSICAO_ABERTA = new Map(ETAPAS_ABERTAS.map((etapa, i) => [etapa, i]));

/**
 * Robô: só avança, só entre etapas abertas. Decide pela linha relida e travada na transação,
 * não pela cópia recebida, para que dois avanços simultâneos não levem o lead para trás.
 */
export async function avancarPeloRobo(
  acesso: Acesso,
  tx: Tx,
  lead: Lead,
  etapa: LeadEtapa,
): Promise<boolean> {
  const atual = await travarLead(acesso, tx, lead.id);
  if (!atual) return false;
  const de = POSICAO_ABERTA.get(atual.etapa);
  const para = POSICAO_ABERTA.get(etapa);
  if (de === undefined || para === undefined || para <= de) return false;
  await aplicar(acesso, tx, atual, { etapa, motivoPerda: null, observacaoPerda: null }, " pelo robô");
  return true;
}

const MS_POR_DIA = 86_400_000;

export function diasParado(
  ultimaMovimentacaoEm: Date,
  etapa: LeadEtapa,
  diasLeadParado: number,
  agora: Date = new Date(),
): number | null {
  if (etapa === "perdido" || etapa === "cliente_ativo") return null;
  const dias = Math.floor((agora.getTime() - ultimaMovimentacaoEm.getTime()) / MS_POR_DIA);
  return dias < diasLeadParado ? null : dias;
}
