// O formulário da usina (cadastro e edição pelo administrador): campos, conferência local, corpo da
// API (na edição, só o que mudou) e onde cada recusa do servidor aparece. Margem e piso próprios
// vazios querem dizer "herda do gerador" e vão como null; a margem própria não passa da do gerador. Arquivo puro (sem React): testado com
// `node --test`.
import type {
  BrazilState,
  CadastroSituacao,
  Gerador,
  Usina,
  UsinaModalidade,
  UsinaNova,
  UsinaUpdate,
} from "@workspace/api-client-react";
import { energiaKwhMes, percentual } from "../../lib/formato.ts";
import {
  LIMITES,
  lerPercentual,
  margemDaUsinaPassaDoTeto,
  mensagemDaUsinaAcimaDoGerador,
  mensagemDoPisoAcimaDaMargem,
} from "./margens.ts";
import { lerNumeroBr, mensagemDoNumero, textoDoNumero } from "../../lib/numeroBr.ts";

export interface CamposDaUsina {
  nome: string;
  uf: BrazilState | "";
  /** Id da distribuidora; vazio até escolher (e depois de trocar a UF). */
  distribuidoraId: string;
  /** Como a pessoa digitou ("1.250,5"). */
  capacidadeKwp: string;
  geracaoPrevistaKwhMes: string;
  energiaLivreKwhMes: string;
  modalidade: UsinaModalidade;
  /** Vazio: herda do gerador. */
  margemMaxima: string;
  /** Vazio: herda do gerador. */
  pisoSpread: string;
  /** Só na edição. */
  situacao: CadastroSituacao | "";
}

export type ErrosDaUsina = Partial<Record<keyof CamposDaUsina, string>>;

export const CAMPOS_VAZIOS_DA_USINA: CamposDaUsina = {
  nome: "",
  uf: "",
  distribuidoraId: "",
  capacidadeKwp: "",
  geracaoPrevistaKwhMes: "",
  energiaLivreKwhMes: "",
  modalidade: "gd1",
  margemMaxima: "",
  pisoSpread: "",
  situacao: "",
};

export function camposDaUsina(u: Usina): CamposDaUsina {
  return {
    nome: u.nome,
    uf: u.uf,
    distribuidoraId: String(u.distribuidoraId),
    capacidadeKwp: textoDoNumero(u.capacidadeKwp),
    geracaoPrevistaKwhMes: textoDoNumero(u.geracaoPrevistaKwhMes),
    energiaLivreKwhMes: textoDoNumero(u.energiaLivreKwhMes),
    modalidade: u.modalidade,
    margemMaxima: u.margemMaxima === null ? "" : textoDoNumero(u.margemMaxima),
    pisoSpread: u.pisoSpread === null ? "" : textoDoNumero(u.pisoSpread),
    situacao: u.situacao,
  };
}

/** Os padrões do gerador, que a usina herda quando margem ou piso próprios ficam vazios. */
export type PadroesDoGerador = Pick<Gerador, "margemPadrao" | "pisoSpreadPadrao">;

export type ContextoDaUsina =
  | { modo: "criar"; gerador: PadroesDoGerador }
  | { modo: "editar"; original: Usina; gerador: PadroesDoGerador };

export interface ResultadoDaUsina<Dados> {
  erros: ErrosDaUsina;
  /** Presente só quando não há erro. Na edição, `{}` quer dizer que nada mudou. */
  dados?: Dados;
}

interface Quantidade {
  vazio: string;
  /** Limite de cima e a frase de quando passa dele. */
  maximo: number;
  grande: string;
  casas: number;
  minimo?: { valor: number; erro: string };
}

function lerQuantidade(texto: string, regra: Quantidade): { valor: number } | { erro: string } {
  const lido = lerNumeroBr(texto, regra.casas);
  if (!lido.ok) return { erro: lido.motivo === "vazio" ? regra.vazio : mensagemDoNumero(lido.motivo, regra.casas) };
  if (regra.minimo && lido.valor < regra.minimo.valor) return { erro: regra.minimo.erro };
  if (lido.valor > regra.maximo) return { erro: regra.grande };
  return { valor: lido.valor };
}

type Opcional = { valor: number | null } | { erro: string };

/** Margem e piso próprios: vazio herda (null); preenchido segue as regras do percentual. */
function lerOpcional(texto: string): Opcional {
  if (texto.trim() === "") return { valor: null };
  const lido = lerPercentual(texto);
  return lido.ok ? { valor: lido.valor } : { erro: lido.erro };
}

interface Lidos {
  capacidade?: number;
  geracao?: number;
  energia?: number;
  margem?: number | null;
  piso?: number | null;
}

function conferir(campos: CamposDaUsina, gerador: PadroesDoGerador): { erros: ErrosDaUsina; lidos: Lidos } {
  const erros: ErrosDaUsina = {};
  const lidos: Lidos = {};

  const nome = campos.nome.trim();
  if (nome.length < 2) erros.nome = "Informe o nome da usina.";
  else if (nome.length > LIMITES.nome) erros.nome = `O nome pode ter até ${LIMITES.nome} caracteres.`;

  if (campos.uf === "") erros.uf = "Escolha a UF.";
  else if (campos.distribuidoraId === "") erros.distribuidoraId = "Escolha a distribuidora.";

  const capacidade = lerQuantidade(campos.capacidadeKwp, {
    vazio: "Informe a capacidade em kWp.",
    maximo: LIMITES.capacidadeMaximaKwp,
    grande: "A capacidade é grande demais.",
    casas: LIMITES.casasDaCapacidade,
    minimo: { valor: LIMITES.capacidadeMinimaKwp, erro: "A capacidade deve ser maior que zero." },
  });
  if ("erro" in capacidade) erros.capacidadeKwp = capacidade.erro;
  else lidos.capacidade = capacidade.valor;

  const geracao = lerQuantidade(campos.geracaoPrevistaKwhMes, {
    vazio: "Informe a geração prevista em kWh por mês.",
    maximo: LIMITES.energiaMaximaKwhMes,
    grande: "O valor é grande demais.",
    casas: LIMITES.casasDaEnergia,
  });
  if ("erro" in geracao) erros.geracaoPrevistaKwhMes = geracao.erro;
  else lidos.geracao = geracao.valor;

  const energia = lerQuantidade(campos.energiaLivreKwhMes, {
    vazio: "Informe a energia livre em kWh por mês.",
    maximo: LIMITES.energiaMaximaKwhMes,
    grande: "O valor é grande demais.",
    casas: LIMITES.casasDaEnergia,
  });
  if ("erro" in energia) erros.energiaLivreKwhMes = energia.erro;
  else {
    lidos.energia = energia.valor;
    if (lidos.geracao !== undefined && energia.valor > lidos.geracao) {
      erros.energiaLivreKwhMes = `A energia livre não pode passar da geração prevista (${energiaKwhMes(lidos.geracao)}).`;
    }
  }

  const margem = lerOpcional(campos.margemMaxima);
  if ("erro" in margem) erros.margemMaxima = margem.erro;
  else lidos.margem = margem.valor;
  const piso = lerOpcional(campos.pisoSpread);
  if ("erro" in piso) erros.pisoSpread = piso.erro;
  else lidos.piso = piso.valor;

  // O piso efetivo (o próprio ou o do gerador) não passa da margem efetiva: o banco confere o
  // mesmo, e aqui a frase diz de onde vem o valor que não vale.
  if (lidos.margem !== undefined && lidos.piso !== undefined) {
    if (lidos.margem !== null && lidos.piso !== null) {
      const acima = mensagemDoPisoAcimaDaMargem(lidos.margem, lidos.piso);
      if (acima) erros.pisoSpread = acima;
    } else if (lidos.piso !== null && lidos.piso > gerador.margemPadrao) {
      erros.pisoSpread = `O piso de spread (${percentual(lidos.piso, 2)}) ficaria acima da margem herdada do gerador (${percentual(gerador.margemPadrao, 2)}).`;
    } else if (lidos.margem !== null && lidos.margem < gerador.pisoSpreadPadrao) {
      erros.margemMaxima = `A margem (${percentual(lidos.margem, 2)}) ficaria abaixo do piso de spread herdado do gerador (${percentual(gerador.pisoSpreadPadrao, 2)}).`;
    }
  }
  // O teto (migração 0008): a margem própria não passa da margem do gerador.
  if (lidos.margem != null && !erros.margemMaxima && margemDaUsinaPassaDoTeto(lidos.margem, gerador.margemPadrao)) {
    erros.margemMaxima = mensagemDaUsinaAcimaDoGerador(gerador.margemPadrao);
  }
  return { erros, lidos };
}

const ORDEM: readonly (keyof CamposDaUsina)[] = [
  "nome",
  "uf",
  "distribuidoraId",
  "capacidadeKwp",
  "geracaoPrevistaKwhMes",
  "energiaLivreKwhMes",
  "modalidade",
  "margemMaxima",
  "pisoSpread",
  "situacao",
];

/** Os erros na ordem em que os campos aparecem (o primeiro recebe o foco). */
function ordenar(erros: ErrosDaUsina): ErrosDaUsina {
  return Object.fromEntries(ORDEM.filter((c) => erros[c]).map((c) => [c, erros[c]]));
}

export function validarUsina(campos: CamposDaUsina, contexto: { modo: "criar"; gerador: PadroesDoGerador }): ResultadoDaUsina<UsinaNova>;
export function validarUsina(
  campos: CamposDaUsina,
  contexto: { modo: "editar"; original: Usina; gerador: PadroesDoGerador },
): ResultadoDaUsina<UsinaUpdate>;
export function validarUsina(
  campos: CamposDaUsina,
  contexto: ContextoDaUsina,
): ResultadoDaUsina<UsinaNova> | ResultadoDaUsina<UsinaUpdate> {
  const { erros, lidos } = conferir(campos, contexto.gerador);
  if (Object.keys(erros).length > 0) return { erros: ordenar(erros) };

  const nome = campos.nome.trim();
  const uf = campos.uf as BrazilState;
  const distribuidoraId = Number(campos.distribuidoraId);
  const capacidadeKwp = lidos.capacidade!;
  const geracaoPrevistaKwhMes = lidos.geracao!;
  const energiaLivreKwhMes = lidos.energia!;
  const margemMaxima = lidos.margem!;
  const pisoSpread = lidos.piso!;

  if (contexto.modo === "criar") {
    const dados: UsinaNova = {
      nome,
      uf,
      distribuidoraId,
      capacidadeKwp,
      geracaoPrevistaKwhMes,
      energiaLivreKwhMes,
      modalidade: campos.modalidade,
      margemMaxima,
      pisoSpread,
    };
    return { erros, dados };
  }

  const o = contexto.original;
  const dados: UsinaUpdate = {};
  if (nome !== o.nome) dados.nome = nome;
  if (uf !== o.uf) dados.uf = uf;
  if (distribuidoraId !== o.distribuidoraId) dados.distribuidoraId = distribuidoraId;
  if (capacidadeKwp !== o.capacidadeKwp) dados.capacidadeKwp = capacidadeKwp;
  if (geracaoPrevistaKwhMes !== o.geracaoPrevistaKwhMes) dados.geracaoPrevistaKwhMes = geracaoPrevistaKwhMes;
  if (energiaLivreKwhMes !== o.energiaLivreKwhMes) dados.energiaLivreKwhMes = energiaLivreKwhMes;
  if (campos.modalidade !== o.modalidade) dados.modalidade = campos.modalidade;
  if (margemMaxima !== o.margemMaxima) dados.margemMaxima = margemMaxima;
  if (pisoSpread !== o.pisoSpread) dados.pisoSpread = pisoSpread;
  if (campos.situacao && campos.situacao !== o.situacao) dados.situacao = campos.situacao;
  return { erros, dados };
}

export type AlvoDaUsina = keyof CamposDaUsina | "geral";

/** Onde a recusa do servidor aparece: margem e piso junto do piso; o resto no topo. */
export function alvoDaRecusaDaUsina(codigo: string | null): AlvoDaUsina {
  return codigo === "valores_invalidos" ? "pisoSpread" : "geral";
}
