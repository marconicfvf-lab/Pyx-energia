import { Router, type IRouter, type RequestHandler } from "express";
import {
  CreateAgentBody,
  CreateAgentCommissionBody,
  CreateAgentCommissionResponse,
  CreateAgentResponse,
  GetAgentParams,
  GetAgentResponse,
  LinkAgentClientBody,
  LinkAgentClientResponse,
  ListAgentsResponse,
  UpdateAgentBody,
  UpdateAgentCommissionBody,
  UpdateAgentCommissionResponse,
  UpdateAgentResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import {
  AgentError,
  createAgent,
  deleteCommission,
  getAgent,
  linkClientByPhone,
  listAgents,
  recordCommission,
  setCommissionPaid,
  unlinkClient,
  updateAgent,
} from "../services/agents";

const router: IRouter = Router();

router.use(["/agents", "/agent-clients", "/agent-commissions"], requireAuth);

/** Traduz erro de regra em resposta; o resto segue para o tratador padrão. */
const handle =
  (run: (id: number, body: unknown) => Promise<{ status: number; body?: unknown }>, hasId = true): RequestHandler =>
  async (req, res) => {
    try {
      const params = hasId ? GetAgentParams.safeParse(req.params) : null;
      if (params && !params.success) throw new AgentError(404, "Registro não encontrado.");
      const result = await run(params?.data.id ?? 0, req.body);
      if (result.body === undefined) res.status(result.status).end();
      else res.status(result.status).json(result.body);
    } catch (err) {
      if (!(err instanceof AgentError)) throw err;
      res.status(err.status).json({ error: err.message });
    }
  };

function parse<T>(
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  body: unknown,
): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AgentError(400, "Confira os dados preenchidos.");
  return parsed.data;
}

router.get("/agents", handle(async () => ({ status: 200, body: ListAgentsResponse.parse(await listAgents()) }), false));
router.post(
  "/agents",
  handle(async (_id, body) => {
    const agent = await createAgent(parse(CreateAgentBody, body));
    return { status: 201, body: CreateAgentResponse.parse(agent) };
  }, false),
);
router.get("/agents/:id", handle(async (id) => ({ status: 200, body: GetAgentResponse.parse(await getAgent(id)) })));
router.patch(
  "/agents/:id",
  handle(async (id, body) => {
    const agent = await updateAgent(id, parse(UpdateAgentBody, body));
    return { status: 200, body: UpdateAgentResponse.parse(agent) };
  }),
);
router.post(
  "/agents/:id/clients",
  handle(async (id, body) => {
    const client = await linkClientByPhone(id, parse(LinkAgentClientBody, body).phone);
    return { status: 201, body: LinkAgentClientResponse.parse(client) };
  }),
);
router.delete(
  "/agent-clients/:id",
  handle(async (id) => {
    await unlinkClient(id);
    return { status: 204 };
  }),
);
router.post(
  "/agent-clients/:id/commissions",
  handle(async (id, body) => {
    const commission = await recordCommission(id, parse(CreateAgentCommissionBody, body));
    return { status: 201, body: CreateAgentCommissionResponse.parse(commission) };
  }),
);
router.patch(
  "/agent-commissions/:id",
  handle(async (id, body) => {
    const commission = await setCommissionPaid(id, parse(UpdateAgentCommissionBody, body).paid);
    return { status: 200, body: UpdateAgentCommissionResponse.parse(commission) };
  }),
);
router.delete(
  "/agent-commissions/:id",
  handle(async (id) => {
    await deleteCommission(id);
    return { status: 204 };
  }),
);

export default router;
