import { Router, type IRouter } from "express";
import { GetAgentStatementBody, GetAgentStatementResponse } from "@workspace/api-zod";
import { AgentError, getStatementByToken } from "../services/agents";

const router: IRouter = Router();

// O token vem no corpo, não na URL, para não ficar gravado nos logs de acesso.
router.post("/agent-statement", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const parsed = GetAgentStatementBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(404).json({ error: "Extrato não encontrado." });
    return;
  }
  try {
    res.json(GetAgentStatementResponse.parse(await getStatementByToken(parsed.data.token)));
  } catch (err) {
    if (!(err instanceof AgentError)) throw err;
    res.status(err.status).json({ error: err.message });
  }
});

export default router;
