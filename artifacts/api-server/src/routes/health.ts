import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { diagnoseSchema } from "../services/schemaDiagnosis";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

// Diagnóstico temporário (dez/2026): diz se o banco tem tudo o que o código
// usa. Responde só nomes de tabela, coluna e tipo — nunca dados de cliente.
router.get("/healthz/banco", async (_req, res) => {
  const diagnosis = await diagnoseSchema();
  res.status(diagnosis.conexao ? 200 : 503).json(diagnosis);
});

export default router;
