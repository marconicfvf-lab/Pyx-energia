import { compensatedEnergyValue, quoteSavings, retainedIcms, tariffForState } from "./pricing.ts";

/**
 * Exemplo do resumo mensal que a PYX vai enviar ao cliente pelo WhatsApp.
 * O serviço ainda não existe: a leitura mensal das contas não está montada.
 * Enquanto for assim, o site só pode mostrar o resumo como "em breve".
 */
export const SUMMARY_EXAMPLE_BILL = 2000;
const SUMMARY_EXAMPLE_STATE = "PE";
const SUMMARY_EXAMPLE_MONTHS = 3;

/** Arredonda cada parcela em reais e tira os totais delas, para a conta fechar na tela. */
export function monthlySummaryExample() {
  const bill = SUMMARY_EXAMPLE_BILL;
  const saved = Math.round(quoteSavings(bill, "trifasica", SUMMARY_EXAMPLE_STATE).monthly);
  const compensated = Math.round(compensatedEnergyValue(bill, "trifasica", SUMMARY_EXAMPLE_STATE));
  // O ICMS da energia compensada continua na fatura da distribuidora (Altis).
  const icms = Math.round(retainedIcms(bill, "trifasica", SUMMARY_EXAMPLE_STATE));
  const distributor = bill - compensated + icms;
  const pyx = compensated - icms - saved;
  return {
    bill,
    distributor,
    pyx,
    total: distributor + pyx,
    saved,
    creditKwh: Math.round(compensated / tariffForState(SUMMARY_EXAMPLE_STATE)),
    months: SUMMARY_EXAMPLE_MONTHS,
    accumulated: saved * SUMMARY_EXAMPLE_MONTHS,
  };
}

