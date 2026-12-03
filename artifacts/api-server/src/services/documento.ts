const PESOS_CPF = [
  [10, 9, 8, 7, 6, 5, 4, 3, 2],
  [11, 10, 9, 8, 7, 6, 5, 4, 3, 2],
] as const;
const PESOS_CNPJ = [
  [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
  [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
] as const;

/** Dígito verificador (módulo 11) dos dígitos dados, na ordem dos pesos. */
function digitoVerificador(digitos: readonly number[], pesos: readonly number[]): number {
  const soma = pesos.reduce((acc, peso, i) => acc + peso * digitos[i]!, 0);
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

function verificadoresConferem(digitos: readonly number[], pesos: readonly (readonly number[])[]): boolean {
  const base = digitos.length - pesos.length;
  return pesos.every((p, i) => digitoVerificador(digitos.slice(0, base + i), p) === digitos[base + i]);
}

/** Só dígitos; null se não tiver 11 ou 14 dígitos ou se os dígitos verificadores não baterem. */
export function normalizarDocumento(valor: string): { tipo: "fisica" | "juridica"; digitos: string } | null {
  const digitos = valor.replace(/\D/g, "");
  if (digitos.length !== 11 && digitos.length !== 14) return null;
  // Sequência de um dígito só (000..., 111...) tem verificadores que batem, mas não é documento.
  if (/^(\d)\1+$/.test(digitos)) return null;
  const numeros = [...digitos].map(Number);
  if (digitos.length === 11) {
    return verificadoresConferem(numeros, PESOS_CPF) ? { tipo: "fisica", digitos } : null;
  }
  return verificadoresConferem(numeros, PESOS_CNPJ) ? { tipo: "juridica", digitos } : null;
}

/**
 * `***.456.789-**` (CPF) ou `**.345.678/0001-**` (CNPJ): o mesmo formato que a tela usa. O que não
 * tem 11 nem 14 dígitos não mostra dígito nenhum.
 */
export function mascararDocumento(documento: string): string {
  const d = documento.replace(/\D/g, "");
  if (d.length === 11) return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
  if (d.length === 14) return `**.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-**`;
  return "***";
}

/**
 * Como o CPF/CNPJ de um cliente (ou do titular de uma unidade) sai na resposta: inteiro só para o
 * administrador; para qualquer outro perfil, mascarado (na dúvida, restringe). Decidido aqui, num
 * lugar só, para a lista, o detalhe e o titular das unidades.
 */
export function documentoParaQuemLe<T extends string | null>(documento: T, perfil: string): T {
  if (documento === null || perfil === "administrador") return documento;
  return mascararDocumento(documento) as T;
}
