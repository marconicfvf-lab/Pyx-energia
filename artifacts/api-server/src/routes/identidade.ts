import { Router, type IRouter, type Request, type Response } from "express";
import {
  acessoUsuario,
  ConfiguracoesEmpresa,
  MarcaEmpresa,
  type Perfil,
} from "@workspace/db";
import {
  CreateConviteBody,
  RevokeConviteParams,
  UpdateEmpresaBody,
  UpdateMembroBody,
  UpdateMembroParams,
} from "@workspace/api-zod";
import type { Dependencias } from "../dependencias";
import { lerCorpo, temChave } from "../lib/corpo";
import { acessoDe, exigirAcesso, exigirPerfil, responderErro } from "../middlewares/contexto";
import { alterarAjustes, lerEmpresaAtiva } from "../services/empresa";
import { alterarMembro, listarConvitesPendentes, listarMembros, MembroNaoEncontrado, UltimoAdministrador } from "../services/equipe";
import {
  ConviteNaoEncontrado,
  criarConvite,
  FORMATO_EMAIL,
  JaEMembro,
  LimiteDoPlano,
  montarContexto,
  resolverUsuario,
  revogarConvite,
} from "../services/identidade";

const ESTADOS = new Set([
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO",
]);

const MarcaEstrita = MarcaEmpresa.strict();
const ConfiguracoesEstritas = ConfiguracoesEmpresa.strict();

function idDoParametro(req: Request, validador: typeof UpdateMembroParams): number | null {
  const lido = validador.safeParse(req.params);
  return lido.success ? lido.data.id : null;
}

function corpoInvalido(res: Response): void {
  responderErro(res, 400, "corpo_invalido");
}

export function criarRotasDeIdentidade(deps: Dependencias): IRouter {
  const router: IRouter = Router();
  const soAdministrador = [exigirAcesso(deps), exigirPerfil("administrador")];

  router.get("/eu", async (req, res): Promise<void> => {
    const clerkUserId = deps.autenticar(req);
    if (!clerkUserId) {
      responderErro(res, 401, "nao_autenticado");
      return;
    }
    const usuario = await resolverUsuario(clerkUserId, deps);
    const contexto = montarContexto(usuario, req.get("x-empresa-id"));
    let empresaAtiva = null;
    if (contexto.ok) {
      const empresa = await lerEmpresaAtiva(acessoUsuario(contexto.contexto));
      if (empresa) {
        const { perfil, somenteLeitura } = contexto.contexto;
        // Administrador: completo. Vendedor: só o que a tela de leads usa. Os demais perfis não recebem.
        const { origensLead, diasLeadParado } = empresa.configuracoes;
        const configuracoes =
          perfil === "administrador"
            ? empresa.configuracoes
            : perfil === "vendedor"
              ? { origensLead, diasLeadParado }
              : undefined;
        empresaAtiva = {
          id: empresa.id,
          nome: empresa.nome,
          slug: empresa.slug,
          marca: empresa.marca,
          ...(configuracoes ? { configuracoes } : {}),
          perfil,
          somenteLeitura,
        };
      }
    }
    res.json({
      usuario: { id: usuario.id, email: usuario.email, nome: usuario.nome, superAdmin: usuario.superAdmin },
      vinculos: usuario.vinculos.map((v) => ({
        empresaId: v.empresaId,
        empresaNome: v.empresaNome,
        perfil: v.perfil,
        situacao: v.situacao,
        assinaturaVencida: v.assinaturaVencida,
      })),
      empresaAtiva,
    });
  });

  router.use("/membros", ...soAdministrador);
  router.use("/convites", ...soAdministrador);
  router.use("/empresa", ...soAdministrador);

  router.get("/membros", async (req, res): Promise<void> => {
    res.json(await listarMembros(acessoDe(req)));
  });

  router.patch("/membros/:id", async (req, res): Promise<void> => {
    const id = idDoParametro(req, UpdateMembroParams);
    if (id === null) {
      responderErro(res, 404, "nao_encontrado");
      return;
    }
    const mudanca = lerCorpo(UpdateMembroBody, req.body, ["perfil", "ativo"]);
    if (!mudanca) {
      corpoInvalido(res);
      return;
    }
    try {
      res.json(await alterarMembro(acessoDe(req), id, mudanca as { perfil?: Perfil; ativo?: boolean }));
    } catch (erro) {
      if (erro instanceof MembroNaoEncontrado) responderErro(res, 404, "nao_encontrado");
      else if (erro instanceof UltimoAdministrador) responderErro(res, 409, "ultimo_administrador");
      else if (erro instanceof LimiteDoPlano) responderErro(res, 409, "limite_do_plano");
      else throw erro;
    }
  });

  router.get("/convites", async (req, res): Promise<void> => {
    res.json(await listarConvitesPendentes(acessoDe(req)));
  });

  router.post("/convites", async (req, res): Promise<void> => {
    const dados = lerCorpo(CreateConviteBody, req.body, ["email", "perfil"]);
    if (!dados || !FORMATO_EMAIL.test(dados.email.trim().toLowerCase())) {
      corpoInvalido(res);
      return;
    }
    try {
      const convite = await criarConvite(acessoDe(req), dados, deps);
      res.status(201).json({
        id: convite.id,
        email: dados.email.trim().toLowerCase(),
        perfil: dados.perfil,
        expiraEm: convite.expiraEm,
        link: convite.link,
      });
    } catch (erro) {
      if (erro instanceof JaEMembro) responderErro(res, 409, "ja_e_membro");
      else if (erro instanceof LimiteDoPlano) responderErro(res, 409, "limite_do_plano");
      else throw erro;
    }
  });

  router.delete("/convites/:id", async (req, res): Promise<void> => {
    const id = idDoParametro(req, RevokeConviteParams);
    if (id === null) {
      responderErro(res, 404, "nao_encontrado");
      return;
    }
    try {
      await revogarConvite(acessoDe(req), id);
      res.status(204).end();
    } catch (erro) {
      if (erro instanceof ConviteNaoEncontrado) responderErro(res, 404, "nao_encontrado");
      else throw erro;
    }
  });

  router.patch("/empresa", async (req, res): Promise<void> => {
    const corpo = lerCorpo(UpdateEmpresaBody, req.body, ["marca", "configuracoes"]);
    if (!corpo) {
      corpoInvalido(res);
      return;
    }
    const bruto = req.body as Record<string, unknown>;
    const mudanca: Parameters<typeof alterarAjustes>[1] = {};
    if (temChave(bruto, "marca")) {
      const marca = MarcaEstrita.safeParse(bruto["marca"]);
      if (!marca.success) {
        corpoInvalido(res);
        return;
      }
      mudanca.marca = marca.data;
    }
    if (temChave(bruto, "configuracoes")) {
      const configuracoes = ConfiguracoesEstritas.safeParse(bruto["configuracoes"]);
      if (!configuracoes.success || !configuracoes.data.estadosAtendidos.every((uf) => ESTADOS.has(uf))) {
        corpoInvalido(res);
        return;
      }
      mudanca.configuracoes = configuracoes.data;
    }
    res.json(await alterarAjustes(acessoDe(req), mudanca));
  });

  router.use(["/membros", "/convites", "/empresa"], (_req, res) => {
    responderErro(res, 404, "nao_encontrado");
  });

  return router;
}
