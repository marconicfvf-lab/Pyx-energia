import { Router, type IRouter, type Request } from "express";
import { and, asc, count, desc, eq, gte, ilike, lte, or, sum, type SQL } from "drizzle-orm";
import {
  activitiesTable,
  followUpTasksTable,
  leadDocumentsTable,
  leadsTable,
  type Tx,
} from "@workspace/db";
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
import { acessoDe, acessoDoCanal } from "../middlewares/contexto";
import { flagHighValueLead } from "../services/highValue";
import { normalizePhone } from "../services/phone";

export const leadsDoSiteRouter: IRouter = Router();
const router: IRouter = Router();

function parseId(req: Request, schema: typeof GetLeadParams): number | null {
  const parsed = schema.safeParse(req.params);
  return parsed.success ? parsed.data.id : null;
}

async function leadExists(tx: Tx, id: number): Promise<boolean> {
  const [lead] = await tx
    .select({ id: leadsTable.id })
    .from(leadsTable)
    .where(eq(leadsTable.id, id))
    .limit(1);
  return Boolean(lead);
}

leadsDoSiteRouter.post("/leads", async (req, res): Promise<void> => {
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
    customerType: parsed.data.customerType,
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
  const acesso = await acessoDoCanal("site", req, res);
  if (!acesso) return;
  // A contact who already wrote on WhatsApp, or who simulates twice, keeps one
  // lead: the form data fills it in instead of failing on the unique phone.
  // Identity fields only fill blanks — a public form can never overwrite data
  // the lead (or the bot) already provided, since these flow into contracts.
  const lead = await acesso.run(async (tx) => {
    let lead: typeof leadsTable.$inferSelect | undefined;
    const [existing] = await tx.select().from(leadsTable).where(eq(leadsTable.phone, phone)).limit(1);
    const stateConflict = Boolean(existing?.state && parsed.data.state && existing.state !== parsed.data.state);
    const fillIfBlank = <K extends keyof typeof fields>(key: K) =>
      key === "distributor" && stateConflict
        ? undefined
        : existing && (existing as Record<string, unknown>)[key] != null && (existing as Record<string, unknown>)[key] !== "" && (existing as Record<string, unknown>)[key] !== "Contato sem nome" && (key !== "distributor" || (existing as Record<string, unknown>)[key] !== "Outra")
        ? undefined
        : fields[key];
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
      [lead] = await tx.update(leadsTable).set(updates).where(eq(leadsTable.id, existing.id)).returning();
    } else {
      [lead] = await tx
        .insert(leadsTable)
        .values({ ...fields, phone, source: parsed.data.source })
        .onConflictDoNothing()
        .returning();
      if (!lead) {
        [lead] = await tx.select().from(leadsTable).where(eq(leadsTable.phone, phone)).limit(1);
      }
    }
    return lead;
  });
  if (!lead) throw new Error("Lead do site não foi gravado");
  await flagHighValueLead(acesso, lead);
  // A resposta vai a um visitante anônimo: leva só o que esta submissão informou,
  // nunca dados do registro que já existia com o mesmo telefone.
  const agora = new Date();
  const safeLead = {
    id: lead.id,
    name: fields.name,
    phone,
    customerType: fields.customerType,
    cpfCnpj: fields.cpfCnpj ?? null,
    company: parsed.data.company ?? null,
    jobTitle: parsed.data.jobTitle ?? null,
    segment: parsed.data.segment ?? null,
    unitCount: parsed.data.unitCount ?? null,
    state: fields.state,
    city: fields.city,
    distributor: parsed.data.distributor ?? null,
    averageBill: fields.averageBill,
    estimatedMonthlySavings: fields.estimatedMonthlySavings,
    estimatedAnnualSavings: fields.estimatedAnnualSavings,
    source: parsed.data.source,
    stage: "novo" as const,
    consentAt: fields.consentAt,
    consentText: fields.consentText,
    createdAt: agora,
    updatedAt: agora,
    nextFollowUpAt: null,
    notes: null,
  };
  res.status(201).json(CreateLeadResponse.parse(safeLead));
});


router.get("/leads", async (req, res): Promise<void> => {
  const query = ListLeadsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  const filters: Array<SQL | undefined> = [];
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
  const leads = await acessoDe(req).run((tx) =>
    tx
      .select()
      .from(leadsTable)
      .where(filters.length ? and(...filters) : undefined)
      .orderBy(desc(leadsTable.createdAt)),
  );
  res.json(ListLeadsResponse.parse(leads));
});

router.get("/leads/:id", async (req, res): Promise<void> => {
  const id = parseId(req, GetLeadParams);
  if (!id) {
    res.status(400).json({ error: "ID de lead inválido" });
    return;
  }
  const detalhe = await acessoDe(req).run(async (tx) => {
    const [lead] = await tx.select().from(leadsTable).where(eq(leadsTable.id, id));
    if (!lead) return null;
    const activities = await tx
      .select()
      .from(activitiesTable)
      .where(eq(activitiesTable.leadId, id))
      .orderBy(desc(activitiesTable.createdAt));
    const tasks = await tx
      .select()
      .from(followUpTasksTable)
      .where(eq(followUpTasksTable.leadId, id))
      .orderBy(asc(followUpTasksTable.dueAt));
    return { ...lead, activities, tasks };
  });
  if (!detalhe) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  res.json(GetLeadResponse.parse(detalhe));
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
  const lead = await acessoDe(req).run(async (tx) => {
    const [existing] = await tx.select().from(leadsTable).where(eq(leadsTable.id, id));
    if (!existing) return null;
    const [atualizado] = await tx
      .update(leadsTable)
      .set(parsed.data)
      .where(eq(leadsTable.id, id))
      .returning();
    if (parsed.data.stage && parsed.data.stage !== existing.stage) {
      await tx.insert(activitiesTable).values({
        leadId: id,
        type: "mudanca_etapa",
        content: `Etapa alterada de ${existing.stage} para ${parsed.data.stage}.`,
      });
    }
    return atualizado;
  });
  if (!lead) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  res.json(UpdateLeadResponse.parse(lead));
});

router.get("/leads/:id/activities", async (req, res): Promise<void> => {
  const id = parseId(req, ListLeadActivitiesParams);
  if (!id) {
    res.status(400).json({ error: "ID de lead inválido" });
    return;
  }
  const activities = await acessoDe(req).run(async (tx) => {
    if (!(await leadExists(tx, id))) return null;
    return tx
      .select()
      .from(activitiesTable)
      .where(eq(activitiesTable.leadId, id))
      .orderBy(desc(activitiesTable.createdAt));
  });
  if (!activities) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  res.json(ListLeadActivitiesResponse.parse(activities));
});

router.post("/leads/:id/activities", async (req, res): Promise<void> => {
  const id = parseId(req, CreateLeadActivityParams);
  if (!id) {
    res.status(400).json({ error: "ID de lead inválido" });
    return;
  }
  const parsed = CreateLeadActivityBody.safeParse(req.body);
  const resultado = await acessoDe(req).run(async (tx) => {
    if (!(await leadExists(tx, id))) return { status: 404 as const };
    if (!parsed.success) return { status: 400 as const, error: parsed.error.message };
    const [activity] = await tx
      .insert(activitiesTable)
      .values({ ...parsed.data, leadId: id, authorId: req.clerkUserId })
      .returning();
    return { status: 201 as const, activity };
  });
  if (resultado.status === 404) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  if (resultado.status === 400) {
    res.status(400).json({ error: resultado.error });
    return;
  }
  res.status(201).json(CreateLeadActivityResponse.parse(resultado.activity));
});

router.get("/leads/:id/tasks", async (req, res): Promise<void> => {
  const id = parseId(req, ListLeadTasksParams);
  if (!id) {
    res.status(400).json({ error: "ID de lead inválido" });
    return;
  }
  const tasks = await acessoDe(req).run(async (tx) => {
    if (!(await leadExists(tx, id))) return null;
    return tx
      .select()
      .from(followUpTasksTable)
      .where(eq(followUpTasksTable.leadId, id))
      .orderBy(asc(followUpTasksTable.dueAt));
  });
  if (!tasks) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  res.json(ListLeadTasksResponse.parse(tasks));
});

router.post("/leads/:id/tasks", async (req, res): Promise<void> => {
  const id = parseId(req, CreateLeadTaskParams);
  if (!id) {
    res.status(400).json({ error: "ID de lead inválido" });
    return;
  }
  const parsed = CreateLeadTaskBody.safeParse(req.body);
  const resultado = await acessoDe(req).run(async (tx) => {
    if (!(await leadExists(tx, id))) return { status: 404 as const };
    if (!parsed.success) return { status: 400 as const, error: parsed.error.message };
    const [task] = await tx
      .insert(followUpTasksTable)
      .values({ ...parsed.data, leadId: id })
      .returning();
    await tx.update(leadsTable).set({ nextFollowUpAt: parsed.data.dueAt }).where(eq(leadsTable.id, id));
    return { status: 201 as const, task };
  });
  if (resultado.status === 404) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  if (resultado.status === 400) {
    res.status(400).json({ error: resultado.error });
    return;
  }
  res.status(201).json(CreateLeadTaskResponse.parse(resultado.task));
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
  const [task] = await acessoDe(req).run((tx) =>
    tx
      .update(followUpTasksTable)
      .set({
        ...parsed.data,
        completedAt: parsed.data.completed ? new Date() : parsed.data.completed === false ? null : undefined,
      })
      .where(eq(followUpTasksTable.id, params.data.id))
      .returning(),
  );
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
  const documents =
    id &&
    (await acessoDe(req).run(async (tx) => {
      if (!(await leadExists(tx, id))) return null;
      return tx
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
    }));
  if (!documents) {
    res.status(404).json({ error: "Lead não encontrado" });
    return;
  }
  res.json(documents);
});

const MIME_INLINE = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"]);

router.get("/documents/:id/download", async (req, res): Promise<void> => {
  const parsed = GetLeadParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: "Documento inválido" });
    return;
  }
  const [document] = await acessoDe(req).run((tx) =>
    tx
      .select()
      .from(leadDocumentsTable)
      .where(eq(leadDocumentsTable.id, parsed.data.id))
      .limit(1),
  );
  if (!document) {
    res.status(404).json({ error: "Documento não encontrado" });
    return;
  }
  // Customer-controlled bytes: only raster images and PDFs may open inline (SVG
  // and HTML can carry scripts), anything else downloads as an attachment, and
  // the sandbox CSP keeps scripts off the CRM origin either way. The filename
  // gets an ASCII fallback plus the RFC 5987 encoded form because headers are
  // Latin-1 only.
  const inline = MIME_INLINE.has(document.mimeType.toLowerCase());
  const rawName = document.fileName ?? "documento-" + document.id;
  const asciiName = rawName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
  const encodedName = encodeURIComponent(rawName).replace(/'/g, "%27");
  res.setHeader("content-type", document.mimeType);
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("content-security-policy", "sandbox");
  res.setHeader(
    "content-disposition",
    `${inline ? "inline" : "attachment"}; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
  );
  res.send(document.content);
});

async function contar(tx: Tx, tabela: typeof leadsTable, filtro?: SQL): Promise<number> {
  const [linha] = await tx.select({ value: count() }).from(tabela).where(filtro);
  return Number(linha?.value ?? 0);
}

router.get("/dashboard/kpis", async (req, res): Promise<void> => {
  const result = await acessoDe(req).run(async (tx) => {
    const [savings] = await tx.select({ value: sum(leadsTable.estimatedMonthlySavings) }).from(leadsTable);
    const [due] = await tx
      .select({ value: count() })
      .from(followUpTasksTable)
      .where(and(eq(followUpTasksTable.completed, false), lte(followUpTasksTable.dueAt, new Date())));
    return {
      totalLeads: await contar(tx, leadsTable),
      newLeads: await contar(tx, leadsTable, eq(leadsTable.stage, "novo")),
      // Won and lost are terminal; all other funnel stages are active.
      activeLeads: await contar(
        tx,
        leadsTable,
        or(
          eq(leadsTable.stage, "novo"),
          eq(leadsTable.stage, "qualificacao"),
          eq(leadsTable.stage, "fatura"),
          eq(leadsTable.stage, "proposta"),
          eq(leadsTable.stage, "documentos"),
          eq(leadsTable.stage, "assinatura"),
          eq(leadsTable.stage, "ativacao"),
        ),
      ),
      wonLeads: await contar(tx, leadsTable, eq(leadsTable.stage, "ganho")),
      lostLeads: await contar(tx, leadsTable, eq(leadsTable.stage, "perdido")),
      monthlySavings: Number(savings?.value ?? 0),
      dueFollowUps: Number(due?.value ?? 0),
    };
  });
  res.json(GetDashboardKpisResponse.parse(result));
});

export default router;
