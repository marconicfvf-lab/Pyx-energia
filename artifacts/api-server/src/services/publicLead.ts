import type { CreateLeadBody, CreateLeadResponse } from "@workspace/api-zod";

export type PublicLeadSubmission = Pick<
  ReturnType<typeof CreateLeadBody.parse>,
  | "name"
  | "customerType"
  | "cpfCnpj"
  | "company"
  | "jobTitle"
  | "segment"
  | "unitCount"
  | "state"
  | "city"
  | "distributor"
  | "averageBill"
  | "estimatedMonthlySavings"
  | "estimatedAnnualSavings"
  | "source"
  | "consentText"
>;

/**
 * Resposta do formulário público. Vai a um visitante anônimo, então é montada
 * só com o que esta submissão informou: do registro gravado entra apenas o id.
 * Assim nada de um lead que já existia com o mesmo telefone (anotações, etapa,
 * empresa, cargo) chega a quem só sabe o número.
 */
export function publicLeadResponse(
  leadId: number,
  phone: string,
  submission: PublicLeadSubmission,
  now: Date,
): ReturnType<typeof CreateLeadResponse.parse> {
  return {
    id: leadId,
    name: submission.name,
    phone,
    customerType: submission.customerType ?? null,
    cpfCnpj: submission.cpfCnpj ?? null,
    company: submission.company ?? null,
    jobTitle: submission.jobTitle ?? null,
    segment: submission.segment ?? null,
    unitCount: submission.unitCount ?? null,
    state: submission.state,
    city: submission.city,
    distributor: submission.distributor ?? null,
    averageBill: submission.averageBill,
    estimatedMonthlySavings: submission.estimatedMonthlySavings,
    estimatedAnnualSavings: submission.estimatedAnnualSavings,
    source: submission.source,
    stage: "novo",
    consentAt: now,
    consentText: submission.consentText,
    createdAt: now,
    updatedAt: now,
    nextFollowUpAt: null,
    notes: null,
  };
}
