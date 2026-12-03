// Avisos do administrador: a frase de cada aviso e o selo de abertos no menu. Arquivo puro (sem
// React): testado com `node --test`.
import type { Aviso } from "@workspace/api-client-react";

export function fraseDoAviso(aviso: Pick<Aviso, "tipo" | "leadId" | "leadNome" | "solicitanteNome">): string {
  if (aviso.tipo !== "contato_repetido") return `Aviso: ${aviso.tipo}`;
  const quem = aviso.solicitanteNome?.trim() || "Alguém";
  const lead = aviso.leadNome?.trim();
  if (aviso.leadId === null || !lead) return `${quem} tentou cadastrar um contato de um lead que não existe mais`;
  return `${quem} tentou cadastrar um contato que já é o lead ${lead}`;
}

/** Abrir o lead só faz sentido se ele ainda existe. */
export function caminhoDoLeadDoAviso(aviso: Pick<Aviso, "leadId" | "leadNome">): string | null {
  return aviso.leadId !== null && aviso.leadNome ? `/leads/${aviso.leadId}` : null;
}

export function textoDoSelo(abertos: number): string {
  return abertos > 99 ? "99+" : String(abertos);
}

/** "Avisos, 2 abertos": o selo é só visual; quem usa leitor de tela ouve a contagem no nome do item. */
export function nomeAcessivelComSelo(rotulo: string, abertos: number): string {
  if (abertos <= 0) return rotulo;
  return `${rotulo}, ${abertos} ${abertos === 1 ? "aberto" : "abertos"}`;
}
