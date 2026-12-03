// Textos, etiquetas e a barra de "energia livre" das telas de geradores e usinas. Arquivo puro
// (sem React): testado com `node --test`.
import type { CadastroSituacao, UsinaModalidade } from "@workspace/api-client-react";
import type { Tom } from "../../componentes/Etiqueta.tsx";

/**
 * A fatia da geração prevista que está livre, de 0 a 1. Geração prevista zero, vazia ou inválida
 * dá 0 (sem divisão por zero); energia livre acima da geração prevista vale 100%.
 */
export function razaoDaEnergiaLivre(livre: number, prevista: number): number {
  if (!Number.isFinite(livre) || !Number.isFinite(prevista) || prevista <= 0) return 0;
  return Math.min(1, Math.max(0, livre / prevista));
}

export function rotuloDaBarra(livre: number, prevista: number): string {
  if (!Number.isFinite(prevista) || prevista <= 0) return "Sem geração prevista";
  return `${Math.round(razaoDaEnergiaLivre(livre, prevista) * 100)}% da geração prevista`;
}

export function rotuloDaModalidade(modalidade: UsinaModalidade): string {
  return modalidade === "gd2" ? "GD II" : "GD I";
}

/** A etiqueta de situação, no gênero do que se cadastra (o gerador é "Ativo"; a usina, "Ativa"). */
export function situacaoDoCadastro(situacao: CadastroSituacao, de: "gerador" | "usina"): { rotulo: string; tom: Tom } {
  const feminino = de === "usina";
  return situacao === "ativo"
    ? { rotulo: feminino ? "Ativa" : "Ativo", tom: "verde" }
    : { rotulo: feminino ? "Inativa" : "Inativo", tom: "neutro" };
}

export function rotuloDeUsinas(quantidade: number): string {
  if (quantidade === 0) return "Nenhuma usina";
  return quantidade === 1 ? "1 usina" : `${quantidade} usinas`;
}
