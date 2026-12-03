import { Router, type IRouter, type Request, type Response } from "express";
import {
  CreateEntidadeFaturadoraBody,
  CreateEntidadeFaturadoraResponse,
  CreateGeradorBody,
  CreateGeradorResponse,
  CreateUsinaBody,
  CreateUsinaParams,
  CreateUsinaResponse,
  GetGeradorParams,
  GetGeradorResponse,
  ListDistribuidorasQueryParams,
  ListDistribuidorasResponse,
  ListEntidadesFaturadorasResponse,
  ListGeradoresResponse,
  UpdateEntidadeFaturadoraBody,
  UpdateEntidadeFaturadoraParams,
  UpdateEntidadeFaturadoraResponse,
  UpdateGeradorBody,
  UpdateGeradorParams,
  UpdateGeradorResponse,
  UpdateUsinaBody,
  UpdateUsinaParams,
  UpdateUsinaResponse,
} from "@workspace/api-zod";
import { lerCorpo } from "../lib/corpo";
import { acessoDe, responderErro } from "../middlewares/contexto";
import {
  alterarEntidadeFaturadora,
  alterarGerador,
  alterarUsina,
  criarEntidadeFaturadora,
  criarGerador,
  criarUsina,
  detalharGerador,
  listarDistribuidoras,
  listarEntidadesFaturadoras,
  listarGeradores,
  type Resultado,
} from "../services/cadastros";

/** Rotas de administrador e de vendedor: só o catálogo de distribuidoras, que é leitura. */
export const rotasDeCadastrosDaCarteira: IRouter = Router();
/** Rotas só do administrador. */
export const rotasDeCadastrosDoAdministrador: IRouter = Router();

const CAMPOS_DO_GERADOR = [
  "nome",
  "cnpj",
  "contatoNome",
  "contatoEmail",
  "contatoTelefone",
  "situacao",
  "margemPadrao",
  "pisoSpreadPadrao",
] as const;

const CAMPOS_DA_USINA = [
  "nome",
  "distribuidoraId",
  "uf",
  "capacidadeKwp",
  "geracaoPrevistaKwhMes",
  "energiaLivreKwhMes",
  "modalidade",
  "margemMaxima",
  "pisoSpread",
  "situacao",
] as const;

function idDoParametro(req: Request, validador: typeof GetGeradorParams): number | null {
  const lido = validador.safeParse(req.params);
  return lido.success ? lido.data.id : null;
}

function corpoInvalido(res: Response): void {
  responderErro(res, 400, "corpo_invalido");
}

/** Responde o erro do resultado; devolve o valor quando deu certo. */
function valorOuErro<T>(res: Response, resultado: Resultado<T>): T | null {
  if (resultado.ok) return resultado.valor;
  responderErro(res, resultado.erro === "nao_encontrado" ? 404 : resultado.erro === "documento_em_uso" || resultado.erro === "entidade_propria_existente" ? 409 : 400, resultado.erro);
  return null;
}

rotasDeCadastrosDaCarteira.get("/distribuidoras", async (req, res): Promise<void> => {
  const consulta = ListDistribuidorasQueryParams.safeParse(req.query);
  if (!consulta.success) {
    corpoInvalido(res);
    return;
  }
  res.json(ListDistribuidorasResponse.parse(await listarDistribuidoras(acessoDe(req), consulta.data.uf)));
});

rotasDeCadastrosDoAdministrador.get("/geradores", async (req, res): Promise<void> => {
  res.json(ListGeradoresResponse.parse(await listarGeradores(acessoDe(req))));
});

rotasDeCadastrosDoAdministrador.post("/geradores", async (req, res): Promise<void> => {
  const corpo = lerCorpo(CreateGeradorBody, req.body, CAMPOS_DO_GERADOR);
  if (!corpo) {
    corpoInvalido(res);
    return;
  }
  const gerador = valorOuErro(res, await criarGerador(acessoDe(req), corpo));
  if (gerador) res.status(201).json(CreateGeradorResponse.parse(gerador));
});

rotasDeCadastrosDoAdministrador.get("/geradores/:id", async (req, res): Promise<void> => {
  const id = idDoParametro(req, GetGeradorParams);
  if (id === null) {
    corpoInvalido(res);
    return;
  }
  const gerador = await detalharGerador(acessoDe(req), id);
  if (!gerador) {
    responderErro(res, 404, "nao_encontrado");
    return;
  }
  res.json(GetGeradorResponse.parse(gerador));
});

rotasDeCadastrosDoAdministrador.patch("/geradores/:id", async (req, res): Promise<void> => {
  const id = idDoParametro(req, UpdateGeradorParams);
  const corpo = lerCorpo(UpdateGeradorBody, req.body, CAMPOS_DO_GERADOR);
  if (id === null || !corpo) {
    corpoInvalido(res);
    return;
  }
  const gerador = valorOuErro(res, await alterarGerador(acessoDe(req), id, corpo));
  if (gerador) res.json(UpdateGeradorResponse.parse(gerador));
});

rotasDeCadastrosDoAdministrador.post("/geradores/:id/usinas", async (req, res): Promise<void> => {
  const id = idDoParametro(req, CreateUsinaParams);
  const corpo = lerCorpo(CreateUsinaBody, req.body, CAMPOS_DA_USINA);
  if (id === null || !corpo) {
    corpoInvalido(res);
    return;
  }
  const usina = valorOuErro(res, await criarUsina(acessoDe(req), id, corpo));
  if (usina) res.status(201).json(CreateUsinaResponse.parse(usina));
});

rotasDeCadastrosDoAdministrador.patch("/usinas/:id", async (req, res): Promise<void> => {
  const id = idDoParametro(req, UpdateUsinaParams);
  const corpo = lerCorpo(UpdateUsinaBody, req.body, CAMPOS_DA_USINA);
  if (id === null || !corpo) {
    corpoInvalido(res);
    return;
  }
  const usina = valorOuErro(res, await alterarUsina(acessoDe(req), id, corpo));
  if (usina) res.json(UpdateUsinaResponse.parse(usina));
});

rotasDeCadastrosDoAdministrador.get("/entidades-faturadoras", async (req, res): Promise<void> => {
  res.json(ListEntidadesFaturadorasResponse.parse(await listarEntidadesFaturadoras(acessoDe(req))));
});

rotasDeCadastrosDoAdministrador.post("/entidades-faturadoras", async (req, res): Promise<void> => {
  const corpo = lerCorpo(CreateEntidadeFaturadoraBody, req.body, ["nome", "tipo", "cnpj"]);
  if (!corpo) {
    corpoInvalido(res);
    return;
  }
  const entidade = valorOuErro(res, await criarEntidadeFaturadora(acessoDe(req), corpo));
  if (entidade) res.status(201).json(CreateEntidadeFaturadoraResponse.parse(entidade));
});

rotasDeCadastrosDoAdministrador.patch("/entidades-faturadoras/:id", async (req, res): Promise<void> => {
  const id = idDoParametro(req, UpdateEntidadeFaturadoraParams);
  const corpo = lerCorpo(UpdateEntidadeFaturadoraBody, req.body, ["nome", "cnpj"]);
  if (id === null || !corpo) {
    corpoInvalido(res);
    return;
  }
  const entidade = valorOuErro(res, await alterarEntidadeFaturadora(acessoDe(req), id, corpo));
  if (entidade) res.json(UpdateEntidadeFaturadoraResponse.parse(entidade));
});
