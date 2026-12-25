import { Router, type IRouter, type Request } from "express";
import { and, asc, count, desc, eq, gte, ilike, lte, or, sum } from "drizzle-orm";
import { db, activitiesTable, followUpTasksTable, leadDocumentsTable, leadsTable } from "@workspace/db";
import {
  CreateLeadActivityBody,
  CreateLeadActivityParams,
  CreateLeadActivityResponse,
  CreateLeadBody,
  CreateLeadResponse,
  CreateLeadTaskBody,
  CreateLeadTaskParams,
  CreateLeadTaskResponse,
  GetDashboardKpisResponse,
  GetLeadParams,
  GetLeadResponse,
  ListLeadActivitiesParams,
  ListLeadActivitiesResponse,
  ListLeadTasksParams,
  ListLeadTasksResponse,
  ListLeadsQueryParams,
  ListLeadsResponse,
  UpdateFollowUpTaskBody,
  UpdateFollowUpTaskParams,
  UpdateFollowUpTaskResponse,
  UpdateLeadBody,
  UpdateLeadParams,
  UpdateLeadResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import { linkLeadToAgent } from "../services/agents";
import { flagHighValueLead } from "../services/highValue";
import { normalizePhone } from "../services/phone";
import { publicLeadResponse } from "../services/publicLead";

const router: IRouter = Router();
const LGPD_CONSENT =
  "Autorizo a PYX Energia a tratar meus dados para contato comercial e simulação de economia, conforme a LGPD.";

function parseId(req: Request, schema: typeof GetLeadParams): number | null {
  const parsed = schema.safeParse(req.params);
  return parsed.success ? parsed.data.id : null;
}

async function leadExists(id: number): Promise<boolean> {
  const [lead] = await db
    .select({ id: leadsTable.id })
    .from(leadsTable)
    .where(eq(leadsTable.id, id))
    .limit(1);
  return Boolean(lead);
}

router.post("/leads", async (req, res): Promise<void> => {
  const parsed = CreateLeadBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  // The phone is the key that links the site lead to its WhatsApp
  // conversation, so it is stored in the same E.164 shape the webhook uses.
  const phone = normalizePhone(parsed.data.phone);
  if (!phone) {
    res.status(400).json({ error: "Telefone inválido" });
    return;
  }
  const fields = {
    name: parsed.data.name,
    ...(parsed.data.customerType !== undefined ? { customerType: parsed.data.customerType } : {}),
    ...(parsed.data.cpfCnpj !== undefined ? { cpfCnpj: parsed.data.cpfCnpj } : {}),
    ...(parsed.data.company !== undefined ? { company: parsed.data.company } : {}),
    ...(parsed.data.jobTitle !== undefined ? { jobTitle: parsed.data.jobTitle } : {}),
    ...(parsed.data.segment !== undefined ? { segment: parsed.data.segment } : {}),
    ...(parsed.data.unitCount !== undefined ? { unitCount: parsed.data.unitCount } : {}),
    state: parsed.data.state,
    city: parsed.data.city,
    ...(parsed.data.distributor !== undefined ? { distributor: parsed.data.distributor } : {}),
    averageBill: parsed.data.averageBill,
    estimatedMonthlySavings: parsed.data.estimatedMonthlySavings,
    estimatedAnnualSavings: parsed.data.estimatedAnnualSavings,
    consentAt: new Date(),
    consentText: parsed.data.consentText,
  };
  // A contact who already wrote on WhatsApp, or who simulates twice, keeps one
  // lead: the form data fills it in instead of failing on the unique phone.
  // Identity fields only fill blanks — a public form can never overwrite data
  // the lead (or the bot) already provided, since these flow into contracts.
  const [existing] = await db.select().from(leadsTable).where(eq(leadsTable.phone, phone)).limit(1);
  const stateConflict = Boolean(existing?.state && parsed.data.state && existing.state !== parsed.data.state);
  const fillIfBlank = <K extends keyof typeof fields>(key: K) =>
    key === "distributor" && stateConflict
      ? undefined
      : existing && (existing as Record<string, unknown>)[key] != null && (existing as Record<string, unknown>)[key] !== "" && (existing as Record<string, unknown>)[key] !== "Contato sem nome" && (key !== "distributor" || (existing as Record<string, unknown>)[key] !== "Outra")
      ? undefined
      : fields[key];
  let lead: typeof leadsTable.$inferSelect | undefined;
  let isNewLead = false;
  if (existing) {
    const updates: Record<string, unknown> = {
      consentAt: fields.consentAt,
      consentText: fields.consentText,
      estimatedMonthlySavings: fields.estimatedMonthlySavings,
      estimatedAnnualSavings: fields.estimatedAnnualSavings,
    };
    // When the stored type conflicts with what the person explicitly declares
    // in the form, the form wins — a bot guess never beats the client's own word,
    // and the document number is then coherent with the type.
    const typeMismatch =
      existing.customerType &&
      parsed.data.customerType &&
      existing.customerType.toLowerCase() !== parsed.data.customerType.toLowerCase();
    if (typeMismatch) {
      updates.customerType = parsed.data.customerType;
      // Without a document matching the new type, drop the old number — a CPF
      // must never be printed as CNPJ (or vice-versa) on legal documents.
      updates.cpfCnpj = fields.cpfCnpj ?? null;
    }
    for (const key of ["name","customerType","cpfCnpj","company","jobTitle","segment","unitCount","state","city","distributor","averageBill"] as const) {
      if (key === "customerType" && (existing.customerType || typeMismatch)) continue;
      if (key === "cpfCnpj" && typeMismatch) continue;
      const v = fillIfBlank(key as keyof typeof fields);
      if (v !== undefined) updates[key] = v;
    }
    [lead] = await db.update(leadsTable).set(updates).where(eq(leadsTable.id, existing.id)).returning();
  } else {
    [lead] = await db
      .insert(leadsTable)
      .values({ ...fields, phone, source: parsed.data.source })
      .onConflictDoNothing()
      .returning();
    isNewLead = Boolean(lead);
    if (!lead) {
      [lead] = await db.select().from(leadsTable).where(eq(leadsTable.phone, phone)).limit(1);
    }
  }
  if (!lead) throw new Error("Lead do site não foi gravado");
  await linkLeadToAgent({ lead, isNewLead, rawCode: parsed.data.agentCode, source: parsed.data.source });
  await flagHighValueLead(lead);
  res.status(201).json(CreateLeadResponse.parse(publicLeadResponse(lead.id, phone, parsed.data, new Date())));
});

router.use(requireAuth);

router.get("/leads", async (req, res): Promise<void> => {
  const query = ListLeadsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const filters = [];
  if (query.data.search) {
    const term = `%${query.data.search}%`;
    filters.push(or(ilike(leadsTable.name, term), ilike(leadsTable.phone, term)));
  }
  if (query.data.stage) filters.push(eq(leadsTable.stage, query.data.stage));
  if (query.data.state) filters.push(eq(leadsTable.state, query.data.state));
  if (query.data.customerType) {
    filters.push(eq(leadsTable.customerType, query.data.customerType));
  }
  if (query.data.minBill !== undefined) {
    filters.push(gte(leadsTable.averageBill, query.data.minBill));
  }
  const leads = await db
    .select()
    .from(leadsTable)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(leadsTable.createdAt));
  res.json(ListLeadsResponse.parse(leads));
});

router.get("/leads/:id", async (req, res): Promise<void> => {
  const id = parseId(req, GetLeadParams);
  if (!id) {
    res.status(400).json({ error: "ID de lead inválido" });
    return;
  }
  const [lead] = await db.select().from(leadsTable).where(eq(leadsTable.id, id));
  if (!lead) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  const [activities, tasks] = await Promise.all([
    db
      .select()
      .from(activitiesTable)
      .where(eq(activitiesTable.leadId, id))
      .orderBy(desc(activitiesTable.createdAt)),
    db
      .select()
      .from(followUpTasksTable)
      .where(eq(followUpTasksTable.leadId, id))
      .orderBy(asc(followUpTasksTable.dueAt)),
  ]);
  res.json(GetLeadResponse.parse({ ...lead, activities, tasks }));
});

router.patch("/leads/:id", async (req, res): Promise<void> => {
  const id = parseId(req, UpdateLeadParams);
  if (!id) {
    res.status(400).json({ error: "ID de lead inválido" });
    return;
  }
  const parsed = UpdateLeadBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [existing] = await db.select().from(leadsTable).where(eq(leadsTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  const [lead] = await db
    .update(leadsTable)
    .set(parsed.data)
    .where(eq(leadsTable.id, id))
    .returning();
  if (parsed.data.stage && parsed.data.stage !== existing.stage) {
    await db.insert(activitiesTable).values({
      leadId: id,
      type: "mudanca_etapa",
      content: `Etapa alterada de ${existing.stage} para ${parsed.data.stage}.`,
    });
  }
  res.json(UpdateLeadResponse.parse(lead));
});

router.get("/leads/:id/activities", async (req, res): Promise<void> => {
  const id = parseId(req, ListLeadActivitiesParams);
  if (!id) {
    res.status(400).json({ error: "ID de lead inválido" });
    return;
  }
  if (!(await leadExists(id))) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  const activities = await db
    .select()
    .from(activitiesTable)
    .where(eq(activitiesTable.leadId, id))
    .orderBy(desc(activitiesTable.createdAt));
  res.json(ListLeadActivitiesResponse.parse(activities));
});

router.post("/leads/:id/activities", async (req, res): Promise<void> => {
  const id = parseId(req, CreateLeadActivityParams);
  if (!id) {
    res.status(400).json({ error: "ID de lead inválido" });
    return;
  }
  if (!(await leadExists(id))) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  const parsed = CreateLeadActivityBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const request = req as Request & { userId?: string };
  const [activity] = await db
    .insert(activitiesTable)
    .values({ ...parsed.data, leadId: id, authorId: request.userId })
    .returning();
  res.status(201).json(CreateLeadActivityResponse.parse(activity));
});

router.get("/leads/:id/tasks", async (req, res): Promise<void> => {
  const id = parseId(req, ListLeadTasksParams);
  if (!id) {
    res.status(400).json({ error: "ID de lead inválido" });
    return;
  }
  if (!(await leadExists(id))) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  const tasks = await db
    .select()
    .from(followUpTasksTable)
    .where(eq(followUpTasksTable.leadId, id))
    .orderBy(asc(followUpTasksTable.dueAt));
  res.json(ListLeadTasksResponse.parse(tasks));
});

router.post("/leads/:id/tasks", async (req, res): Promise<void> => {
  const id = parseId(req, CreateLeadTaskParams);
  if (!id) {
    res.status(400).json({ error: "ID de lead inválido" });
    return;
  }
  if (!(await leadExists(id))) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  const parsed = CreateLeadTaskBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [task] = await db
    .insert(followUpTasksTable)
    .values({ ...parsed.data, leadId: id })
    .returning();
  await db.update(leadsTable).set({ nextFollowUpAt: parsed.data.dueAt }).where(eq(leadsTable.id, id));
  res.status(201).json(CreateLeadTaskResponse.parse(task));
});

router.patch("/tasks/:id", async (req, res): Promise<void> => {
  const params = UpdateFollowUpTaskParams.safeParse(req.params);
  const parsed = UpdateFollowUpTaskBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [task] = await db
    .update(followUpTasksTable)
    .set({
      ...parsed.data,
      completedAt: parsed.data.completed ? new Date() : parsed.data.completed === false ? null : undefined,
    })
    .where(eq(followUpTasksTable.id, params.data.id))
    .returning();
  if (!task) {
    res.status(404).json({ error: "Tarefa não encontrada" });
    return;
  }
  res.json(UpdateFollowUpTaskResponse.parse(task));
});

// Bills and documents the customer sends on WhatsApp: metadata in the list,
// bytes only on download, so the lead payload never carries megabytes.
router.get("/leads/:id/documents", async (req, res): Promise<void> => {
  const id = parseId(req, GetLeadParams);
  if (!id || !(await leadExists(id))) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  const documents = await db
    .select({
      id: leadDocumentsTable.id,
      kind: leadDocumentsTable.kind,
      mimeType: leadDocumentsTable.mimeType,
      fileName: leadDocumentsTable.fileName,
      caption: leadDocumentsTable.caption,
      createdAt: leadDocumentsTable.createdAt,
    })
    .from(leadDocumentsTable)
    .where(eq(leadDocumentsTable.leadId, id))
    .orderBy(desc(leadDocumentsTable.createdAt));
  res.json(documents);
});

router.get("/documents/:id/download", async (req, res): Promise<void> => {
  const parsed = GetLeadParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: "Documento inválido" });
    return;
  }
  const [document] = await db
    .select()
    .from(leadDocumentsTable)
    .where(eq(leadDocumentsTable.id, parsed.data.id))
    .limit(1);
  if (!document) {
    res.status(404).json({ error: "Documento não encontrado" });
    return;
  }
  // Customer-controlled bytes: only images and PDFs may open inline, anything
  // else downloads as an attachment so an HTML "invoice" never runs scripts on
  // the CRM origin. The filename gets an ASCII fallback plus the RFC 5987
  // encoded form because headers are Latin-1 only.
  const inline = /^(image\/|application\/pdf)/.test(document.mimeType);
  const rawName = document.fileName ?? "documento-" + document.id;
  const asciiName = rawName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
  const encodedName = encodeURIComponent(rawName).replace(/'/g, "%27");
  res.setHeader("content-type", document.mimeType);
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader(
    "content-disposition",
    `${inline ? "inline" : "attachment"}; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
  );
  res.send(document.content);
});

router.get("/dashboard/kpis", async (_req, res): Promise<void> => {
  const [total, newest, active, won, lost, savings, due] = await Promise.all([
    db.select({ value: count() }).from(leadsTable),
    db.select({ value: count() }).from(leadsTable).where(eq(leadsTable.stage, "novo")),
    db.select({ value: count() }).from(leadsTable).where(and(
      eq(leadsTable.stage, "qualificacao"),
    )),
    db.select({ value: count() }).from(leadsTable).where(eq(leadsTable.stage, "ganho")),
    db.select({ value: count() }).from(leadsTable).where(eq(leadsTable.stage, "perdido")),
    db.select({ value: sum(leadsTable.estimatedMonthlySavings) }).from(leadsTable),
    db.select({ value: count() }).from(followUpTasksTable).where(
      and(eq(followUpTasksTable.completed, false), lte(followUpTasksTable.dueAt, new Date())),
    ),
  ]);
  const activeLeads = await db
    .select({ value: count() })
    .from(leadsTable)
    .where(and(
      // Won and lost are terminal; all other funnel stages are active.
      or(
        eq(leadsTable.stage, "novo"),
        eq(leadsTable.stage, "qualificacao"),
        eq(leadsTable.stage, "fatura"),
        eq(leadsTable.stage, "proposta"),
        eq(leadsTable.stage, "documentos"),
        eq(leadsTable.stage, "assinatura"),
        eq(leadsTable.stage, "ativacao"),
      ),
    ));
  const result = {
    totalLeads: Number(total[0]?.value ?? 0),
    newLeads: Number(newest[0]?.value ?? 0),
    activeLeads: Number(activeLeads[0]?.value ?? 0),
    wonLeads: Number(won[0]?.value ?? 0),
    lostLeads: Number(lost[0]?.value ?? 0),
    monthlySavings: Number(savings[0]?.value ?? 0),
    dueFollowUps: Number(due[0]?.value ?? 0),
  };
  res.json(GetDashboardKpisResponse.parse(result));
});

export default router;