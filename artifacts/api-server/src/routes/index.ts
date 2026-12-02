import { Router, type IRouter } from "express";
import type { Dependencias } from "../dependencias";
import { exigirAcesso, exigirPerfil } from "../middlewares/contexto";
import { rotasDeAcompanhamento } from "./acompanhamento";
import { rotasDeCadastrosDaCarteira, rotasDeCadastrosDoAdministrador } from "./cadastros";
import { rotasDeClientesDaCarteira, rotasDeClientesDoAdministrador } from "./clientes";
import { rotasDoCrmDaCarteira, rotasDoCrmDoAdministrador } from "./crm";
import { conversasDaCarteira, conversasDoAdministrador } from "./conversations";
import campaignsRouter from "./campaigns";
import { criarRotasDeIdentidade } from "./identidade";
import { criarRotasDaPlataforma } from "./plataforma";

export function criarRotasDeDados(deps: Dependencias): IRouter {
  const router: IRouter = Router();
  router.use(criarRotasDeIdentidade(deps));
  router.use("/plataforma", criarRotasDaPlataforma(deps));

  // Ordem importa: o que não casar com uma rota da carteira cai em exigirPerfil("administrador"),
  // então toda rota nova nasce só do administrador.
  const rotasDaCarteira: IRouter = Router();
  rotasDaCarteira.use(exigirPerfil("administrador", "vendedor"));
  rotasDaCarteira.use(rotasDoCrmDaCarteira);
  rotasDaCarteira.use(conversasDaCarteira);
  rotasDaCarteira.use(rotasDeCadastrosDaCarteira);
  rotasDaCarteira.use(rotasDeClientesDaCarteira);

  const rotasDoAdministrador: IRouter = Router();
  rotasDoAdministrador.use(rotasDoCrmDoAdministrador);
  rotasDoAdministrador.use(conversasDoAdministrador);
  rotasDoAdministrador.use(rotasDeCadastrosDoAdministrador);
  rotasDoAdministrador.use(rotasDeClientesDoAdministrador);
  rotasDoAdministrador.use(rotasDeAcompanhamento);
  rotasDoAdministrador.use(campaignsRouter);

  const dados: IRouter = Router();
  dados.use(exigirAcesso(deps));
  dados.use(rotasDaCarteira);
  dados.use(exigirPerfil("administrador"));
  dados.use(rotasDoAdministrador);
  router.use(dados);
  return router;
}
