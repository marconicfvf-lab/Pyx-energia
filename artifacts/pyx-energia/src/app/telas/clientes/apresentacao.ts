// Textos e etiquetas das telas de clientes. Arquivo puro (sem React): testado com `node --test`.
import type {
  ClienteSituacao,
  Distribuidora,
  Perfil,
  PessoaTipo,
  UnidadeConsumidora,
} from "@workspace/api-client-react";
import type { Tom } from "../../componentes/Etiqueta.tsx";

export interface SituacaoDoCliente {
  id: ClienteSituacao;
  rotulo: string;
  tom: Tom;
}

export const SITUACOES_DO_CLIENTE: readonly SituacaoDoCliente[] = [
  { id: "em_adesao", rotulo: "Em adesão", tom: "ambar" },
  { id: "ativo", rotulo: "Ativo", tom: "verde" },
  { id: "inativo", rotulo: "Inativo", tom: "neutro" },
];

export function situacaoDoCliente(id: ClienteSituacao): SituacaoDoCliente {
  return SITUACOES_DO_CLIENTE.find((s) => s.id === id) ?? { id, rotulo: id, tom: "neutro" };
}

interface MembroParaNome {
  id: number;
  nome: string | null;
  email: string;
}

export interface ContextoDoResponsavel {
  perfil: Perfil;
  /** Só o administrador consegue listar os membros. */
  membros?: readonly MembroParaNome[];
  /** O vendedor só enxerga os clientes em que ele é o responsável. */
  nomeDoUsuario?: string | null;
}

/** O nome do responsável por extenso, ou o que dá para dizer de quem está olhando. */
export function nomeDoResponsavel(responsavelMembroId: number | null, contexto: ContextoDoResponsavel): string {
  if (responsavelMembroId === null) return "Sem responsável";
  if (contexto.perfil !== "administrador") return contexto.nomeDoUsuario?.trim() || "Você";
  if (!contexto.membros) return "…";
  const membro = contexto.membros.find((m) => m.id === responsavelMembroId);
  if (!membro) return "Responsável não encontrado";
  return membro.nome?.trim() || membro.email;
}

export function rotuloDeUnidades(quantidade: number): string {
  if (quantidade === 0) return "Nenhuma unidade";
  return quantidade === 1 ? "1 unidade" : `${quantidade} unidades`;
}

export function localDaUnidade(u: Pick<UnidadeConsumidora, "cidade" | "uf">): string {
  return `${u.cidade}/${u.uf}`;
}

/** O nome da distribuidora pelo id; "…" enquanto o catálogo não chegou. */
export function nomeDaDistribuidora(id: number, catalogo: readonly Pick<Distribuidora, "id" | "nome">[] | undefined): string {
  if (!catalogo) return "…";
  return catalogo.find((d) => d.id === id)?.nome ?? "Distribuidora não encontrada";
}

export function descricaoDoTipoDePessoa(tipo: PessoaTipo): string {
  return tipo === "fisica" ? "Pessoa física (CPF)" : "Pessoa jurídica (CNPJ)";
}
