import { Router, type IRouter, type Request, type Response } from "express";
import { and, asc, count, desc, eq, lte, or, sum, type SQL } from "drizzle-orm";
import {
  activitiesTable,
  followUpTasksTable,
  leadDocumentsTable,
  leadsTable,
  type Tx,
} from "@workspace/db";
import {
  CadastrarLeadBody,
  CadastrarLeadResponse,
  CreateLeadActivityBody,
  CreateLeadActivityParams,
  CreateLeadActivityResponse,
  CreateLeadBody,
  CreateLeadResponse,
  CreateLeadTaskBody,
  CreateLeadTaskParams,
  CreateLeadTaskResponse,
  DefinirResponsavelDoLeadBody,
  DefinirResponsavelDoLeadParams,
  DefinirResponsavelDoLeadResponse,
  ExcluirLeadParams,
  GetDashboardKpisResponse,
  GetLeadParams,
  GetLeadResponse,
  GetLeadsResumoResponse,
  ListLeadActivitiesParams,
  ListLeadActivitiesResponse,
  ListLeadTasksParams,
  ListLeadTasksResponse,
  ListLeadsQueryParams,
  ListLeadsResponse,
  MudarEtapaDoLeadBody,
  MudarEtapaDoLeadParams,
  MudarEtapaDoLeadResponse,
  UpdateFollowUpTaskBody,
  UpdateFollowUpTaskParams,
  UpdateFollowUpTaskResponse,
  UpdateLeadBody,
  UpdateLeadParams,
  UpdateLeadResponse,
} from "@workspace/api-zod";
import { lerCorpo } from "../lib/corpo";
import { acessoDe, acessoDoCanal, responderErro } from "../middlewares/contexto";
import { flagHighValueLead } from "../services/highValue";
import { RegraDoFunil } from "../services/funil";
import { LimiteDeClientes } from "../services/limiteDeClientes";
import {
  alterarLead,
  cadastrarLead,
  definirResponsavel,
  detalharLead,
  excluirLead,
  listarLeads,
  mudarEtapaDoLead,
  resumoDosLeads,
} from "../services/leads";
import { normalizePhone } from "../services/phone";
import { publicLeadResponse } from "../services/publicLead";

export const leadsDoSiteRouter: IRouter = Router();
/** Rotas de administrador e de vendedor; o banco limita o vendedor à carteira dele. */
export const rotasDoCrmDaCarteira: IRouter = Router();
/** Rotas só do administrador. */
export const rotasDoCrmDoAdministrador: IRouter = Router();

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

function corpoInvalido(res: Response): void {
  responderErro(res, 400, "corpo_invalido");
}

function naoEncontrado(res: Response): void {
  responderErro(res, 404, "nao_encontrado");
}

/** Regra do funil vira 400 com o código dela e o limite de clientes do plano vira 409; qualquer outro erro segue adiante. */
function responderRegraDoFunil(res: Response, erro: unknown): void {
  if (erro instanceof LimiteDeClientes) {
    responderErro(res, 409, "limite_de_clientes");
    return;
  }
  if (!(erro instanceof RegraDoFunil)) throw erro;
  responderErro(res, 400, erro.codigo);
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
  res.status(201).json(CreateLeadResponse.parse(publicLeadResponse(lead.id, phone, parsed.data, new Date())));
});


rotasDoCrmDaCarteira.get("/leads", async (req, res): Promise<void> => {
  const query = ListLeadsQueryParams.safeParse(req.query);
  if (!query.success) {
    corpoInvalido(res);
    return;
  }
  const leads = await listarLeads(acessoDe(req), query.data);
  res.json(ListLeadsResponse.parse(leads));
});

// Antes de /leads/:id, para "resumo" e "cadastrar" não serem lidos como id.
rotasDoCrmDaCarteira.get("/leads/resumo", async (req, res): Promise<void> => {
  res.json(GetLeadsResumoResponse.parse(await resumoDosLeads(acessoDe(req))));
});

const CAMPOS_DO_CADASTRO = [
  "name",
  "phone",
  "origem",
  "customerType",
  "cpfCnpj",
  "company",
  "state",
  "city",
  "distributor",
  "averageBill",
  "notes",
] as const;

rotasDoCrmDaCarteira.post("/leads/cadastrar", async (req, res): Promise<void> => {
  const corpo = lerCorpo(CadastrarLeadBody, req.body, CAMPOS_DO_CADASTRO);
  if (!corpo) {
    corpoInvalido(res);
    return;
  }
  const resultado = await cadastrarLead(acessoDe(req), corpo);
  if (resultado.ok) {
    res.status(201).json(CadastrarLeadResponse.parse(resultado.lead));
    return;
  }
  switch (resultado.erro) {
    case "lead_ja_existe":
      responderErro(res, 409, "lead_ja_existe", { leadId: resultado.leadId });
      return;
    case "contato_em_atendimento":
      // Nada do lead alheio: só o código e a mensagem.
      responderErro(res, 409, "contato_em_atendimento");
      return;
    default:
      responderErro(res, 400, resultado.erro);
  }
});

rotasDoCrmDaCarteira.get("/leads/:id", async (req, res): Promise<void> => {
  const id = parseId(req, GetLeadParams);
  if (!id) {
    corpoInvalido(res);
    return;
  }
  const detalhe = await detalharLead(acessoDe(req), id);
  if (!detalhe) {
    naoEncontrado(res);
    return;
  }
  res.json(GetLeadResponse.parse(detalhe));
});

const CAMPOS_DA_ALTERACAO = [
  "name",
  "phone",
  "customerType",
  "cpfCnpj",
  "company",
  "state",
  "city",
  "distributor",
  "averageBill",
  "stage",
  "nextFollowUpAt",
  "notes",
] as const;

rotasDoCrmDaCarteira.patch("/leads/:id", async (req, res): Promise<void> => {
  const id = parseId(req, UpdateLeadParams);
  const corpo = lerCorpo(UpdateLeadBody, req.body, CAMPOS_DA_ALTERACAO);
  if (!id || !corpo) {
    corpoInvalido(res);
    return;
  }
  let resultado;
  try {
    resultado = await alterarLead(acessoDe(req), id, corpo);
  } catch (erro) {
    responderRegraDoFunil(res, erro);
    return;
  }
  if (resultado.ok) {
    res.json(UpdateLeadResponse.parse(resultado.lead));
    return;
  }
  switch (resultado.erro) {
    case "nao_encontrado":
      naoEncontrado(res);
      return;
    case "perfil_sem_permissao":
      responderErro(res, 403, "perfil_sem_permissao");
      return;
    case "lead_ja_existe":
      responderErro(res, 409, "lead_ja_existe", { leadId: resultado.leadId });
      return;
    case "contato_em_atendimento":
      responderErro(res, 409, "contato_em_atendimento");
      return;
    default:
      responderErro(res, 400, resultado.erro);
  }
});

rotasDoCrmDoAdministrador.post("/leads/:id/etapa", async (req, res): Promise<void> => {
  const id = parseId(req, MudarEtapaDoLeadParams);
  const corpo = lerCorpo(MudarEtapaDoLeadBody, req.body, ["etapa", "motivoPerda", "observacaoPerda"]);
  if (!id || !corpo) {
    corpoInvalido(res);
    return;
  }
  let lead;
  try {
    lead = await mudarEtapaDoLead(acessoDe(req), id, corpo);
  } catch (erro) {
    responderRegraDoFunil(res, erro);
    return;
  }
  if (!lead) {
    naoEncontrado(res);
    return;
  }
  res.json(MudarEtapaDoLeadResponse.parse(lead));
});

rotasDoCrmDoAdministrador.put("/leads/:id/responsavel", async (req, res): Promise<void> => {
  const id = parseId(req, DefinirResponsavelDoLeadParams);
  const corpo = lerCorpo(DefinirResponsavelDoLeadBody, req.body, ["membroId"]);
  if (!id || !corpo) {
    corpoInvalido(res);
    return;
  }
  const resultado = await definirResponsavel(acessoDe(req), id, corpo.membroId);
  if (resultado === "responsavel_invalido") {
    responderErro(res, 400, "responsavel_invalido");
    return;
  }
  if (!resultado) {
    naoEncontrado(res);
    return;
  }
  res.json(DefinirResponsavelDoLeadResponse.parse(resultado));
});

rotasDoCrmDoAdministrador.delete("/leads/:id", async (req, res): Promise<void> => {
  const id = parseId(req, ExcluirLeadParams);
  if (!id) {
    corpoInvalido(res);
    return;
  }
  if (!(await excluirLead(acessoDe(req), id))) {
    naoEncontrado(res);
    return;
  }
  res.status(204).end();
});

rotasDoCrmDaCarteira.get("/leads/:id/activities", async (req, res): Promise<void> => {
  const id = parseId(req, ListLeadActivitiesParams);
  if (!id) {
    corpoInvalido(res);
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
    naoEncontrado(res);
    return;
  }
  res.json(ListLeadActivitiesResponse.parse(activities));
});

rotasDoCrmDaCarteira.post("/leads/:id/activities", async (req, res): Promise<void> => {
  const id = parseId(req, CreateLeadActivityParams);
  if (!id) {
    corpoInvalido(res);
    return;
  }
  const parsed = CreateLeadActivityBody.safeParse(req.body);
  const acesso = acessoDe(req);
  const resultado = await acesso.run(async (tx) => {
    if (!(await leadExists(tx, id))) return { status: 404 as const };
    if (!parsed.success) return { status: 400 as const };
    const [activity] = await tx
      .insert(activitiesTable)
      .values({
        ...parsed.data,
        empresaId: acesso.empresaId,
        leadId: id,
        authorId: req.clerkUserId,
        autorMembroId: acesso.membroId,
      })
      .returning();
    return { status: 201 as const, activity };
  });
  if (resultado.status === 404) {
    naoEncontrado(res);
    return;
  }
  if (resultado.status === 400) {
    corpoInvalido(res);
    return;
  }
  res.status(201).json(CreateLeadActivityResponse.parse(resultado.activity));
});

rotasDoCrmDaCarteira.get("/leads/:id/tasks", async (req, res): Promise<void> => {
  const id = parseId(req, ListLeadTasksParams);
  if (!id) {
    corpoInvalido(res);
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
    naoEncontrado(res);
    return;
  }
  res.json(ListLeadTasksResponse.parse(tasks));
});

rotasDoCrmDaCarteira.post("/leads/:id/tasks", async (req, res): Promise<void> => {
  const id = parseId(req, CreateLeadTaskParams);
  if (!id) {
    corpoInvalido(res);
    return;
  }
  const parsed = CreateLeadTaskBody.safeParse(req.body);
  const resultado = await acessoDe(req).run(async (tx) => {
    if (!(await leadExists(tx, id))) return { status: 404 as const };
    if (!parsed.success) return { status: 400 as const };
    const [task] = await tx
      .insert(followUpTasksTable)
      .values({ ...parsed.data, leadId: id })
      .returning();
    await tx.update(leadsTable).set({ nextFollowUpAt: parsed.data.dueAt }).where(eq(leadsTable.id, id));
    return { status: 201 as const, task };
  });
  if (resultado.status === 404) {
    naoEncontrado(res);
    return;
  }
  if (resultado.status === 400) {
    corpoInvalido(res);
    return;
  }
  res.status(201).json(CreateLeadTaskResponse.parse(resultado.task));
});

rotasDoCrmDaCarteira.patch("/tasks/:id", async (req, res): Promise<void> => {
  const params = UpdateFollowUpTaskParams.safeParse(req.params);
  const parsed = UpdateFollowUpTaskBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    corpoInvalido(res);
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
    naoEncontrado(res);
    return;
  }
  res.json(UpdateFollowUpTaskResponse.parse(task));
});

// Bills and documents the customer sends on WhatsApp: metadata in the list,
// bytes only on download, so the lead payload never carries megabytes.
rotasDoCrmDaCarteira.get("/leads/:id/documents", async (req, res): Promise<void> => {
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
    naoEncontrado(res);
    return;
  }
  res.json(documents);
});

const MIME_INLINE = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"]);

rotasDoCrmDaCarteira.get("/documents/:id/download", async (req, res): Promise<void> => {
  const parsed = GetLeadParams.safeParse(req.params);
  if (!parsed.success) {
    corpoInvalido(res);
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
    naoEncontrado(res);
    return;
  }
  // Customer-controlled bytes: only raster images and PDFs may open inline (SVG
  // and HTML can carry scripts), anything else downloads as an attachment, and
  // the sandbox CSP keeps scripts off the CRM origin either way. The filename
  // gets an ASCII fallback plus the RFC 5987 encoded form because headers are
  // Latin-1 only.
  const mime = document.mimeType.toLowerCase();
  const inline = MIME_INLINE.has(mime);
  const rawName = document.fileName ?? "documento-" + document.id;
  const asciiName = rawName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
  const encodedName = encodeURIComponent(rawName).replace(/'/g, "%27");
  res.setHeader("content-type", document.mimeType);
  res.setHeader("x-content-type-options", "nosniff");
  // O visualizador de PDF do navegador não abre dentro de um iframe com sandbox; o PDF já é
  // exibido pelo leitor interno, sem scripts da origem do CRM.
  if (mime !== "application/pdf") {
    res.setHeader("content-security-policy", "sandbox");
  }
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

rotasDoCrmDoAdministrador.get("/dashboard/kpis", async (req, res): Promise<void> => {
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

