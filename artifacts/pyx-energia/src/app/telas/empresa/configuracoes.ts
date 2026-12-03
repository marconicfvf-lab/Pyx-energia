// Configurações da empresa: edição das listas (origens, motivos de perda), conferência do
// formulário e o corpo da API. Arquivo puro (sem React): testado com `node --test`.
import type { Configuracoes } from "@workspace/api-client-react";
import { UFS } from "../../lib/ufs.ts";

export interface CamposDasConfiguracoes {
  estadosAtendidos: string[];
  /** Como a pessoa digitou. */
  diasLeadParado: string;
  origensLead: string[];
  motivosPerda: string[];
  validadeConviteDias: string;
}

export type CampoDasConfiguracoes = keyof CamposDasConfiguracoes;
export type ErrosDasConfiguracoes = Partial<Record<CampoDasConfiguracoes, string>>;

/** Os limites que o servidor confere (contrato `Configuracoes`). */
export const LIMITES_DAS_CONFIGURACOES = {
  diasLeadParado: { minimo: 1, maximo: 365 },
  validadeConviteDias: { minimo: 1, maximo: 90 },
  itensPorLista: 50,
  tamanhoDoItem: 80,
} as const;

function ordenar(estados: readonly string[]): string[] {
  return [...estados].sort();
}

export function camposDasConfiguracoes(c: Configuracoes): CamposDasConfiguracoes {
  return {
    estadosAtendidos: ordenar(c.estadosAtendidos),
    diasLeadParado: String(c.diasLeadParado),
    origensLead: [...c.origensLead],
    motivosPerda: [...c.motivosPerda],
    validadeConviteDias: String(c.validadeConviteDias),
  };
}

/** A forma pela qual dois itens contam como o mesmo: sem espaços nas pontas e sem olhar a caixa. */
function chaveDoItem(texto: string): string {
  return texto.trim().toLocaleLowerCase("pt-BR");
}

/** Aparado, sem vazios e sem repetidos (o primeiro vale), na ordem em que estavam. */
function limparLista(lista: readonly string[]): string[] {
  const vistos = new Set<string>();
  const limpa: string[] = [];
  for (const item of lista) {
    const texto = item.trim();
    if (texto === "" || vistos.has(chaveDoItem(texto))) continue;
    vistos.add(chaveDoItem(texto));
    limpa.push(texto);
  }
  return limpa;
}

/** Põe o texto no fim da lista; devolve a mesma lista com o motivo quando não pode. */
export function adicionarItem(lista: readonly string[], texto: string): { lista: string[]; erro?: string } {
  const item = texto.trim();
  const { itensPorLista, tamanhoDoItem } = LIMITES_DAS_CONFIGURACOES;
  if (item === "") return { lista: [...lista], erro: "Escreva o texto antes de adicionar." };
  if (item.length > tamanhoDoItem) return { lista: [...lista], erro: `Cada item pode ter até ${tamanhoDoItem} caracteres.` };
  if (lista.some((existente) => chaveDoItem(existente) === chaveDoItem(item))) {
    return { lista: [...lista], erro: "Já está na lista." };
  }
  if (lista.length >= itensPorLista) return { lista: [...lista], erro: `A lista aceita até ${itensPorLista} itens.` };
  return { lista: [...lista, item] };
}

export function removerItem(lista: readonly string[], indice: number): string[] {
  return lista.filter((_, i) => i !== indice);
}

/** Marca ou desmarca um estado; a lista fica em ordem alfabética e só aceita siglas que existem. */
export function alternarEstado(estados: readonly string[], uf: string): string[] {
  if (!(UFS as readonly string[]).includes(uf)) return [...estados];
  return ordenar(estados.includes(uf) ? estados.filter((e) => e !== uf) : [...estados, uf]);
}

function inteiroEntre(texto: string, minimo: number, maximo: number): number | null {
  const limpo = texto.trim();
  if (!/^\d+$/.test(limpo)) return null;
  const n = Number(limpo);
  return n >= minimo && n <= maximo ? n : null;
}

function conferirLista(lista: readonly string[], nomeNoSingular: "uma origem" | "um motivo de perda"): { limpa: string[]; erro?: string } {
  const { itensPorLista, tamanhoDoItem } = LIMITES_DAS_CONFIGURACOES;
  const limpa = limparLista(lista);
  if (limpa.length === 0) {
    return { limpa, erro: `Deixe ao menos ${nomeNoSingular} na lista${nomeNoSingular === "uma origem" ? ": sem origem não dá para cadastrar um lead" : ": sem motivo não dá para marcar um lead como perdido"}.` };
  }
  if (limpa.length > itensPorLista) return { limpa, erro: `A lista aceita até ${itensPorLista} itens.` };
  if (limpa.some((item) => item.length > tamanhoDoItem)) return { limpa, erro: `Cada item pode ter até ${tamanhoDoItem} caracteres.` };
  return { limpa };
}

export function validarConfiguracoes(campos: CamposDasConfiguracoes): { erros: ErrosDasConfiguracoes; dados?: Configuracoes } {
  const erros: ErrosDasConfiguracoes = {};
  const { diasLeadParado, validadeConviteDias } = LIMITES_DAS_CONFIGURACOES;

  const estados = ordenar([...new Set(campos.estadosAtendidos)]);
  if (estados.some((uf) => !(UFS as readonly string[]).includes(uf))) erros.estadosAtendidos = "Há uma sigla de estado que não existe.";

  const dias = inteiroEntre(campos.diasLeadParado, diasLeadParado.minimo, diasLeadParado.maximo);
  if (dias === null) erros.diasLeadParado = `Informe um número inteiro de ${diasLeadParado.minimo} a ${diasLeadParado.maximo} dias.`;

  const origens = conferirLista(campos.origensLead, "uma origem");
  if (origens.erro) erros.origensLead = origens.erro;
  const motivos = conferirLista(campos.motivosPerda, "um motivo de perda");
  if (motivos.erro) erros.motivosPerda = motivos.erro;

  const validade = inteiroEntre(campos.validadeConviteDias, validadeConviteDias.minimo, validadeConviteDias.maximo);
  if (validade === null) erros.validadeConviteDias = `Informe um número inteiro de ${validadeConviteDias.minimo} a ${validadeConviteDias.maximo} dias.`;

  if (Object.keys(erros).length > 0) return { erros };
  return {
    erros,
    dados: {
      estadosAtendidos: estados as Configuracoes["estadosAtendidos"],
      diasLeadParado: dias as number,
      origensLead: origens.limpa,
      motivosPerda: motivos.limpa,
      validadeConviteDias: validade as number,
    },
  };
}

/** Os campos digitados já limpos diferem do que está salvo? (Estados não dependem da ordem; as listas dependem.) */
export function mudouAsConfiguracoes(campos: CamposDasConfiguracoes, salvas: Configuracoes): boolean {
  const mesmaLista = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  return !(
    mesmaLista(ordenar(campos.estadosAtendidos), ordenar(salvas.estadosAtendidos)) &&
    campos.diasLeadParado.trim() === String(salvas.diasLeadParado) &&
    campos.validadeConviteDias.trim() === String(salvas.validadeConviteDias) &&
    mesmaLista(limparLista(campos.origensLead), salvas.origensLead) &&
    mesmaLista(limparLista(campos.motivosPerda), salvas.motivosPerda)
  );
}

function listaDeTextos(valor: unknown): valor is string[] {
  return Array.isArray(valor) && valor.every((v) => typeof v === "string");
}

/**
 * O objeto completo das configurações, como o administrador o recebe no `/eu`; null se faltar
 * algum campo (o vendedor recebe só duas chaves) ou se algum vier com tipo errado.
 */
export function lerConfiguracoesCompletas(valor: unknown): Configuracoes | null {
  if (valor === null || typeof valor !== "object") return null;
  const c = valor as Record<string, unknown>;
  if (
    !listaDeTextos(c.estadosAtendidos) ||
    typeof c.diasLeadParado !== "number" ||
    !listaDeTextos(c.origensLead) ||
    !listaDeTextos(c.motivosPerda) ||
    typeof c.validadeConviteDias !== "number"
  ) {
    return null;
  }
  return c as unknown as Configuracoes;
}
