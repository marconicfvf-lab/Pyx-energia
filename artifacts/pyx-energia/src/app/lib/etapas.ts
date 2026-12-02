// As seis etapas do funil, na ordem, com o rótulo e o tom da etiqueta. A lista de etapas é a do
// contrato da API (LeadEtapa); só o texto e a cor da etiqueta moram aqui.
import type { LeadEtapa } from "@workspace/api-client-react";
import type { Tom } from "../componentes/Etiqueta.tsx";

export interface Etapa {
  id: LeadEtapa;
  rotulo: string;
  tom: Tom;
}

export const ETAPAS: readonly Etapa[] = [
  { id: "novo_lead", rotulo: "Novo lead", tom: "neutro" },
  { id: "fatura_recebida", rotulo: "Fatura recebida", tom: "ambar" },
  { id: "proposta_enviada", rotulo: "Proposta enviada", tom: "ambar" },
  { id: "assinatura", rotulo: "Assinatura", tom: "ambar" },
  { id: "cliente_ativo", rotulo: "Cliente ativo", tom: "verde" },
  { id: "perdido", rotulo: "Perdido", tom: "vermelho" },
];

export function etapa(id: LeadEtapa): Etapa {
  return ETAPAS.find((e) => e.id === id) ?? { id, rotulo: id, tom: "neutro" };
}
