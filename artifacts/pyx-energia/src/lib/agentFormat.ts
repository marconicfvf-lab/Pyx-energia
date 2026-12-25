export const formatCents = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** AAAA-MM-DD ou AAAA-MM vira 15/01/2027 ou 01/2027, sem passar por fuso horário. */
export const formatDay = (day: string) => day.split("-").reverse().join("/");
