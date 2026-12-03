// CPF e CNPJ de teste: sempre calculados aqui, nunca copiados de pessoa ou empresa real.

/** Dígito verificador do módulo 11 sobre `digitos`, com os pesos dados. */
function digito(digitos: number[], pesos: number[]): number {
  const soma = digitos.reduce((acc, d, i) => acc + d * pesos[i]!, 0);
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** CPF válido gerado a partir de nove dígitos-base; nunca é o de uma pessoa real. */
export function gerarCpf(base: number[]): string {
  const d1 = digito(base, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = digito([...base, d1], [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return [...base, d1, d2].join("");
}

/** CNPJ válido gerado a partir de doze dígitos-base; nunca é o de uma empresa real. */
export function gerarCnpj(base: number[]): string {
  const d1 = digito(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = digito([...base, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return [...base, d1, d2].join("");
}
