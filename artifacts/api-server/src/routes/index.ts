import { Router, type IRouter } from "express";
import type { Dependencias } from "../dependencias";
import { exigirAcesso, exigirPerfil } from "../middlewares/contexto";
import crmRouter from "./crm";
import conversationsRouter from "./conversations";
import campaignsRouter from "./campaigns";
import { criarRotasDeIdentidade } from "./identidade";
import { criarRotasDaPlataforma } from "./plataforma";

export function criarRotasDeDados(deps: Dependencias): IRouter {
  const router: IRouter = Router();
  router.use(criarRotasDeIdentidade(deps));
  router.use("/plataforma", criarRotasDaPlataforma(deps));

  const dados: IRouter = Router();
  dados.use(exigirAcesso(deps), exigirPerfil("administrador"));
  dados.use(crmRouter);
  dados.use(conversationsRouter);
  dados.use(campaignsRouter);
  router.use(dados);
  return router;
}
