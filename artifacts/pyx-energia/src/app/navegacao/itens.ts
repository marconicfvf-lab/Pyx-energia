// Itens de navegação por perfil. Arquivo puro (sem React): o ícone vai por nome e os componentes
// de navegação escolhem o desenho. Testado com `node --test`.
import type { Perfil } from "@workspace/api-client-react";

export type IdDoItem =
  | "leads"
  | "clientes"
  | "conversas"
  | "campanhas"
  | "geradores"
  | "equipe"
  | "empresa"
  | "avisos"
  | "auditoria"
  | "plataforma";

export interface Item {
  id: IdDoItem;
  rotulo: string;
  /** Relativo a /painel. */
  caminho: string;
}

const ITENS: Record<IdDoItem, Item> = {
  leads: { id: "leads", rotulo: "Leads", caminho: "/leads" },
  clientes: { id: "clientes", rotulo: "Clientes", caminho: "/clientes" },
  conversas: { id: "conversas", rotulo: "Conversas", caminho: "/conversas" },
  campanhas: { id: "campanhas", rotulo: "Campanhas", caminho: "/campanhas" },
  geradores: { id: "geradores", rotulo: "Geradores", caminho: "/geradores" },
  equipe: { id: "equipe", rotulo: "Equipe", caminho: "/equipe" },
  empresa: { id: "empresa", rotulo: "Empresa", caminho: "/empresa" },
  avisos: { id: "avisos", rotulo: "Avisos", caminho: "/avisos" },
  auditoria: { id: "auditoria", rotulo: "Auditoria", caminho: "/auditoria" },
  plataforma: { id: "plataforma", rotulo: "Plataforma", caminho: "/plataforma" },
};

const PRINCIPAIS: IdDoItem[] = ["leads", "clientes", "conversas"];
const MAIS_DO_ADMINISTRADOR: IdDoItem[] = ["campanhas", "geradores", "equipe", "empresa", "avisos", "auditoria"];

/** Principais: barra inferior no celular. Mais: a folha "Mais" (no computador, tudo no menu lateral). */
export function itensPara(perfil: Perfil, superAdmin: boolean): { principais: Item[]; mais: Item[] } {
  const principais = perfil === "administrador" || perfil === "vendedor" ? PRINCIPAIS : [];
  const mais = perfil === "administrador" ? [...MAIS_DO_ADMINISTRADOR] : [];
  if (superAdmin) mais.push("plataforma");
  return { principais: principais.map((id) => ITENS[id]), mais: mais.map((id) => ITENS[id]) };
}

/** Contagem mostrada como selo no item (hoje só os avisos abertos); 0 ou ausente: sem selo. */
export type Selos = Partial<Record<IdDoItem, number>>;

/** O item a que pertence um caminho relativo a /painel (`/leads/12` → `leads`), ou null. */
export function itemDaRota(caminho: string): IdDoItem | null {
  const primeira = caminho.split("/")[1] ?? "";
  return primeira in ITENS ? (primeira as IdDoItem) : null;
}
