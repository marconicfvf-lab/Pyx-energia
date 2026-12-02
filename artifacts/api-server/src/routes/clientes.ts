import { Router, type IRouter, type Request, type Response } from "express";
import {
  ConverterLeadEmClienteBody,
  ConverterLeadEmClienteParams,
  ConverterLeadEmClienteResponse,
  CreateClienteBody,
  CreateClienteResponse,
  CreateUnidadeBody,
  CreateUnidadeParams,
  CreateUnidadeResponse,
  ExcluirClienteParams,
  ExcluirUnidadeParams,
  GetClienteParams,
  GetClienteResponse,
  ListClientesQueryParams,
  ListClientesResponse,
  UpdateClienteBody,
  UpdateClienteParams,
  UpdateClienteResponse,
  UpdateUnidadeBody,
  UpdateUnidadeParams,
  UpdateUnidadeResponse,
} from "@workspace/api-zod";
import { lerCorpo } from "../lib/corpo";
import { acessoDe, responderErro, type CodigoDeErro } from "../middlewares/contexto";
import {
  alterarCliente,
  alterarUnidade,
  converterLead,
  criarCliente,
  criarUnidade,
  detalharCliente,
  excluirCliente,
  excluirUnidade,
  LimiteDeClientes,
  listarClientes,
  type ErroDeCliente,
} from "../services/clientes";

/** Rotas de administrador e de vendedor; o banco limita o vendedor aos clientes dele. */
export const rotasDeClientesDaCarteira: IRouter = Router();
/** Rotas só do administrador. */
export const rotasDeClientesDoAdministrador: IRouter = Router();

const CAMPOS_DO_CLIENTE_NOVO = ["nome", "cpfCnpj", "email", "telefone", "responsavelMembroId", "entidadeFaturadoraId"] as const;
const CAMPOS_DO_CLIENTE = [...CAMPOS_DO_CLIENTE_NOVO, "situacao"] as const;
const CAMPOS_DA_CONVERSAO = ["nome", "cpfCnpj", "email", "entidadeFaturadoraId"] as const;
const CAMPOS_DA_UNIDADE_NOVA = [
  "numero",
  "distribuidoraId",
  "uf",
  "cidade",
  "endereco",
  "classe",
  "subgrupo",
  "titularNome",
  "titularDocumento",
] as const;
const CAMPOS_DA_UNIDADE = [...CAMPOS_DA_UNIDADE_NOVA, "situacao"] as const;

const STATUS_DO_ERRO: Record<ErroDeCliente, number> = {
  documento_invalido: 400,
  documento_em_uso: 409,
  responsavel_invalido: 400,
  entidade_invalida: 400,
  conversao_indisponivel: 409,
  lead_ja_convertido: 409,
  unidade_em_uso: 409,
  corpo_invalido: 400,
};

function idDoParametro(req: Request, validador: typeof GetClienteParams): number | null {
  const lido = validador.safeParse(req.params);
  return lido.success ? lido.data.id : null;
}

function corpoInvalido(res: Response): void {
  responderErro(res, 400, "corpo_invalido");
}

function naoEncontrado(res: Response): void {
  responderErro(res, 404, "nao_encontrado");
}

/** Responde o erro do resultado e devolve null; devolve o valor quando deu certo. */
function valorOuErro<T extends object>(res: Response, resultado: T | ErroDeCliente | null): T | null {
  if (resultado === null) {
    naoEncontrado(res);
    return null;
  }
  if (typeof resultado === "string") {
    responderErro(res, STATUS_DO_ERRO[resultado], resultado as CodigoDeErro);
    return null;
  }
  return resultado;
}

/** Roda a operação; o limite do plano vira 409 e qualquer outro erro segue para o tratamento geral. */
async function comLimite<T>(res: Response, operacao: () => Promise<T>): Promise<T | undefined> {
  try {
    return await operacao();
  } catch (erro) {
    if (!(erro instanceof LimiteDeClientes)) throw erro;
    responderErro(res, 409, "limite_de_clientes");
    return undefined;
  }
}

rotasDeClientesDaCarteira.get("/clientes", async (req, res): Promise<void> => {
  const consulta = ListClientesQueryParams.safeParse(req.query);
  if (!consulta.success) {
    corpoInvalido(res);
    return;
  }
  res.json(ListClientesResponse.parse(await listarClientes(acessoDe(req), consulta.data)));
});

rotasDeClientesDaCarteira.get("/clientes/:id", async (req, res): Promise<void> => {
  const id = idDoParametro(req, GetClienteParams);
  if (id === null) {
    corpoInvalido(res);
    return;
  }
  const cliente = await detalharCliente(acessoDe(req), id);
  if (!cliente) {
    naoEncontrado(res);
    return;
  }
  res.json(GetClienteResponse.parse(cliente));
});

rotasDeClientesDoAdministrador.post("/clientes", async (req, res): Promise<void> => {
  const corpo = lerCorpo(CreateClienteBody, req.body, CAMPOS_DO_CLIENTE_NOVO);
  if (!corpo) {
    corpoInvalido(res);
    return;
  }
  const resultado = await comLimite(res, () => criarCliente(acessoDe(req), corpo));
  if (resultado === undefined) return;
  const cliente = valorOuErro(res, resultado);
  if (cliente) res.status(201).json(CreateClienteResponse.parse(cliente));
});

rotasDeClientesDoAdministrador.patch("/clientes/:id", async (req, res): Promise<void> => {
  const id = idDoParametro(req, UpdateClienteParams);
  const corpo = lerCorpo(UpdateClienteBody, req.body, CAMPOS_DO_CLIENTE);
  if (id === null || !corpo) {
    corpoInvalido(res);
    return;
  }
  const resultado = await comLimite(res, () => alterarCliente(acessoDe(req), id, corpo));
  if (resultado === undefined) return;
  const cliente = valorOuErro(res, resultado);
  if (cliente) res.json(UpdateClienteResponse.parse(cliente));
});

rotasDeClientesDoAdministrador.delete("/clientes/:id", async (req, res): Promise<void> => {
  const id = idDoParametro(req, ExcluirClienteParams);
  if (id === null) {
    corpoInvalido(res);
    return;
  }
  if (!(await excluirCliente(acessoDe(req), id))) {
    naoEncontrado(res);
    return;
  }
  res.status(204).end();
});

rotasDeClientesDoAdministrador.post("/leads/:id/converter", async (req, res): Promise<void> => {
  const id = idDoParametro(req, ConverterLeadEmClienteParams);
  // Sem corpo ou com {} vale: tudo vem do lead.
  const vazio = req.body === undefined || (typeof req.body === "object" && req.body !== null && Object.keys(req.body).length === 0);
  const corpo = vazio ? {} : lerCorpo(ConverterLeadEmClienteBody, req.body, CAMPOS_DA_CONVERSAO);
  if (id === null || !corpo) {
    corpoInvalido(res);
    return;
  }
  const resultado = await comLimite(res, () => converterLead(acessoDe(req), id, corpo));
  if (resultado === undefined) return;
  const cliente = valorOuErro(res, resultado);
  if (cliente) res.status(201).json(ConverterLeadEmClienteResponse.parse(cliente));
});

rotasDeClientesDoAdministrador.post("/clientes/:id/unidades", async (req, res): Promise<void> => {
  const id = idDoParametro(req, CreateUnidadeParams);
  const corpo = lerCorpo(CreateUnidadeBody, req.body, CAMPOS_DA_UNIDADE_NOVA);
  if (id === null || !corpo) {
    corpoInvalido(res);
    return;
  }
  const unidade = valorOuErro(res, await criarUnidade(acessoDe(req), id, corpo));
  if (unidade) res.status(201).json(CreateUnidadeResponse.parse(unidade));
});

rotasDeClientesDoAdministrador.patch("/unidades/:id", async (req, res): Promise<void> => {
  const id = idDoParametro(req, UpdateUnidadeParams);
  const corpo = lerCorpo(UpdateUnidadeBody, req.body, CAMPOS_DA_UNIDADE);
  if (id === null || !corpo) {
    corpoInvalido(res);
    return;
  }
  const unidade = valorOuErro(res, await alterarUnidade(acessoDe(req), id, corpo));
  if (unidade) res.json(UpdateUnidadeResponse.parse(unidade));
});

rotasDeClientesDoAdministrador.delete("/unidades/:id", async (req, res): Promise<void> => {
  const id = idDoParametro(req, ExcluirUnidadeParams);
  if (id === null) {
    corpoInvalido(res);
    return;
  }
  if (!(await excluirUnidade(acessoDe(req), id))) {
    naoEncontrado(res);
    return;
  }
  res.status(204).end();
});
