import { Router, type IRouter } from "express";
import healthRouter from "./health";
import chatRouter from "./chat";
import whatsappRouter from "./whatsapp";
import cronRouter from "./cron";
import { leadsDoSiteRouter } from "./crm";
import manifestoRouter from "./manifesto";

const publicRouter: IRouter = Router();

publicRouter.use(healthRouter);
publicRouter.use(leadsDoSiteRouter);
publicRouter.use(manifestoRouter);
publicRouter.use(chatRouter);
publicRouter.use(whatsappRouter);
publicRouter.use(cronRouter);

export default publicRouter;
