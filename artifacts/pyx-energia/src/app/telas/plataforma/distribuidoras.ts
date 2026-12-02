// Distribuidoras do catálogo compartilhado: formulário, lista por UF e destino das recusas. Arquivo
// puro (sem React): testado com `node --test`.
import { UFS } from "../../lib/ufs.ts";

export interface DistribuidoraDaLista {
  id: number;
  nome: string;
  uf: string;
}

export interface CamposDaDistribuidora {
  nome: string;
  uf: string;
}

export function validarDistribuidora(campos: CamposDaDistribuidora): {
  erros: { nome?: string; uf?: string };
  dados?: { nome: string; uf: string };
} {
  const erros: { nome?: string; uf?: string } = {};
  const nome = campos.nome.trim();
  if (nome.length < 2 || nome.length > 120) erros.nome = "O nome precisa ter de 2 a 120 caracteres.";
  if (!UFS.some((u) => u === campos.uf)) erros.uf = "Escolha o estado.";
  if (Object.keys(erros).length > 0) return { erros };
  return { erros, dados: { nome, uf: campos.uf } };
}

export function contarPorUf(lista: readonly DistribuidoraDaLista[]): Record<string, number> {
  const contagem: Record<string, number> = {};
  for (const d of lista) contagem[d.uf] = (contagem[d.uf] ?? 0) + 1;
  return contagem;
}

/** O seletor do filtro: "Todos" com o total e cada UF que tem distribuidora, com a contagem. */
export function opcoesDeUf(lista: readonly DistribuidoraDaLista[], escolhida: string): { valor: string; rotulo: string }[] {
  const contagem = contarPorUf(lista);
  const ufs = Object.keys(contagem);
  if (escolhida !== "" && !ufs.includes(escolhida)) ufs.push(escolhida);
  ufs.sort();
  return [
    { valor: "", rotulo: `Todos os estados (${lista.length})` },
    ...ufs.map((uf) => ({ valor: uf, rotulo: `${uf} (${contagem[uf] ?? 0})` })),
  ];
}

/** Ordenadas por UF e nome; com `uf` vazia, todas. */
export function filtrarPorUf<T extends DistribuidoraDaLista>(lista: readonly T[], uf: string): T[] {
  return lista
    .filter((d) => uf === "" || d.uf === uf)
    .sort((a, b) => a.uf.localeCompare(b.uf) || a.nome.localeCompare(b.nome, "pt-BR"));
}

export function mudancasDaDistribuidora(
  atual: DistribuidoraDaLista,
  novos: { nome: string; uf: string },
): Partial<{ nome: string; uf: string }> {
  const mudancas: Partial<{ nome: string; uf: string }> = {};
  if (novos.nome !== atual.nome) mudancas.nome = novos.nome;
  if (novos.uf !== atual.uf) mudancas.uf = novos.uf;
  return mudancas;
}

export type AlvoDaDistribuidora = "nome" | "geral";

export function alvoDaRecusaDaDistribuidora(codigo: string | null): AlvoDaDistribuidora {
  return codigo === "distribuidora_em_uso" ? "nome" : "geral";
}

/** No modo "só a plataforma" não há empresa, e o catálogo é uma rota de empresa. */
export const NOTA_SEM_EMPRESA = "Para ver e editar as distribuidoras, entre em uma empresa ativa.";

/**
 * O catálogo é lido pela rota de cadastros, que só administrador e vendedor da empresa ativa abrem. Para o
 * super administrador com outro perfil nessa empresa, diz o motivo; os demais erros seguem como erro de tela.
 */
export function mensagemDoCatalogoRecusado(codigo: string | null): string | null {
  if (codigo !== "perfil_sem_permissao") return null;
  return "O catálogo é lido pela empresa em que você está, e o seu perfil nela não abre o cadastro de distribuidoras (só administrador e vendedor). Para ver e editar, entre em uma empresa em que você seja administrador.";
}
