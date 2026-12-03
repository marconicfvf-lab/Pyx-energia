// O formulário da unidade consumidora (cadastro e edição pelo administrador): campos, conferência
// local, corpo da API e onde cada recusa do servidor aparece. A distribuidora depende da UF: trocar
// a UF limpa a distribuidora escolhida. Arquivo puro (sem React): testado com `node --test`.
import type { BrazilState, CadastroSituacao, UnidadeConsumidora, UnidadeNova, UnidadeUpdate } from "@workspace/api-client-react";
import { mascararEntrada, somenteDigitos } from "./documento.ts";

export interface CamposDaUnidade {
  numero: string;
  uf: BrazilState | "";
  /** Id da distribuidora; vazio até escolher (e depois de trocar a UF). */
  distribuidoraId: string;
  cidade: string;
  endereco: string;
  classe: string;
  subgrupo: string;
  titularNome: string;
  titularDocumento: string;
  /** Só na edição. */
  situacao: CadastroSituacao | "";
}

export type ErrosDaUnidade = Partial<Record<keyof CamposDaUnidade, string>>;

export const CAMPOS_VAZIOS_DA_UNIDADE: CamposDaUnidade = {
  numero: "",
  uf: "",
  distribuidoraId: "",
  cidade: "",
  endereco: "",
  classe: "",
  subgrupo: "",
  titularNome: "",
  titularDocumento: "",
  situacao: "",
};

export function camposDaUnidade(u: UnidadeConsumidora): CamposDaUnidade {
  return {
    numero: u.numero,
    uf: u.uf,
    distribuidoraId: String(u.distribuidoraId),
    cidade: u.cidade,
    endereco: u.endereco ?? "",
    classe: u.classe ?? "",
    subgrupo: u.subgrupo ?? "",
    titularNome: u.titularNome ?? "",
    titularDocumento: u.titularDocumento ? mascararEntrada(u.titularDocumento) : "",
    situacao: u.situacao,
  };
}

/**
 * Escolher outra UF limpa a distribuidora (o catálogo é por UF); a mesma UF não mexe em nada. Serve a
 * qualquer formulário com UF e distribuidora (a unidade consumidora e a usina).
 */
export function mudarUf<Campos extends { uf: BrazilState | ""; distribuidoraId: string }>(campos: Campos, uf: string): Campos {
  if (uf === campos.uf) return campos;
  return { ...campos, uf: uf as BrazilState | "", distribuidoraId: "" };
}

export type ContextoDoFormularioDeUnidade = { modo: "criar" } | { modo: "editar"; original: UnidadeConsumidora };

export interface ResultadoDaUnidade<Dados> {
  erros: ErrosDaUnidade;
  /** Presente só quando não há erro. Na edição, `{}` quer dizer que nada mudou. */
  dados?: Dados;
}

const MAXIMOS: Partial<Record<keyof CamposDaUnidade, { limite: number; nome: string }>> = {
  numero: { limite: 40, nome: "O número" },
  cidade: { limite: 120, nome: "A cidade" },
  endereco: { limite: 300, nome: "O endereço" },
  classe: { limite: 60, nome: "A classe" },
  subgrupo: { limite: 60, nome: "O subgrupo" },
  titularNome: { limite: 120, nome: "O nome do titular" },
};

function conferir(campos: CamposDaUnidade): ErrosDaUnidade {
  const erros: ErrosDaUnidade = {};
  if (campos.numero.trim() === "") erros.numero = "Informe o número da unidade consumidora.";
  if (campos.uf === "") erros.uf = "Escolha a UF.";
  else if (campos.distribuidoraId === "") erros.distribuidoraId = "Escolha a distribuidora.";
  if (campos.cidade.trim() === "") erros.cidade = "Informe a cidade.";
  for (const [campo, regra] of Object.entries(MAXIMOS) as [keyof CamposDaUnidade, { limite: number; nome: string }][]) {
    if (!erros[campo] && campos[campo].trim().length > regra.limite) {
      erros[campo] = `${regra.nome} pode ter até ${regra.limite} caracteres.`;
    }
  }
  const documento = somenteDigitos(campos.titularDocumento);
  if (documento !== "" && documento.length !== 11 && documento.length !== 14) {
    erros.titularDocumento = "Informe o CPF (11 dígitos) ou o CNPJ (14 dígitos) do titular.";
  }
  return erros;
}

const OPCIONAIS = ["endereco", "classe", "subgrupo", "titularNome"] as const;

export function validarUnidade(campos: CamposDaUnidade, contexto: { modo: "criar" }): ResultadoDaUnidade<UnidadeNova>;
export function validarUnidade(
  campos: CamposDaUnidade,
  contexto: { modo: "editar"; original: UnidadeConsumidora },
): ResultadoDaUnidade<UnidadeUpdate>;
export function validarUnidade(
  campos: CamposDaUnidade,
  contexto: ContextoDoFormularioDeUnidade,
): ResultadoDaUnidade<UnidadeNova> | ResultadoDaUnidade<UnidadeUpdate> {
  const erros = conferir(campos);
  if (Object.keys(erros).length > 0) return { erros };

  const numero = campos.numero.trim();
  const cidade = campos.cidade.trim();
  const uf = campos.uf as BrazilState;
  const distribuidoraId = Number(campos.distribuidoraId);
  const documento = somenteDigitos(campos.titularDocumento);

  if (contexto.modo === "criar") {
    const dados: UnidadeNova = { numero, distribuidoraId, uf, cidade };
    for (const chave of OPCIONAIS) {
      const valor = campos[chave].trim();
      if (valor) dados[chave] = valor;
    }
    if (documento) dados.titularDocumento = documento;
    return { erros, dados };
  }

  const original = contexto.original;
  const dados: UnidadeUpdate = {};
  if (numero !== original.numero) dados.numero = numero;
  if (uf !== original.uf) dados.uf = uf;
  if (distribuidoraId !== original.distribuidoraId) dados.distribuidoraId = distribuidoraId;
  if (cidade !== original.cidade) dados.cidade = cidade;
  for (const chave of OPCIONAIS) {
    const valor = campos[chave].trim();
    if (valor !== (original[chave] ?? "")) dados[chave] = valor === "" ? null : valor;
  }
  if (documento !== (original.titularDocumento ?? "")) dados.titularDocumento = documento === "" ? null : documento;
  if (campos.situacao && campos.situacao !== original.situacao) dados.situacao = campos.situacao;
  return { erros, dados };
}

export type AlvoDaUnidade = keyof CamposDaUnidade | "geral";

/** Onde a recusa do servidor aparece: o número repetido junto do número; o resto, no topo. */
export function alvoDaRecusaDaUnidade(codigo: string | null): AlvoDaUnidade {
  if (codigo === "unidade_em_uso") return "numero";
  if (codigo === "documento_invalido") return "titularDocumento";
  return "geral";
}
