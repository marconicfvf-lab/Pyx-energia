// Limites e regras de margem e piso de spread das telas de geradores e usinas. Arquivo puro (sem
// React): testado com `node --test`.
import { percentual } from "../../lib/formato.ts";
import { lerNumeroBr, mensagemDoNumero } from "../../lib/numeroBr.ts";

/**
 * Os limites do cadastro, num lugar só. Vêm do banco, que é quem recusa de verdade:
 * `lib/db/migrations/0005_cadastros.sql` (colunas `numeric(5,2)`, `numeric(12,2)` e
 * `numeric(14,2)`, CHECKs `*_faixa`, `*_minimo`, `*_positiva`, `*_ate_margem` e o gatilho
 * `app.confere_margem_efetiva`, que desde a `0008_teto_da_margem_da_usina.sql` também recusa a
 * margem da usina acima da do gerador) e os tamanhos do contrato da API (`lib/api-spec`). Aqui só se
 * evita a ida e volta com um valor que o servidor recusaria.
 */
export const LIMITES = {
  /** Margem e piso são percentuais: de 0 a 100, com centésimos (`numeric(5,2)`). */
  percentualMinimo: 0,
  percentualMaximo: 100,
  casasDoPercentual: 2,
  /** `usinas_capacidade_positiva`: maior que zero; `numeric(12,2)`. */
  capacidadeMinimaKwp: 0.01,
  capacidadeMaximaKwp: 9_999_999_999.99,
  /** `numeric(14,2)`; a energia livre ainda não passa da geração prevista (`usinas_energia_livre_faixa`). */
  energiaMaximaKwhMes: 999_999_999_999.99,
  casasDaEnergia: 2,
  casasDaCapacidade: 2,
  /** Tamanhos do contrato da API. */
  nome: 120,
  contatoNome: 120,
  contatoEmail: 254,
  contatoTelefone: 40,
  digitosDoCnpj: 14,
} as const;

export type LeituraDoPercentual = { ok: true; valor: number } | { ok: false; erro: string };

/** Lê "30", "30,5", "30,50" ou "30%": de 0 a 100, até duas casas. O erro já vem em português. */
export function lerPercentual(texto: string): LeituraDoPercentual {
  const lido = lerNumeroBr(texto.trim().replace(/%$/, ""), LIMITES.casasDoPercentual);
  if (!lido.ok) return { ok: false, erro: mensagemDoNumero(lido.motivo, LIMITES.casasDoPercentual) };
  if (lido.valor > LIMITES.percentualMaximo) {
    return { ok: false, erro: `O valor não pode passar de ${LIMITES.percentualMaximo}%.` };
  }
  return { ok: true, valor: lido.valor };
}

/** O valor que vale numa usina: o próprio, quando existe (zero é um valor), senão o padrão do gerador. */
export function efetivo(proprio: number | null, padrao: number): { valor: number; herdado: boolean } {
  return proprio === null ? { valor: padrao, herdado: true } : { valor: proprio, herdado: false };
}

/** `30% (herda do gerador)` ou `12,25% (valor próprio)`. */
export function descricaoDoEfetivo(proprio: number | null, padrao: number): string {
  const { valor, herdado } = efetivo(proprio, padrao);
  return `${percentual(valor, 2)} (${herdado ? "herda do gerador" : "valor próprio"})`;
}

/** A frase de quando o piso de spread passa da margem; null quando está tudo bem (igual vale). */
export function mensagemDoPisoAcimaDaMargem(margem: number, piso: number): string | null {
  if (piso <= margem) return null;
  return `O piso de spread (${percentual(piso, 2)}) não pode ser maior que a margem (${percentual(margem, 2)}).`;
}

/**
 * O teto da margem da usina (decisão do dono, 02/12/2026): a margem própria de uma usina nunca passa
 * da margem do gerador; igual vale. Quem recusa de verdade é o banco, na migração
 * `lib/db/migrations/0008_teto_da_margem_da_usina.sql`; este é o único lugar da lógica da tela que
 * conhece a regra, e os dois formulários (usina e gerador) usam estas três funções.
 */
export function margemDaUsinaPassaDoTeto(margemDaUsina: number, margemDoGerador: number): boolean {
  return margemDaUsina > margemDoGerador;
}

/** A frase do formulário da usina, junto do campo da margem. */
export function mensagemDaUsinaAcimaDoGerador(margemDoGerador: number): string {
  return `A margem da usina não pode passar da margem do gerador (${percentual(margemDoGerador, 2)}).`;
}

/** A frase do formulário do gerador, junto da margem padrão: diz qual usina ficaria acima. */
export function mensagemDoGeradorAbaixoDaUsina(nomeDaUsina: string, margemDaUsina: number, margemDoGerador: number): string {
  return `A usina "${nomeDaUsina}" tem margem própria (${percentual(margemDaUsina, 2)}) acima da margem do gerador (${percentual(margemDoGerador, 2)}).`;
}
