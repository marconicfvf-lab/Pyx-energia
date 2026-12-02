// A frase de cada linha da auditoria. Arquivo puro (sem React): testado com `node --test`.
//
// A auditoria do servidor guarda valor só dos campos não pessoais (margem, etapa, perfil…); dos
// demais guarda apenas que "alterou" ou "informou". A frase usa o valor quando existe e nunca
// tenta mostrar o que o servidor não guardou. Nenhum objeto vai cru para a tela: o que não dá
// para dizer em palavras some da frase.
import type { EntradaDeAuditoria } from "@workspace/api-client-react";
import { etapa } from "../../lib/etapas.ts";
import { data, percentual } from "../../lib/formato.ts";
import { ROTULO_DO_PERFIL } from "../../lib/permissoes.ts";

export type EntradaParaDescrever = Pick<EntradaDeAuditoria, "acao" | "entidade" | "entidadeId" | "antes" | "depois">;

export interface OpcoesDaDescricao {
  /** O nome do membro pelo número (a tela tem a equipe carregada); sem isso a frase diz "membro nº N". */
  nomeDoMembro?: (id: number) => string | undefined;
}

interface Alvo {
  /** "o" ou "a". */
  artigo: "o" | "a";
  nome: string;
  /** Sem número na frase (a empresa é uma só). */
  semNumero?: boolean;
}

const ALVOS: Record<string, Alvo> = {
  lead: { artigo: "o", nome: "lead" },
  cliente: { artigo: "o", nome: "cliente" },
  unidade: { artigo: "a", nome: "unidade" },
  gerador: { artigo: "o", nome: "gerador" },
  usina: { artigo: "a", nome: "usina" },
  entidade_faturadora: { artigo: "a", nome: "entidade faturadora" },
  membro: { artigo: "o", nome: "membro" },
  convite: { artigo: "o", nome: "convite" },
  aviso: { artigo: "o", nome: "aviso" },
  plano: { artigo: "o", nome: "plano" },
  distribuidora: { artigo: "a", nome: "distribuidora" },
  usuario: { artigo: "o", nome: "usuário" },
  empresa: { artigo: "a", nome: "empresa", semNumero: true },
};

/** Nome do campo como a tela o chama, com o artigo ("a margem padrão"). */
const CAMPOS: Record<string, string> = {
  nome: "o nome",
  name: "o nome",
  cnpj: "o CNPJ",
  cpfCnpj: "o CPF ou CNPJ",
  phone: "o telefone",
  telefone: "o telefone",
  email: "o e-mail",
  contatoNome: "o nome do contato",
  contatoEmail: "o e-mail do contato",
  contatoTelefone: "o telefone do contato",
  situacao: "a situação",
  margemPadrao: "a margem padrão",
  pisoSpreadPadrao: "o piso de spread padrão",
  margemMaxima: "a margem máxima",
  pisoSpread: "o piso de spread",
  distribuidoraId: "a distribuidora",
  distributor: "a distribuidora",
  uf: "o estado",
  state: "o estado",
  city: "a cidade",
  cidade: "a cidade",
  endereco: "o endereço",
  classe: "a classe",
  subgrupo: "o subgrupo",
  numero: "o número",
  titularNome: "o nome do titular",
  titularDocumento: "o documento do titular",
  capacidadeKwp: "a capacidade",
  geracaoPrevistaKwhMes: "a geração prevista",
  energiaLivreKwhMes: "a energia livre",
  modalidade: "a modalidade",
  tipo: "o tipo",
  tipoPessoa: "o tipo de pessoa",
  customerType: "o tipo de cliente",
  company: "a empresa do lead",
  averageBill: "o valor da conta",
  nextFollowUpAt: "o próximo contato",
  notes: "as observações",
  origem: "a origem",
  motivoPerda: "o motivo da perda",
  etapa: "a etapa",
  stage: "a etapa",
  responsavelMembroId: "o responsável",
  entidadeFaturadoraId: "a entidade faturadora",
  planoId: "o plano",
  assinaturaVenceEm: "o vencimento da assinatura",
  perfil: "o perfil",
  ativo: "a situação",
};

const CAMPOS_EM_PERCENTUAL = new Set(["margemPadrao", "pisoSpreadPadrao", "margemMaxima", "pisoSpread"]);

/** O que a auditoria grava no lugar de um valor que não guarda. */
const MARCADORES = new Set(["alterado", "informado"]);

const ROTULO_DA_MARCA: Record<string, string> = {
  nomeExibicao: "nome de exibição",
  corPrimaria: "cor principal",
  corFundo: "cor de fundo",
  corDestaque: "cor de destaque",
  feitoComPyx: "rodapé “feito com PYX”",
};

const ROTULO_DAS_CONFIGURACOES: Record<string, string> = {
  estadosAtendidos: "estados atendidos",
  diasLeadParado: "dias para lead parado",
  origensLead: "origens",
  motivosPerda: "motivos de perda",
  validadeConviteDias: "validade do convite",
};

type Registro = Record<string, unknown>;

function registro(valor: unknown): Registro | null {
  return valor !== null && typeof valor === "object" && !Array.isArray(valor) ? (valor as Registro) : null;
}

function chaves(a: Registro | null, b: Registro | null): string[] {
  return [...new Set([...Object.keys(b ?? {}), ...Object.keys(a ?? {})])];
}

function inteiro(valor: unknown): number | null {
  return typeof valor === "number" && Number.isInteger(valor) ? valor : null;
}

function numeroDaEntidade(id: string | null): string | null {
  return id !== null && /^\d+$/.test(id) ? id : null;
}

/** Junta com vírgula e "e" no fim: "a, b e c". */
function juntar(itens: string[]): string {
  if (itens.length <= 1) return itens.join("");
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

function minuscula(texto: string): string {
  return texto.charAt(0).toLowerCase() + texto.slice(1);
}

/** O valor em palavras, ou null quando não há valor para dizer (marcador, vazio, objeto). */
function valorLegivel(chave: string, valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === "boolean") return chave === "ativo" ? (valor ? "ativo" : "inativo") : valor ? "sim" : "não";
  if (typeof valor === "number") {
    if (!Number.isFinite(valor)) return null;
    return CAMPOS_EM_PERCENTUAL.has(chave) ? percentual(valor, 2) : valor.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  }
  if (typeof valor !== "string") return null;
  const texto = valor.trim();
  if (texto === "" || MARCADORES.has(texto) || texto.length > 60) return null;
  if (CAMPOS_EM_PERCENTUAL.has(chave) && /^-?\d+(\.\d+)?$/.test(texto)) return percentual(Number(texto), 2);
  if (chave === "etapa" || chave === "stage") return etapa(texto as never).rotulo;
  if (chave === "perfil") return (ROTULO_DO_PERFIL as Record<string, string>)[texto] ?? texto;
  if (/^\d{4}-\d{2}-\d{2}T/.test(texto)) return data(texto) === "—" ? null : data(texto);
  return texto;
}

function rotuloDoCampo(chave: string): string {
  return CAMPOS[chave] ?? `o campo ${chave}`;
}

function alvoDaFrase(prefixo: string, id: string | null): { alvo: Alvo; numero: string | null } | null {
  const alvo = ALVOS[prefixo];
  if (!alvo) return null;
  return { alvo, numero: alvo.semNumero ? null : numeroDaEntidade(id) };
}

/** "o lead nº 12", "a empresa". */
function nomeDoAlvo(a: { alvo: Alvo; numero: string | null }): string {
  return `${a.alvo.artigo} ${a.alvo.nome}${a.numero ? ` nº ${a.numero}` : ""}`;
}

/** "do lead nº 12", "da empresa". */
function dequemDoAlvo(a: { alvo: Alvo; numero: string | null }): string {
  return `${a.alvo.artigo === "o" ? "do" : "da"} ${a.alvo.nome}${a.numero ? ` nº ${a.numero}` : ""}`;
}

function alterouCampos(antes: Registro | null, depois: Registro | null, alvo: { alvo: Alvo; numero: string | null }): string {
  const lista = chaves(antes, depois);
  if (lista.length === 0) return `Alterou ${nomeDoAlvo(alvo)}`;
  const itens = lista.map((chave) => {
    const de = valorLegivel(chave, antes?.[chave]);
    const para = valorLegivel(chave, depois?.[chave]);
    return { rotulo: rotuloDoCampo(chave), de, para };
  });
  if (itens.length === 1) {
    const { rotulo, de, para } = itens[0];
    const valores = de !== null && para !== null ? ` de ${de} para ${para}` : "";
    return `Alterou ${rotulo} ${dequemDoAlvo(alvo)}${valores}`;
  }
  const textos = itens.map(({ rotulo, de, para }) => (de !== null && para !== null ? `${rotulo} (de ${de} para ${para})` : rotulo));
  return `Alterou ${juntar(textos)} ${dequemDoAlvo(alvo)}`;
}

function alterouEmpresa(antes: Registro | null, depois: Registro | null): string | null {
  const todas = chaves(antes, depois);
  const partes = todas.filter((c) => c === "marca" || c === "configuracoes");
  if (partes.length === 0) return null;
  const mudou = (rotulos: Record<string, string>, a: unknown, d: unknown): string[] => {
    const [ra, rd] = [registro(a), registro(d)];
    return Object.keys(rotulos).filter((k) => JSON.stringify(ra?.[k]) !== JSON.stringify(rd?.[k]));
  };
  const nomes = partes.map((c) => (c === "marca" ? "a marca" : "as configurações"));
  let frase = `Alterou ${juntar(nomes)} da empresa`;
  if (partes.length === 1) {
    const chave = partes[0];
    const rotulos = chave === "marca" ? ROTULO_DA_MARCA : ROTULO_DAS_CONFIGURACOES;
    const detalhes = mudou(rotulos, antes?.[chave], depois?.[chave]).map((k) => rotulos[k]);
    if (detalhes.length > 0) frase += ` (${detalhes.join(", ")})`;
  }
  return frase;
}

function nomeDoResponsavel(id: unknown, opcoes: OpcoesDaDescricao): string {
  const numero = inteiro(id);
  if (numero === null) return "ninguém";
  return opcoes.nomeDoMembro?.(numero) ?? `membro nº ${numero}`;
}

function frasesDoMembro(entrada: EntradaParaDescrever, opcoes: OpcoesDaDescricao): string {
  const id = Number(numeroDaEntidade(entrada.entidadeId));
  const nome = Number.isInteger(id) ? opcoes.nomeDoMembro?.(id) : undefined;
  const numero = numeroDaEntidade(entrada.entidadeId);
  const objeto = nome ?? (numero ? `o membro nº ${numero}` : "o membro");
  const deQuem = nome ? `de ${nome}` : numero ? `do membro nº ${numero}` : "do membro";
  const antes = registro(entrada.antes);
  const depois = registro(entrada.depois);
  const partes: string[] = [];
  const perfilAntes = valorLegivel("perfil", antes?.perfil);
  const perfilDepois = valorLegivel("perfil", depois?.perfil);
  if (perfilAntes !== null && perfilDepois !== null) partes.push(`Mudou o perfil ${deQuem} de ${perfilAntes} para ${perfilDepois}`);
  if (typeof depois?.ativo === "boolean" && antes?.ativo !== depois.ativo) {
    partes.push(`${depois.ativo ? "Reativou" : "Desativou"} ${objeto}`);
  }
  if (partes.length === 0) return `Alterou ${objeto}`;
  return partes.map((p, i) => (i === 0 ? p : minuscula(p))).join(" e ");
}

/**
 * A frase da linha: "Mudou a etapa do lead nº 12 de Novo lead para Proposta enviada". Ação que o app
 * não conhece volta como o código dela, sem quebrar.
 */
export function descreverAuditoria(entrada: EntradaParaDescrever, opcoes: OpcoesDaDescricao = {}): string {
  const codigo = typeof entrada.acao === "string" ? entrada.acao : "";
  if (codigo.trim() === "") return "Ação desconhecida";
  const [prefixo, verbo = ""] = codigo.split(".");
  const alvo = alvoDaFrase(prefixo, entrada.entidadeId);
  if (!alvo) return codigo;
  const antes = registro(entrada.antes);
  const depois = registro(entrada.depois);

  switch (codigo) {
    case "lead.etapa": {
      const de = valorLegivel("etapa", antes?.etapa);
      const para = valorLegivel("etapa", depois?.etapa);
      if (de === null || para === null) return `Mudou a etapa ${dequemDoAlvo(alvo)}`;
      const motivo = valorLegivel("motivoPerda", depois?.motivoPerda);
      return `Mudou a etapa ${dequemDoAlvo(alvo)} de ${de} para ${para}${motivo ? ` (motivo: ${motivo})` : ""}`;
    }
    case "lead.responsavel":
      return `Trocou o responsável ${dequemDoAlvo(alvo)} de ${nomeDoResponsavel(antes?.responsavelMembroId, opcoes)} para ${nomeDoResponsavel(depois?.responsavelMembroId, opcoes)}`;
    case "lead.criar": {
      const origem = valorLegivel("origem", depois?.origem);
      return `Cadastrou ${nomeDoAlvo(alvo)}${origem ? ` (origem: ${origem})` : ""}`;
    }
    case "membro.alterado":
      return frasesDoMembro(entrada, opcoes);
    case "membro.criado": {
      const perfil = valorLegivel("perfil", depois?.perfil);
      const numero = alvo.numero ? ` (membro nº ${alvo.numero})` : "";
      return `Entrou na equipe${perfil ? ` como ${perfil}` : ""}${numero}`;
    }
    case "convite.criado": {
      const perfil = valorLegivel("perfil", depois?.perfil);
      return `Convidou alguém para entrar${perfil ? ` como ${perfil}` : ""}${alvo.numero ? ` (convite nº ${alvo.numero})` : ""}`;
    }
    case "convite.revogado":
      return `Revogou ${nomeDoAlvo(alvo)}`;
    case "convite.substituido":
      return `Substituiu ${nomeDoAlvo(alvo)} por um novo`;
    case "convite.aceito":
      return `Aceitou ${nomeDoAlvo(alvo)} e entrou na equipe`;
    case "convite.descartado":
      return `Convite${alvo.numero ? ` nº ${alvo.numero}` : ""} descartado: a pessoa já fazia parte da empresa`;
    case "aviso.resolver": {
      const lead = inteiro(depois?.leadId);
      return `Marcou como resolvido ${nomeDoAlvo(alvo)}${lead !== null ? ` (lead nº ${lead})` : ""}`;
    }
    case "usuario.criado":
      return `Criou ${nomeDoAlvo(alvo)}`;
    default:
      break;
  }

  if (codigo === "empresa.alterada") {
    const frase = alterouEmpresa(antes, depois);
    if (frase) return frase;
  }
  if (verbo === "criar" || verbo === "criado" || verbo === "criada") {
    return `${verbo === "criar" ? "Cadastrou" : "Criou"} ${nomeDoAlvo(alvo)}`;
  }
  if (verbo === "alterar" || verbo === "alterado" || verbo === "alterada") return alterouCampos(antes, depois, alvo);
  if (verbo === "excluir") return `Excluiu ${nomeDoAlvo(alvo)}`;
  return codigo;
}
