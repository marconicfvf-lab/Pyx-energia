// Empresas da plataforma: formulário de nova empresa, destino das recusas do servidor e os textos
// das confirmações (cada um confere com o que o servidor faz de verdade). Arquivo puro (sem
// React): testado com `node --test`.
import { data } from "../../lib/formato.ts";

export const CAMPOS_VAZIOS_DA_EMPRESA = { nome: "", slug: "", planoId: "", administradorEmail: "" };
export type CamposDaEmpresa = typeof CAMPOS_VAZIOS_DA_EMPRESA;
export type ErrosDaEmpresa = Partial<Record<keyof CamposDaEmpresa, string>>;
export interface DadosDaEmpresa {
  nome: string;
  slug: string;
  planoId: number;
  administradorEmail: string;
}

const MAXIMO_SLUG = 63;
/** O mesmo padrão do contrato da API. */
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** O mesmo formato que o servidor confere. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "Energia São João & Cia." vira "energia-sao-joao-cia". */
export function sugerirSlug(nome: string): string {
  const base = nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base.slice(0, MAXIMO_SLUG).replace(/-+$/g, "");
}

export function validarEmpresaNova(campos: CamposDaEmpresa): { erros: ErrosDaEmpresa; dados?: DadosDaEmpresa } {
  const erros: ErrosDaEmpresa = {};
  const nome = campos.nome.trim();
  const slug = campos.slug.trim().toLowerCase();
  const email = campos.administradorEmail.trim().toLowerCase();
  if (nome.length < 2 || nome.length > 120) erros.nome = "O nome precisa ter de 2 a 120 caracteres.";
  if (slug === "") erros.slug = "Informe o identificador, como solar-norte.";
  else if (slug.length > MAXIMO_SLUG || !SLUG.test(slug)) {
    erros.slug = "Use só letras minúsculas sem acento, números e hífen entre as palavras (até 63 caracteres), como solar-norte.";
  }
  if (!/^[1-9]\d*$/.test(campos.planoId.trim())) erros.planoId = "Escolha o plano da empresa.";
  if (!EMAIL.test(email)) erros.administradorEmail = "Informe um e-mail válido, como nome@empresa.com.br.";
  else if (email.length > 254) erros.administradorEmail = "O e-mail pode ter até 254 caracteres.";
  if (Object.keys(erros).length > 0) return { erros };
  return { erros, dados: { nome, slug, planoId: Number(campos.planoId.trim()), administradorEmail: email } };
}

export type AlvoDaEmpresa = "slug" | "geral";

/** Onde a recusa aparece: o identificador repetido junto do campo; o resto no aviso do topo. */
export function alvoDaRecusaDaEmpresa(codigo: string | null): AlvoDaEmpresa {
  return codigo === "slug_em_uso" ? "slug" : "geral";
}

export function mensagemDaRecusaDaEmpresa(codigo: string | null, mensagemDaApi: string): string {
  if (codigo === "slug_em_uso") return "Já existe uma empresa com este identificador. Escolha outro.";
  if (codigo === "empresa_padrao_indefinida") {
    return (
      "Nenhuma empresa foi criada. Para ter mais de uma empresa, o servidor precisa saber qual delas é a dona do site e do WhatsApp: " +
      "a variável EMPRESA_PADRAO_SLUG, configurada por quem cuida do servidor, tem de apontar para o identificador de uma empresa que já existe. " +
      "Configure a variável e tente de novo."
    );
  }
  if (codigo === "corpo_invalido") return "O servidor recusou os dados. Confira o nome, o identificador, o plano e o e-mail e tente de novo.";
  return mensagemDaApi;
}

const PADRAO =
  "Os disparos automáticos das campanhas desta empresa param. Se ela for a dona do site e do WhatsApp (a empresa padrão do servidor), as respostas automáticas do WhatsApp também param; as mensagens recebidas continuam registradas.";

/**
 * Confere com o servidor: o acesso é lido a cada pedido, então todos os perfis da empresa saem na hora
 * (o painel mostra "O acesso desta empresa está suspenso"); nada é apagado; o servidor não impede
 * suspender a empresa em que o próprio super administrador está, e o app dá a ele o atalho para a Plataforma.
 */
export function textoDeSuspender({ nome, ehAEmpresaDaSessao }: { nome: string; ehAEmpresaDaSessao: boolean }): string {
  const efeito = `Ninguém da empresa ${nome} consegue mais usar o painel: assim que abrirem ou atualizarem uma tela, todos veem "O acesso desta empresa está suspenso". Os dados continuam guardados e nada é apagado. ${PADRAO} A empresa só volta a entrar quando você a reativar aqui na Plataforma.`;
  if (!ehAEmpresaDaSessao) return efeito;
  return `Você está nesta empresa agora: ela e todos os seus usuários, você incluído, ficam sem acesso às telas da empresa até ser reativada. A Plataforma continua aberta para você: a tela de suspensão traz o botão "Abrir a plataforma", e é por ali que você reativa a empresa. ${efeito}`;
}

export function textoDeReativar({ nome }: { nome: string }): string {
  return `${nome} volta a entrar no painel, com os mesmos perfis de antes. Se a assinatura estiver vencida, a empresa abre só para leitura até o vencimento ser ajustado. Os disparos automáticos de campanhas e as respostas do WhatsApp voltam (se for a empresa do canal), desde que a assinatura esteja em dia.`;
}

export interface Limites {
  limiteUsuarios: number | null;
  limiteClientes: number | null;
  limiteMensagensMes: number | null;
}

export interface UsoDaEmpresa {
  usuarios: number;
  leads: number;
  clientes: number;
}

export interface Excesso {
  rotulo: "usuários" | "clientes";
  usado: number;
  limite: number;
}

/** O que passaria do limite do plano novo (só usuários e clientes têm limite conferido; leads não têm). */
export function excessosDoPlano(uso: UsoDaEmpresa, plano: Limites): Excesso[] {
  const lista: Excesso[] = [];
  if (plano.limiteUsuarios !== null && uso.usuarios > plano.limiteUsuarios) {
    lista.push({ rotulo: "usuários", usado: uso.usuarios, limite: plano.limiteUsuarios });
  }
  if (plano.limiteClientes !== null && uso.clientes > plano.limiteClientes) {
    lista.push({ rotulo: "clientes", usado: uso.clientes, limite: plano.limiteClientes });
  }
  return lista;
}

const SINGULAR: Record<Excesso["rotulo"], string> = { usuários: "usuário", clientes: "cliente" };

/**
 * Confere com o servidor: o limite só é conferido ao acrescentar (convidar ou reativar usuário,
 * cadastrar, converter ou reativar cliente). Nada que já existe é apagado nem desativado.
 */
export function textoDeTrocarPlano({
  nome,
  de,
  para,
  uso,
}: {
  nome: string;
  de: string;
  para: Limites & { nome: string };
  uso: UsoDaEmpresa;
}): string {
  const base = `${nome} passa do plano ${de} para o plano ${para.nome}. Os limites do novo plano valem a partir de agora para novos usuários (convites e reativações) e novos clientes.`;
  const excessos = excessosDoPlano(uso, para);
  if (excessos.length === 0) return `${base} Os números atuais cabem nos limites novos.`;
  const atuais = excessos
    .map((e) => `${e.usado} ${e.usado === 1 ? SINGULAR[e.rotulo] : e.rotulo}, mais do que o limite de ${e.limite}`)
    .join("; ");
  const recusas = excessos.map((e) => (e.rotulo === "clientes" ? "novos cadastros de clientes" : "novos convites e reativações de usuários")).join(" e ");
  return `${base} Hoje a empresa tem ${atuais}. Nada do que já existe é apagado e ninguém é desativado, mas ${recusas} serão recusados até o número voltar para dentro do limite.`;
}

/** Confere com o servidor: vencida = somente leitura (consultar sim, gravar não), com aviso fixo na tela. */
export function textoDeVencimento({
  nome,
  de,
  para,
  agora,
}: {
  nome: string;
  de: string | null;
  para: string | null;
  agora: Date;
}): string {
  const estavaVencida = de !== null && new Date(de).getTime() < agora.getTime();
  if (para === null) {
    return estavaVencida
      ? `${nome} fica sem vencimento e volta a gravar agora: deixa de existir uma data para virar somente leitura.`
      : `${nome} fica sem vencimento: deixa de existir uma data para virar somente leitura.`;
  }
  if (new Date(para).getTime() < agora.getTime()) {
    return `Esta data já passou: ${nome} passa a ser somente leitura agora. Todos continuam vendo os dados, mas ninguém consegue gravar nem enviar mensagens pelo painel (cadastrar, editar, enviar) até o vencimento ser ajustado. Nada é enviado, nem pelas pessoas nem automaticamente (as campanhas e o robô do WhatsApp param, e os contatos das campanhas ficam na fila), até a renovação da assinatura.`;
  }
  return `${nome} continua gravando normalmente até o fim de ${data(para)} (horário de Recife) e, depois dessa data, passa a ser somente leitura: todos veem os dados, ninguém grava nem envia mensagens pelo painel, e um aviso fixo explica. Nada é enviado, nem pelas pessoas nem automaticamente (as campanhas e o robô do WhatsApp param, e os contatos das campanhas ficam na fila), até a renovação da assinatura.`;
}
