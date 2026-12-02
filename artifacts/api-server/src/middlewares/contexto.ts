import type { NextFunction, Request, RequestHandler, Response } from "express";
import { acessoSistema, acessoUsuario, esquemaAplicado, type Acesso, type Perfil } from "@workspace/db";
import { WhatsappWebhookResponse } from "@workspace/api-zod";
import { resumoDoErro } from "../lib/logger";
import type { Dependencias } from "../dependencias";
import { EmpresaIndefinida, empresaDoCanal, type Canal } from "../services/empresaDoCanal";
import { montarContexto, resolverUsuario, type UsuarioResolvido } from "../services/identidade";

declare global {
  namespace Express {
    interface Request {
      acesso?: Acesso;
      usuario?: UsuarioResolvido;
      clerkUserId?: string;
    }
  }
}

export type CodigoDeErro =
  | "nao_autenticado"
  | "empresa_invalida"
  | "sem_acesso"
  | "empresa_suspensa"
  | "assinatura_vencida"
  | "perfil_sem_permissao"
  | "banco_desatualizado"
  | "banco_indisponivel"
  | "empresa_indefinida"
  | "corpo_invalido"
  | "corpo_grande_demais"
  | "nao_encontrado"
  | "ja_e_membro"
  | "limite_do_plano"
  | "ultimo_administrador"
  | "slug_em_uso"
  | "nome_em_uso"
  | "empresa_padrao_indefinida"
  | "canal_nao_configurado"
  | "motivo_obrigatorio"
  | "motivo_invalido"
  | "cliente_obrigatorio"
  | "lead_ja_existe"
  | "contato_em_atendimento"
  | "origem_invalida"
  | "telefone_invalido"
  | "responsavel_invalido"
  | "valores_invalidos"
  | "documento_invalido"
  | "documento_em_uso"
  | "entidade_propria_existente"
  | "distribuidora_em_uso"
  | "limite_de_clientes"
  | "conversao_indisponivel"
  | "lead_ja_convertido"
  | "entidade_invalida"
  | "unidade_em_uso";

const MENSAGENS: Record<CodigoDeErro, string> = {
  nao_autenticado: "Autenticação necessária",
  empresa_invalida: "Empresa inválida ou não informada",
  sem_acesso: "Você ainda não tem acesso. Peça um convite ao administrador da sua empresa.",
  empresa_suspensa: "O acesso desta empresa está suspenso",
  assinatura_vencida: "A assinatura da empresa venceu; o acesso está só para leitura",
  perfil_sem_permissao: "Seu perfil não tem permissão para esta ação",
  banco_desatualizado: "Serviço indisponível: o banco de dados não está na versão esperada",
  banco_indisponivel: "Serviço indisponível: não foi possível acessar o banco de dados",
  empresa_indefinida: "Serviço indisponível: a empresa deste canal não está definida",
  corpo_invalido: "Os dados enviados são inválidos",
  corpo_grande_demais: "Os dados enviados são grandes demais",
  nao_encontrado: "Não encontrado",
  ja_e_membro: "Esta pessoa já é membro da empresa; reative o vínculo em vez de convidar",
  limite_do_plano: "O plano da empresa atingiu o limite de usuários",
  ultimo_administrador: "A empresa precisa de ao menos um administrador ativo",
  slug_em_uso: "Este identificador já está em uso por outra empresa",
  nome_em_uso: "Já existe um plano com este nome",
  empresa_padrao_indefinida:
    "Antes de criar outra empresa, configure EMPRESA_PADRAO_SLUG com o identificador (slug) da empresa dona do site e do WhatsApp",
  canal_nao_configurado:
    "Esta empresa ainda não tem um número de WhatsApp configurado; envios e disparos estão indisponíveis",
  motivo_obrigatorio: "Informe o motivo da perda",
  motivo_invalido: "Motivo de perda fora da lista da empresa",
  cliente_obrigatorio: "Converta o lead em cliente antes de marcar como cliente ativo",
  lead_ja_existe: "Já existe um lead com este telefone",
  contato_em_atendimento: "Este contato já está em atendimento na empresa",
  origem_invalida: "Informe uma origem da lista da empresa",
  telefone_invalido: "Telefone inválido",
  responsavel_invalido: "O responsável precisa ser um administrador ou vendedor ativo da empresa",
  valores_invalidos:
    "Margem e piso inválidos: o piso não pode ser negativo nem maior que a margem, a margem não pode passar de 100% e a margem da usina não pode passar da margem do gerador",
  documento_invalido: "CPF ou CNPJ inválido",
  documento_em_uso: "Já existe um cadastro com este documento nesta empresa",
  entidade_propria_existente: "A empresa já tem uma entidade faturadora própria",
  distribuidora_em_uso: "Já existe uma distribuidora com este nome neste estado",
  limite_de_clientes: "O plano da empresa atingiu o limite de clientes",
  conversao_indisponivel: "O lead só pode virar cliente a partir de Proposta enviada",
  lead_ja_convertido: "Este lead já foi convertido em cliente",
  entidade_invalida: "A entidade faturadora não existe nesta empresa",
  unidade_em_uso: "Já existe uma unidade consumidora com este número nesta distribuidora",
};

/** `extras` entra no corpo ao lado de `erro` e `error`; use só com dados que o chamador pode ver. */
export function responderErro(
  res: Response,
  status: number,
  erro: CodigoDeErro,
  extras?: Record<string, unknown>,
): void {
  if (erro === "nao_autenticado") {
    res.status(status).json({ error: MENSAGENS[erro] });
    return;
  }
  res.status(status).json({ ...extras, erro, error: MENSAGENS[erro] });
}

/** O acesso definido por `exigirAcesso`; uma rota sem ele é erro de montagem. */
export function acessoDe(req: Request): Acesso {
  if (!req.acesso) throw new Error("Rota sem exigirAcesso: acesso indefinido");
  return req.acesso;
}

/** Acesso de sistema da empresa do canal; sem empresa definida responde 503 e devolve null. */
export async function acessoDoCanal(canal: Canal, req: Request, res: Response): Promise<Acesso | null> {
  try {
    return acessoSistema(await empresaDoCanal(canal));
  } catch (erro) {
    if (!(erro instanceof EmpresaIndefinida)) throw erro;
    req.log.error({ err: erro, canal }, "Empresa do canal indefinida");
    responderErro(res, 503, "empresa_indefinida");
    return null;
  }
}

const SO_LEITURA = new Set(["GET", "HEAD", "OPTIONS"]);

export function exigirAcesso(deps: Dependencias): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const clerkUserId = deps.autenticar(req);
    if (!clerkUserId) {
      responderErro(res, 401, "nao_autenticado");
      return;
    }
    const usuario = await resolverUsuario(clerkUserId, deps);
    const resultado = montarContexto(usuario, req.get("x-empresa-id"));
    if (!resultado.ok) {
      responderErro(res, resultado.erro === "empresa_invalida" ? 400 : 403, resultado.erro);
      return;
    }
    if (resultado.contexto.somenteLeitura && !SO_LEITURA.has(req.method)) {
      responderErro(res, 403, "assinatura_vencida");
      return;
    }
    req.clerkUserId = clerkUserId;
    req.usuario = usuario;
    req.acesso = acessoUsuario(resultado.contexto);
    next();
  };
}

export function exigirPerfil(...perfis: Perfil[]): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const perfil = req.acesso?.perfil;
    if (!perfil || !(perfis as string[]).includes(perfil)) {
      responderErro(res, 403, "perfil_sem_permissao");
      return;
    }
    next();
  };
}

export function exigirSuperAdmin(deps: Dependencias): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const clerkUserId = deps.autenticar(req);
    if (!clerkUserId) {
      responderErro(res, 401, "nao_autenticado");
      return;
    }
    const usuario = await resolverUsuario(clerkUserId, deps);
    if (!usuario.superAdmin) {
      responderErro(res, 403, "sem_acesso");
      return;
    }
    req.clerkUserId = clerkUserId;
    req.usuario = usuario;
    next();
  };
}

const CAMINHO_DO_WEBHOOK = "/webhooks/whatsapp";

/**
 * Responde 503 enquanto o banco não estiver na versão esperada ou não responder. O webhook do
 * WhatsApp é a exceção: com 5xx o provedor reenvia por dias, então o POST recebe 200 e não é
 * processado; o GET de verificação não toca no banco e segue adiante.
 */
export function guardaDeEsquema(): RequestHandler {
  let confirmado = false;
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (confirmado || req.path === "/healthz") {
      next();
      return;
    }
    const webhook = req.path === CAMINHO_DO_WEBHOOK;
    if (webhook && req.method !== "POST") {
      next();
      return;
    }
    let falha: "banco_desatualizado" | "banco_indisponivel" | null = null;
    try {
      if (!(await esquemaAplicado())) falha = "banco_desatualizado";
    } catch (erro) {
      req.log.error({ rota: req.path, ...resumoDoErro(erro) }, "Banco indisponível");
      falha = "banco_indisponivel";
    }
    if (falha === null) {
      confirmado = true;
      next();
      return;
    }
    if (webhook) {
      req.log.error({ falha }, "Webhook do WhatsApp recebido e não processado");
      res.json(WhatsappWebhookResponse.parse({ received: true }));
      return;
    }
    responderErro(res, 503, falha);
  };
}
