import { and, eq, like } from "drizzle-orm";
import {
  activitiesTable,
  db,
  followUpTasksTable,
  leadsTable,
  type Lead,
} from "@workspace/db";
import { logger } from "../lib/logger";
import { formatBRL } from "./pricing";
import { ALERT_MIN_BILL } from "./alertPolicy";

export const HIGH_VALUE_BILL = ALERT_MIN_BILL;

export async function flagHighValueLead(lead: Lead): Promise<void> {
  if (
    lead.phone.startsWith("site:") ||
    lead.averageBill == null ||
    lead.averageBill < HIGH_VALUE_BILL
  ) {
    return;
  }

  try {
    const flaggedLead = await db.transaction(async (tx) => {
      const [currentLead] = await tx
        .select()
        .from(leadsTable)
        .where(eq(leadsTable.id, lead.id))
        .for("update");
      if (
        !currentLead ||
        currentLead.phone.startsWith("site:") ||
        currentLead.averageBill == null ||
        currentLead.averageBill < HIGH_VALUE_BILL
      ) {
        return null;
      }

      const [existingTask] = await tx
        .select({ id: followUpTasksTable.id })
        .from(followUpTasksTable)
        .where(
          and(
            eq(followUpTasksTable.leadId, currentLead.id),
            like(followUpTasksTable.title, "Ligar agora%"),
          ),
        )
        .limit(1);
      if (existingTask) return null;

      const dueAt = new Date(Date.now() + 15 * 60 * 1000);
      const formattedBill = formatBRL(currentLead.averageBill);
      await tx.insert(followUpTasksTable).values({
        leadId: currentLead.id,
        title: `Ligar agora: conta de ${formattedBill}/mês`,
        dueAt,
      });
      await tx
        .update(leadsTable)
        .set({ nextFollowUpAt: dueAt })
        .where(eq(leadsTable.id, currentLead.id));
      await tx.insert(activitiesTable).values({
        leadId: currentLead.id,
        type: "nota",
        content: `Lead de alto consumo (${formattedBill}/mês) — prioridade de contato.`,
      });
      return currentLead;
    });

    // Ajuste das 19h41 de 28/12: conta alta sozinha não chama mais ninguém no
    // WhatsApp; fica a tarefa no painel. O aviso sai só quando o cliente pede
    // um atendente e a média anual da conta passa de R$ 5 mil.
    if (!flaggedLead) return;
  } catch (error) {
    logger.error(
      { leadId: lead.id, error },
      "Falha ao sinalizar lead de alto consumo",
    );
  }
}
