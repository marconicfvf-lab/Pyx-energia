import { Router, type IRouter, type Request, type Response } from "express";
import {
  CreatePlataformaDistribuidoraBody,
  CreatePlataformaEmpresaBody,
  CreatePlataformaPlanoBody,
  UpdatePlataformaDistribuidoraBody,
  UpdatePlataformaDistribuidoraParams,
  UpdatePlataformaEmpresaBody,
  UpdatePlataformaEmpresaParams,
  UpdatePlataformaPlanoBody,
  UpdatePlataformaPlanoParams,
} from "@workspace/api-zod";
import type { Dependencias } from "../dependencias";
import { lerCorpo, temChave } from "../lib/corpo";
import { exigirSuperAdmin, responderErro } from "../middlewares/contexto";
import {
  alterarDistribuidora,
  alterarEmpresa,
  alterarPlano,
  criarDistribuidora,
  criarEmpresa,
  criarPlano,
  DadosInvalidos,
  DistribuidoraEmUso,
  DistribuidoraInexistente,
  EmpresaNaoEncontrada,
  EmpresaPadraoIndefinida,
  listarEmpresas,
  listarPlanos,
  NomeDePlanoEmUso,
  PlanoInexistente,
  SlugEmUso,
  type SuperAdmin,
} from "../services/plataforma";

const DATA_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function quem(req: Request): SuperAdmin {
  if (!req.usuario) throw new Error("Rota sem exigirSuperAdmin: usuário indefinido");
  return { usuarioId: req.usuario.id };
}

function idDoParametro(req: Request, validador: typeof UpdatePlataformaEmpresaParams): number | null {
  const lido = validador.safeParse(req.params);
  return lido.success ? lido.data.id : null;
}

function corpoInvalido(res: Response): void {
  responderErro(res, 400, "corpo_invalido");
}

export function criarRotasDaPlataforma(deps: Dependencias): IRouter {
  const router: IRouter = Router();
  router.use(exigirSuperAdmin(deps));

  router.get("/empresas", async (_req, res): Promise<void> => {
    res.json(await listarEmpresas());
  });

  router.post("/empresas", async (req, res): Promise<void> => {
    const dados = lerCorpo(CreatePlataformaEmpresaBody, req.body, ["nome", "slug", "planoId", "administradorEmail"]);
    if (!dados) {
      corpoInvalido(res);
      return;
    }
    try {
      res.status(201).json(await criarEmpresa(quem(req), dados, deps));
    } catch (erro) {
      if (erro instanceof SlugEmUso) responderErro(res, 409, "slug_em_uso");
      else if (erro instanceof EmpresaPadraoIndefinida) responderErro(res, 409, "empresa_padrao_indefinida");
      else if (erro instanceof DadosInvalidos || erro instanceof PlanoInexistente) corpoInvalido(res);
      else throw erro;
    }
  });

  router.patch("/empresas/:id", async (req, res): Promise<void> => {
    const id = idDoParametro(req, UpdatePlataformaEmpresaParams);
    if (id === null) {
      responderErro(res, 404, "nao_encontrado");
      return;
    }
    const mudanca = lerCorpo(UpdatePlataformaEmpresaBody, req.body, ["situacao", "planoId", "assinaturaVenceEm"]);
    const bruto = req.body as Record<string, unknown>;
    const vencimento = mudanca && temChave(bruto, "assinaturaVenceEm") ? bruto["assinaturaVenceEm"] : undefined;
    if (!mudanca || (vencimento !== undefined && vencimento !== null && !(typeof vencimento === "string" && DATA_ISO.test(vencimento)))) {
      corpoInvalido(res);
      return;
    }
    try {
      res.json(
        await alterarEmpresa(quem(req), id, {
          ...(mudanca.situacao !== undefined ? { situacao: mudanca.situacao } : {}),
          ...(mudanca.planoId !== undefined ? { planoId: mudanca.planoId } : {}),
          ...(vencimento !== undefined ? { assinaturaVenceEm: mudanca.assinaturaVenceEm ?? null } : {}),
        }),
      );
    } catch (erro) {
      if (erro instanceof EmpresaNaoEncontrada) responderErro(res, 404, "nao_encontrado");
      else if (erro instanceof PlanoInexistente) corpoInvalido(res);
      else throw erro;
    }
  });

  router.get("/planos", async (_req, res): Promise<void> => {
    res.json(await listarPlanos());
  });

  router.post("/planos", async (req, res): Promise<void> => {
    const dados = lerCorpo(CreatePlataformaPlanoBody, req.body, ["nome", "limiteUsuarios", "limiteClientes", "limiteMensagensMes"]);
    if (!dados) {
      corpoInvalido(res);
      return;
    }
    try {
      res.status(201).json(await criarPlano(quem(req), dados));
    } catch (erro) {
      if (erro instanceof NomeDePlanoEmUso) responderErro(res, 409, "nome_em_uso");
      else if (erro instanceof DadosInvalidos) corpoInvalido(res);
      else throw erro;
    }
  });

  router.patch("/planos/:id", async (req, res): Promise<void> => {
    const id = idDoParametro(req, UpdatePlataformaPlanoParams);
    if (id === null) {
      responderErro(res, 404, "nao_encontrado");
      return;
    }
    const mudanca = lerCorpo(UpdatePlataformaPlanoBody, req.body, ["nome", "limiteUsuarios", "limiteClientes", "limiteMensagensMes"]);
    if (!mudanca) {
      corpoInvalido(res);
      return;
    }
    try {
      res.json(await alterarPlano(quem(req), id, mudanca));
    } catch (erro) {
      if (erro instanceof PlanoInexistente) responderErro(res, 404, "nao_encontrado");
      else if (erro instanceof NomeDePlanoEmUso) responderErro(res, 409, "nome_em_uso");
      else if (erro instanceof DadosInvalidos) corpoInvalido(res);
      else throw erro;
    }
  });

  router.post("/distribuidoras", async (req, res): Promise<void> => {
    const dados = lerCorpo(CreatePlataformaDistribuidoraBody, req.body, ["nome", "uf"]);
    if (!dados) {
      corpoInvalido(res);
      return;
    }
    try {
      res.status(201).json(await criarDistribuidora(quem(req), dados));
    } catch (erro) {
      if (erro instanceof DistribuidoraEmUso) responderErro(res, 409, "distribuidora_em_uso");
      else if (erro instanceof DadosInvalidos) corpoInvalido(res);
      else throw erro;
    }
  });

  router.patch("/distribuidoras/:id", async (req, res): Promise<void> => {
    const id = idDoParametro(req, UpdatePlataformaDistribuidoraParams);
    if (id === null) {
      responderErro(res, 404, "nao_encontrado");
      return;
    }
    const mudanca = lerCorpo(UpdatePlataformaDistribuidoraBody, req.body, ["nome", "uf"]);
    if (!mudanca) {
      corpoInvalido(res);
      return;
    }
    try {
      res.json(await alterarDistribuidora(quem(req), id, mudanca));
    } catch (erro) {
      if (erro instanceof DistribuidoraInexistente) responderErro(res, 404, "nao_encontrado");
      else if (erro instanceof DistribuidoraEmUso) responderErro(res, 409, "distribuidora_em_uso");
      else if (erro instanceof DadosInvalidos) corpoInvalido(res);
      else throw erro;
    }
  });

  router.use((_req, res) => {
    responderErro(res, 404, "nao_encontrado");
  });

  return router;
}
