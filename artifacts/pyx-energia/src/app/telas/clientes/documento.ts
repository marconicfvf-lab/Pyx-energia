// CPF e CNPJ nas telas de clientes: pontuação, máscara de privacidade e a regra de quem vê o
// número inteiro. É dado pessoal (LGPD): na lista, mascarado para todos; na ficha, inteiro só para
// o administrador. A regra de verdade é do servidor, que já devolve mascarado ao vendedor; aqui
// um valor mascarado passa sem mudança. Arquivo puro (sem React): testado com `node --test`.
import type { Perfil } from "@workspace/api-client-react";

export function somenteDigitos(texto: string): string {
  return texto.replace(/\D/g, "");
}

/** O servidor manda o documento com `*` no lugar dos dígitos escondidos quando quem lê não é administrador. */
export function jaMascarado(documento: string): boolean {
  return documento.includes("*");
}

/** `123.456.789-09` ou `12.345.678/0001-90`; outro tamanho volta como veio; vazio vira travessão. */
export function formatarDocumento(documento: string): string {
  const d = somenteDigitos(documento);
  if (d === "") return "—";
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  return documento;
}

/**
 * `***.456.789-**` (CPF) ou `**.345.678/0001-**` (CNPJ). Forma que não é nenhuma das duas não
 * mostra dígito algum; vazio vira travessão.
 */
export function mascararDocumento(documento: string): string {
  // Para o vendedor, o servidor já devolve mascarado: não mexer (senão viraria "***").
  if (jaMascarado(documento)) return documento;
  const d = somenteDigitos(documento);
  if (d === "") return "—";
  if (d.length === 11) return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
  if (d.length === 14) return `**.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-**`;
  return "***";
}

export interface ContextoDoDocumento {
  /** A lista mascara para todos; a ficha mostra inteiro só ao administrador. */
  onde: "lista" | "ficha";
  perfil: Perfil;
}

/** Decide, num lugar só, como o documento aparece para quem está olhando. */
export function documentoParaExibir(documento: string, { onde, perfil }: ContextoDoDocumento): string {
  if (onde === "ficha" && perfil === "administrador") return formatarDocumento(documento);
  return mascararDocumento(documento);
}

/** O que aparece no campo enquanto se digita: vira CNPJ a partir do 12º dígito. Corta no 14º. */
export function mascararEntrada(texto: string): string {
  const d = somenteDigitos(texto).slice(0, 14);
  if (d.length <= 11) {
    const partes = [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].filter(Boolean);
    const base = partes.join(".");
    return d.length > 9 ? `${base}-${d.slice(9)}` : base;
  }
  const base = `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}`;
  return d.length > 12 ? `${base}-${d.slice(12)}` : base;
}
