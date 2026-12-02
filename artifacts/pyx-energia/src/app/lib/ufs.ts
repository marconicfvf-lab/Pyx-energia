// As 27 unidades da federação (sigla), em ordem alfabética. Constante do Brasil: sem `import` do
// cliente gerado, para valer também nos arquivos testados com `node --test`.
export const UFS = [
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO",
] as const;

export type Uf = (typeof UFS)[number];
