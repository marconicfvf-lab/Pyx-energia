// Formatação única do app (pt-BR, fuso de Recife). Arquivo puro: testado com `node --test`.

const FUSO = "America/Recife";
const VAZIO = "—";

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const porcento = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });
const dia = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric" });
const hora = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });

type Data = string | Date;

function lerData(d: Data): Date | null {
  const valor = d instanceof Date ? d : new Date(d);
  return Number.isNaN(valor.getTime()) ? null : valor;
}

/** `R$ 1.234,50` (o espaço depois de `R$` é não separável). */
export function dinheiro(n: number): string {
  return moeda.format(n);
}

/** `10,5%` a partir de 10.5 (o número já em pontos percentuais). */
export function percentual(n: number): string {
  return porcento.format(n / 100);
}

/** `02/12/2026` no fuso de Recife. */
export function data(d: Data): string {
  const valor = lerData(d);
  return valor ? dia.format(valor) : VAZIO;
}

/** `02/12/2026 14:30` no fuso de Recife. */
export function dataHora(d: Data): string {
  const valor = lerData(d);
  return valor ? `${dia.format(valor)} ${hora.format(valor)}` : VAZIO;
}

/** `14:30` no fuso de Recife. */
export function horaDoDia(d: Data): string {
  const valor = lerData(d);
  return valor ? hora.format(valor) : VAZIO;
}

/** `(81) 99999-0001` para números brasileiros; o resto volta como veio. */
export function telefone(s: string): string {
  let digitos = s.replace(/\D/g, "");
  if ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith("55")) digitos = digitos.slice(2);
  if (digitos.length === 11) return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 7)}-${digitos.slice(7)}`;
  if (digitos.length === 10) return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 6)}-${digitos.slice(6)}`;
  return s;
}

function plural(n: number, singular: string, varios: string): string {
  return `há ${n} ${n === 1 ? singular : varios}`;
}

/** `há 5 dias`, `há 3 horas`, `agora há pouco`. */
export function haQuantoTempo(d: Data, agora: Date = new Date()): string {
  const valor = lerData(d);
  if (!valor) return VAZIO;
  const minutos = Math.floor((agora.getTime() - valor.getTime()) / 60_000);
  if (minutos < 1) return "agora há pouco";
  if (minutos < 60) return plural(minutos, "minuto", "minutos");
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return plural(horas, "hora", "horas");
  const dias = Math.floor(horas / 24);
  if (dias < 30) return plural(dias, "dia", "dias");
  if (dias < 365) return plural(Math.floor(dias / 30), "mês", "meses");
  return plural(Math.floor(dias / 365), "ano", "anos");
}
