import { Router, type IRouter } from "express";
import {
  ListAuditoriaQueryParams,
  ListAuditoriaResponse,
  ListAvisosQueryParams,
  ListAvisosResponse,
  ResolverAvisoParams,
  ResolverAvisoResponse,
} from "@workspace/api-zod";
import { acessoDe, responderErro } from "../middlewares/contexto";
import { listarAuditoria, listarAvisos, resolverAviso } from "../services/acompanhamento";

/** Avisos e auditoria: só o administrador (montado depois de exigirPerfil("administrador")). */
export const rotasDeAcompanhamento: IRouter = Router();

rotasDeAcompanhamento.get("/avisos", async (req, res): Promise<void> => {
  const query = ListAvisosQueryParams.safeParse(req.query);
  if (!query.success) {
    responderErro(res, 400, "corpo_invalido");
    return;
  }
  const avisos = await listarAvisos(acessoDe(req), { abertos: query.data.abertos === "true" });
  res.json(ListAvisosResponse.parse(avisos));
});

rotasDeAcompanhamento.post("/avisos/:id/resolver", async (req, res): Promise<void> => {
  const params = ResolverAvisoParams.safeParse(req.params);
  if (!params.success) {
    responderErro(res, 400, "corpo_invalido");
    return;
  }
  const aviso = await resolverAviso(acessoDe(req), params.data.id);
  if (!aviso) {
    responderErro(res, 404, "nao_encontrado");
    return;
  }
  res.json(ResolverAvisoResponse.parse(aviso));
});

rotasDeAcompanhamento.get("/auditoria", async (req, res): Promise<void> => {
  const query = ListAuditoriaQueryParams.safeParse(req.query);
  if (!query.success) {
    responderErro(res, 400, "corpo_invalido");
    return;
  }
  const entradas = await listarAuditoria(acessoDe(req), query.data);
  res.json(ListAuditoriaResponse.parse(entradas));
});
