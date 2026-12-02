// A folha de responsável do lead: as opções do seletor e o que enviar. Arquivo puro (sem React):
// testado com `node --test`.
import type { Perfil } from "@workspace/api-client-react";

export interface MembroParaResponsavel {
  id: number;
  nome: string | null;
  email: string;
  ativo: boolean;
  perfil: Perfil;
}

export interface OpcaoDeResponsavel {
  valor: string;
  rotulo: string;
}

const pode = (m: MembroParaResponsavel) => m.ativo && (m.perfil === "administrador" || m.perfil === "vendedor");

/**
 * Administradores e vendedores ativos. O responsável atual que não pode mais ser escolhido
 * (desativado, ou de outro perfil) continua na lista, marcado, para o seletor mostrar a verdade.
 */
export function opcoesDeResponsavel(
  membros: readonly MembroParaResponsavel[],
  atual: { id: number | null; nome: string | null },
): OpcaoDeResponsavel[] {
  const opcoes = membros.filter(pode).map((m) => ({ valor: String(m.id), rotulo: m.nome ?? m.email }));
  if (atual.id !== null && !opcoes.some((o) => o.valor === String(atual.id))) {
    const registro = membros.find((m) => m.id === atual.id);
    const nome = registro ? (registro.nome ?? registro.email) : (atual.nome ?? `Membro nº ${atual.id}`);
    const marca = registro && registro.ativo ? "não pode ser responsável" : "inativo";
    opcoes.push({ valor: String(atual.id), rotulo: `${nome} (${marca})` });
  }
  return opcoes;
}

/** O corpo a enviar, ou null quando nada mudou (fecha sem pedir; o servidor recusaria o inativo). */
export function mudancaDeResponsavel(escolhido: string, atualId: number | null): { membroId: number | null } | null {
  const membroId = escolhido === "" ? null : Number(escolhido);
  return membroId === atualId ? null : { membroId };
}
