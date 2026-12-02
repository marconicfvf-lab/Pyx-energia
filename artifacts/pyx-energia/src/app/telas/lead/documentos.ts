// Como os documentos do lead aparecem (e o nome do arquivo baixado). Arquivo puro (sem React):
// testado com `node --test`. A tela de cliente reaproveita estas funções.
import type { LeadDocument } from "@workspace/api-client-react";
import { data } from "../../lib/formato.ts";

export type DadosDoDocumento = Pick<LeadDocument, "id" | "kind" | "mimeType" | "fileName" | "caption" | "createdAt">;

const ROTULO_DO_TIPO: Record<LeadDocument["kind"], string> = {
  fatura: "Fatura",
  documento: "Documento",
  outro: "Outro",
};

const FORMATO: Record<string, { rotulo: string; extensao: string }> = {
  "application/pdf": { rotulo: "PDF", extensao: "pdf" },
  "image/png": { rotulo: "Imagem PNG", extensao: "png" },
  "image/jpeg": { rotulo: "Imagem JPEG", extensao: "jpg" },
  "image/webp": { rotulo: "Imagem WebP", extensao: "webp" },
};

export function rotuloDoTipo(tipo: LeadDocument["kind"]): string {
  return ROTULO_DO_TIPO[tipo] ?? "Documento";
}

/** O nome do arquivo, senão a legenda, senão o tipo com o número (`Fatura 4`). */
export function nomeDoDocumento(doc: DadosDoDocumento): string {
  return doc.fileName?.trim() || doc.caption?.trim() || `${rotuloDoTipo(doc.kind)} ${doc.id}`;
}

/** `Fatura · PDF · 01/12/2026`. */
export function descricaoDoDocumento(doc: DadosDoDocumento): string {
  const formato = FORMATO[doc.mimeType]?.rotulo ?? doc.mimeType;
  return `${rotuloDoTipo(doc.kind)} · ${formato} · ${data(doc.createdAt)}`;
}

/** O nome que o arquivo leva ao ser baixado: o original, ou `fatura-4.pdf` montado. */
export function nomeParaBaixar(doc: DadosDoDocumento): string {
  const original = doc.fileName?.trim();
  if (original) return original;
  const base = `${rotuloDoTipo(doc.kind).toLowerCase()}-${doc.id}`;
  const extensao = FORMATO[doc.mimeType]?.extensao;
  return extensao ? `${base}.${extensao}` : base;
}
