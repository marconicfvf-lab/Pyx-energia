// As três seções da Plataforma ficam numa rota só, escolhidas por `?aba=` (e, nas distribuidoras,
// `&uf=`): o "voltar" do celular e o recarregar da página mantêm a seção. Arquivo puro (sem React):
// testado com `node --test`.
import { UFS, type Uf } from "../../lib/ufs.ts";

export const ABAS = [
  { id: "empresas", rotulo: "Empresas" },
  { id: "planos", rotulo: "Planos" },
  { id: "distribuidoras", rotulo: "Distribuidoras" },
] as const;

export type IdDaAba = (typeof ABAS)[number]["id"];

export const ABA_PADRAO: IdDaAba = "empresas";

export interface EstadoDaPlataforma {
  aba: IdDaAba;
  /** Filtro da lista de distribuidoras; vazio = todos os estados. */
  uf: Uf | "";
}

/** Lê a query string (com ou sem o `?`). O que for inválido cai no padrão. */
export function lerPlataforma(search: string): EstadoDaPlataforma {
  const params = new URLSearchParams(search);
  const aba = ABAS.find((a) => a.id === params.get("aba"))?.id ?? ABA_PADRAO;
  const uf = (params.get("uf") ?? "").toUpperCase();
  return { aba, uf: UFS.find((u) => u === uf) ?? "" };
}

/** A query string (com `?`), só com o que difere do padrão; a UF só vale nas distribuidoras. */
export function escreverPlataforma({ aba, uf }: EstadoDaPlataforma): string {
  const params = new URLSearchParams();
  if (aba !== ABA_PADRAO) params.set("aba", aba);
  if (aba === "distribuidoras" && uf) params.set("uf", uf);
  const texto = params.toString();
  return texto ? `?${texto}` : "";
}
