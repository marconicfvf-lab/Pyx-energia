// O uso de uma empresa contra os limites do plano: o texto, o tom e a barra. Limite nulo = sem
// limite. Arquivo puro (sem React): testado com `node --test`.

export interface UnidadeDeUso {
  singular: string;
  plural: string;
}

export interface LinhaDeUso {
  texto: string;
  /** Âmbar no limite ou acima dele; neutro nos demais casos. */
  tom: "neutro" | "ambar";
  /** 0 a 100, presa em 100; nulo quando não há limite (sem barra). */
  percentual: number | null;
}

function unidade(n: number, u: UnidadeDeUso): string {
  return n === 1 ? u.singular : u.plural;
}

export function usoContraLimite(u: UnidadeDeUso, usado: number, limite: number | null): LinhaDeUso {
  if (limite === null) return { texto: `${usado} ${unidade(usado, u)} · sem limite`, tom: "neutro", percentual: null };
  const noLimite = usado >= limite;
  const acima = usado > limite;
  return {
    texto: `${usado} de ${limite} ${unidade(limite, u)}${acima ? " (acima do limite)" : ""}`,
    tom: noLimite ? "ambar" : "neutro",
    percentual: limite === 0 ? 100 : Math.min(100, Math.round((usado / limite) * 100)),
  };
}
