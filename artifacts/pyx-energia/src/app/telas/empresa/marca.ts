// Marca da empresa (nome e três cores): conferência do formulário, a marca candidata da prévia e os
// avisos de contraste. Arquivo puro (sem React): testado com `node --test`. As contas de cor são as
// do tema (`contraste`, `textoSobre`, `variaveisDaMarca`): nada é recalculado aqui.
import type { Marca } from "@workspace/api-client-react";
import { contraste } from "../../tema/tema.ts";

export interface CamposDaMarca {
  nomeExibicao: string;
  corPrimaria: string;
  corFundo: string;
  corDestaque: string;
  feitoComPyx: boolean;
}

export type CorDaMarca = "corPrimaria" | "corFundo" | "corDestaque";
export type ErrosDaMarca = Partial<Record<keyof CamposDaMarca, string>>;

export const LIMITE_DO_NOME = 120;
export const CONTRASTE_MINIMO = 4.5;

export function camposDaMarca(marca: Marca): CamposDaMarca {
  return {
    nomeExibicao: marca.nomeExibicao,
    corPrimaria: marca.corPrimaria,
    corFundo: marca.corFundo,
    corDestaque: marca.corDestaque,
    feitoComPyx: marca.feitoComPyx,
  };
}

/** `#RRGGBB` (aceita sem `#` e em qualquer caixa) em maiúsculas, ou null se não for uma cor assim. */
export function normalizarCor(texto: string): string | null {
  const limpo = texto.trim().replace(/^#/, "");
  return /^[0-9A-Fa-f]{6}$/.test(limpo) ? `#${limpo.toUpperCase()}` : null;
}

const MENSAGEM_DA_COR = "Informe a cor como #RRGGBB, por exemplo #0E2A22.";

export function validarMarca(campos: CamposDaMarca): { erros: ErrosDaMarca; dados?: Marca } {
  const erros: ErrosDaMarca = {};
  const nome = campos.nomeExibicao.trim();
  if (nome === "") erros.nomeExibicao = "Informe o nome que aparece no app.";
  else if (nome.length > LIMITE_DO_NOME) erros.nomeExibicao = `O nome pode ter até ${LIMITE_DO_NOME} caracteres.`;

  const cores = {
    corPrimaria: normalizarCor(campos.corPrimaria),
    corFundo: normalizarCor(campos.corFundo),
    corDestaque: normalizarCor(campos.corDestaque),
  };
  for (const chave of ["corPrimaria", "corFundo", "corDestaque"] as const) {
    if (cores[chave] === null) erros[chave] = MENSAGEM_DA_COR;
  }
  if (Object.keys(erros).length > 0) return { erros };
  return {
    erros,
    dados: {
      nomeExibicao: nome,
      corPrimaria: cores.corPrimaria as string,
      corFundo: cores.corFundo as string,
      corDestaque: cores.corDestaque as string,
      feitoComPyx: campos.feitoComPyx,
    },
  };
}

/**
 * A marca da prévia: o que já está digitado e vale; campo ainda incompleto (cor pela metade, nome
 * vazio) fica com o valor salvo, para a prévia não piscar nem quebrar enquanto a pessoa digita.
 */
export function marcaCandidata(campos: CamposDaMarca, salva: Marca): Marca {
  const nome = campos.nomeExibicao.trim();
  return {
    nomeExibicao: nome === "" ? salva.nomeExibicao : nome.slice(0, LIMITE_DO_NOME),
    corPrimaria: normalizarCor(campos.corPrimaria) ?? salva.corPrimaria,
    corFundo: normalizarCor(campos.corFundo) ?? salva.corFundo,
    corDestaque: normalizarCor(campos.corDestaque) ?? salva.corDestaque,
    feitoComPyx: campos.feitoComPyx,
  };
}

/** Há algo diferente do que está salvo (cor comparada já normalizada, nome já aparado)? */
export function mudouAMarca(campos: CamposDaMarca, salva: Marca): boolean {
  const igual = (digitada: string, gravada: string) => (normalizarCor(digitada) ?? digitada) === (normalizarCor(gravada) ?? gravada);
  return (
    campos.nomeExibicao.trim() !== salva.nomeExibicao ||
    !igual(campos.corPrimaria, salva.corPrimaria) ||
    !igual(campos.corFundo, salva.corFundo) ||
    !igual(campos.corDestaque, salva.corDestaque) ||
    campos.feitoComPyx !== salva.feitoComPyx
  );
}

export interface AvisoDeContraste {
  id: "principal-fundo" | "destaque-principal";
  texto: string;
}

function razao(a: string, b: string): { valor: number; texto: string } {
  const valor = contraste(a, b);
  return { valor, texto: valor.toFixed(1).replace(".", ",") };
}

/**
 * Os pares de cores escolhidas que ficam parecidos demais (contraste abaixo de 4,5:1), em palavras.
 * São dois: a cor principal sobre o fundo (títulos, botões e o fundo da página se tocam) e o
 * destaque sobre a cor principal (a marca e o item ativo no menu e na barra). O texto sobre cada
 * cor o app calcula sozinho, então o aviso não bloqueia: só diz que as áreas podem se misturar (o texto continua legível).
 * O destaque sobre o fundo não entra: o destaque nunca é texto sobre o fundo, e o âmbar da PYX
 * sobre o creme da PYX (1,9:1) avisaria sempre.
 */
export function avisosDeContraste(marca: Marca): AvisoDeContraste[] {
  const avisos: AvisoDeContraste[] = [];
  const principalFundo = razao(marca.corPrimaria, marca.corFundo);
  if (principalFundo.valor < CONTRASTE_MINIMO) {
    avisos.push({
      id: "principal-fundo",
      texto: `A cor principal e a cor de fundo são parecidas (contraste ${principalFundo.texto}:1; o mínimo para leitura é ${String(CONTRASTE_MINIMO).replace(".", ",")}:1). As áreas podem se misturar com o fundo da página, como os botões e a barra.`,
    });
  }
  const destaquePrincipal = razao(marca.corDestaque, marca.corPrimaria);
  if (destaquePrincipal.valor < CONTRASTE_MINIMO) {
    avisos.push({
      id: "destaque-principal",
      texto: `A cor de destaque e a cor principal são parecidas (contraste ${destaquePrincipal.texto}:1; o mínimo para leitura é ${String(CONTRASTE_MINIMO).replace(".", ",")}:1). O destaque pode se misturar com a cor principal, como o item ativo do menu e o nome da empresa.`,
    });
  }
  return avisos;
}

/** Sempre junto dos avisos: salvar continua permitido. */
export const NOTA_DO_CONTRASTE =
  "Você ainda pode salvar: o app escolhe sozinho texto claro ou escuro sobre cada cor, então o que está escrito continua legível.";
