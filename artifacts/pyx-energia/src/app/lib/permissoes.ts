// O que cada perfil pode fazer nas telas (espelho da tabela 6.3 do desenho). A regra de verdade
// fica no servidor; aqui só se decide o que mostrar. O modo somente leitura (assinatura vencida)
// é conferido à parte, com `useSessao().somenteLeitura`. Arquivo puro: testado com `node --test`.
import type { Perfil } from "@workspace/api-client-react";

export const ACOES = [
  "lead.etapa",
  "lead.responsavel",
  "lead.excluir",
  "lead.converter",
  "lead.editar",
  "cliente.gravar",
  "cadastros.ver",
  "equipe.ver",
  "auditoria.ver",
  "campanhas.ver",
  "conversa.enviar",
] as const;

export type Acao = (typeof ACOES)[number];

const PERMITIDAS: Record<Perfil, ReadonlySet<Acao>> = {
  administrador: new Set(ACOES),
  // Cadastra lead e corrige os dados dos seus; etapa, responsável, conversão e mensagens ficam
  // com o administrador.
  vendedor: new Set<Acao>(["lead.editar"]),
  gerador: new Set<Acao>(),
  cliente: new Set<Acao>(),
};

export function pode(perfil: Perfil, acao: Acao): boolean {
  return PERMITIDAS[perfil]?.has(acao) ?? false;
}

export const ROTULO_DO_PERFIL: Record<Perfil, string> = {
  administrador: "Administrador",
  vendedor: "Vendedor",
  gerador: "Gerador",
  cliente: "Cliente",
};
