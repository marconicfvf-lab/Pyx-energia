// Auditoria: quem fez e a paginação por cursor. Arquivo puro (sem React): testado com `node --test`.
import type { EntradaDeAuditoria } from "@workspace/api-client-react";
import { ROTULO_DO_PERFIL } from "../../lib/permissoes.ts";

/** Linhas por página (a API aceita de 1 a 100). */
export const LIMITE_DA_PAGINA = 30;

/**
 * Como cada página da auditoria é consultada. As páginas de baixo dependem do cursor tirado da de
 * cima: se a primeira se recarregasse sozinha (foco da janela) com entradas novas, as de baixo
 * ficariam com cursores velhos e o histórico pularia entradas em silêncio. Por isso nenhuma se
 * recarrega com a tela aberta. A primeira, porém, não é guardada ao sair da tela (`gcTime: 0`):
 * ao abrir de novo busca do zero, com as entradas novas, e não mostra a guardada nem por um
 * instante (um "Carregar mais" ali sairia de um cursor velho). As mais antigas não mudam nunca.
 */
export function opcoesDaConsultaDaPagina(antesDe: number | undefined): {
  refetchOnWindowFocus: false;
  staleTime: number;
  gcTime?: number;
} {
  return { refetchOnWindowFocus: false, staleTime: Infinity, ...(antesDe === undefined ? { gcTime: 0 } : {}) };
}

/**
 * Os cursores das páginas pedidas depois de a tela trocar de layout (tabela no computador, lista no
 * celular). Trocar o layout remonta todas as páginas: a primeira, que não é guardada, busca de novo,
 * e as de baixo viriam do cache com cursores tirados da primeira página antiga; com entradas novas
 * no meio, as que ficam entre o fim da primeira nova e o cursor velho sumiriam em silêncio. Por
 * isso, ao trocar, só a primeira página fica ("Carregar mais" segue dela). `undefined` = a primeira.
 */
export function cursoresAposMudarLayout(
  grandeAntes: boolean,
  grandeAgora: boolean,
  cursores: readonly (number | undefined)[],
): (number | undefined)[] {
  return grandeAntes === grandeAgora ? [...cursores] : [undefined];
}

/**
 * O `antesDe` da próxima página: o id da última linha, se a página veio cheia. A lista vem da mais
 * nova para a mais antiga, então a última é a mais antiga. Página incompleta: acabou.
 */
export function proximoCursor(entradas: readonly Pick<EntradaDeAuditoria, "id">[], limite: number): number | null {
  if (entradas.length === 0 || entradas.length < limite) return null;
  return entradas[entradas.length - 1].id;
}

/** Quem fez: o nome do membro; sem membro, o sistema (acesso, convite aceito) ou a plataforma. */
export function quemFez(entrada: Pick<EntradaDeAuditoria, "membroNome" | "perfil">): string {
  const nome = entrada.membroNome?.trim();
  if (nome) return nome;
  if (entrada.perfil === "super_admin") return "Plataforma";
  return (ROTULO_DO_PERFIL as Record<string, string>)[entrada.perfil] ?? "Sistema";
}
