import { Router, type IRouter } from "express";
import type { Dependencias } from "../dependencias";
import { exigirAcesso, exigirPerfil } from "../middlewares/contexto";
import crmRouter from "./crm";
import conversationsRouter from "./conversations";
import campaignsRouter from "./campaigns";

export function criarRotasDeDados(deps: Dependencias): IRouter {
  const router: IRouter = Router();
  router.use(exigirAcesso(deps), exigirPerfil("administrador"));
  router.use(crmRouter);
  router.use(conversationsRouter);
  router.use(campaignsRouter);
  return router;
}
