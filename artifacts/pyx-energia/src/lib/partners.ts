/** Programa de Parceiros PYX (proposta de 10/12/2026, a revisar pelo Marconi).
 * Toda comissão sai do que a PYX recebe do cliente, então nunca passa do spread:
 * - Indique e Ganhe: 1% da conta do indicado, em crédito (nunca dinheiro), sem limite.
 * - Agente PYX: 20% do que a PYX recebe do cliente por 24 meses + bônus de 1 mês na assinatura,
 *   descontado se o cliente sair antes de 6 meses.
 * - PYX Benefícios: a entidade recebe 1% das contas dos participantes.
 */
export type PartnerProgram = "indique" | "agente" | "beneficios";

export type PartnerProgramInfo = {
  id: PartnerProgram;
  title: string;
  audience: string;
  headline: string;
  headlineNote: string;
  points: readonly string[];
  example?: string;
  cta: string;
};

export const PARTNER_PROGRAMS: readonly PartnerProgramInfo[] = [
  {
    id: "indique",
    title: "Indique e Ganhe",
    audience: "Para clientes PYX",
    headline: "1% da conta do indicado",
    headlineNote: "em crédito na sua conta, todo mês, enquanto o indicado for cliente",
    points: [
      "Sem limite de indicações: com indicações suficientes, a sua conta pode zerar.",
      "O que passar do valor da sua conta fica guardado como crédito para os meses seguintes.",
      "Vale para casas e empresas, em todos os estados atendidos.",
    ],
    example:
      "Indicou 5 empresas com conta de R$ 3 mil? São R$ 150 a menos na sua conta, todo mês.",
    cta: "Quero indicar",
  },
  {
    id: "agente",
    title: "Agente PYX",
    audience: "Corretores, contadores, eletricistas, integradores e consultores",
    headline: "20% da receita PYX do cliente",
    headlineNote: "todo mês por 24 meses, mais um bônus na assinatura",
    points: [
      "Comissão mensal enquanto o cliente pagar, por até 24 meses.",
      "Bônus de um mês de receita do cliente quando o contrato é assinado.",
      "A PYX faz a análise da conta, a proposta, o contrato e o atendimento.",
      "Material de apresentação e simulador para usar com os seus clientes.",
    ],
    example:
      "Exemplo: empresa com conta de R$ 10 mil por mês e 30% de desconto rende ao agente cerca de R$ 200 por mês durante 2 anos, mais R$ 1 mil de bônus.",
    cta: "Quero ser agente",
  },
  {
    id: "beneficios",
    title: "PYX Benefícios",
    audience: "Empresas, sindicatos, associações e marcas",
    headline: "Desconto na luz como benefício",
    headlineNote: "para funcionários, associados ou clientes, sem custo para a entidade",
    points: [
      "Sua equipe ou seus associados economizam na conta de luz de casa.",
      "Contas a partir de R$ 350 por mês entram no programa.",
      "Página de adesão própria e material de divulgação com a sua marca.",
      "A entidade recebe 1% das contas dos participantes, todo mês.",
    ],
    cta: "Quero oferecer aos meus",
  },
];

export const PARTNER_RULES: readonly string[] = [
  "A comissão e o crédito só contam depois que o cliente paga a fatura do mês.",
  "Cada cliente tem um parceiro só: vale quem fez o cadastro do cliente primeiro.",
  "Agentes recebem por Pix até o dia 15 do mês seguinte, com nota fiscal (MEI serve).",
  "Se o cliente sair antes de 6 meses, o bônus de assinatura é descontado das próximas comissões.",
  "O parceiro não pode prometer desconto fora da tabela da PYX nem cobrar nada do cliente.",
  "Sem taxa de adesão, sem meta mínima e sem exclusividade.",
];
