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
