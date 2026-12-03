interface Validador<T> {
  safeParse(valor: unknown): { success: true; data: T } | { success: false };
}

export function lerCorpo<T>(validador: Validador<T>, corpo: unknown, chaves: readonly string[]): T | null {
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) return null;
  const enviadas = Object.keys(corpo);
  if (enviadas.length === 0 || enviadas.some((chave) => !chaves.includes(chave))) return null;
  const resultado = validador.safeParse(corpo);
  return resultado.success ? resultado.data : null;
}

export function temChave(corpo: object, chave: string): boolean {
  return Object.hasOwn(corpo, chave);
}
