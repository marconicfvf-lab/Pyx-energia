// Vencimento da assinatura. O servidor guarda um instante (data e hora); a tela trabalha com o dia
// do calendário de Recife. A empresa grava até o FIM do dia escolhido (23:59:59 em Recife, UTC-3,
// sem horário de verão), então o dia exibido em Recife é sempre o escolhido. Ler "2026-12-31" como
// meia-noite UTC mostraria 30/12 em Recife: por isso nada aqui usa `new Date("aaaa-mm-dd")`.
// Arquivo puro (sem React): testado com `node --test`.
import { data } from "../../lib/formato.ts";

const FUSO = "America/Recife";
const DESLOCAMENTO = "-03:00";
const SETE_DIAS_MS = 7 * 86_400_000;
const ANO_MINIMO = 2000;
const ANO_MAXIMO = 2100;

const diaDeRecife = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" });

function diaExiste(a: number, m: number, d: number): boolean {
  if (a < ANO_MINIMO || a > ANO_MAXIMO) return false;
  const teste = new Date(Date.UTC(a, m - 1, d));
  return teste.getUTCFullYear() === a && teste.getUTCMonth() === m - 1 && teste.getUTCDate() === d;
}

const dois = (n: number) => String(n).padStart(2, "0");

/** Lê `dd/mm/aaaa` (digitado) ou `aaaa-mm-dd` (campo de data) e devolve o dia como `aaaa-mm-dd`. */
export function lerDataDigitada(texto: string): { dia: string } | { erro: string } {
  const t = texto.trim();
  if (t === "") return { erro: "Informe a data do vencimento." };
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const partes = br ? [Number(br[3]), Number(br[2]), Number(br[1])] : iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : null;
  if (!partes) return { erro: "Use o formato dd/mm/aaaa, por exemplo 31/12/2026." };
  const [a, m, d] = partes;
  if (!diaExiste(a, m, d)) return { erro: `Essa data não existe no calendário (use anos de ${ANO_MINIMO} a ${ANO_MAXIMO}).` };
  return { dia: `${a}-${dois(m)}-${dois(d)}` };
}

/** O instante (ISO, UTC) do fim do dia `aaaa-mm-dd` em Recife: é o que vai para a API. */
export function vencimentoDoDia(dia: string): string {
  return new Date(`${dia}T23:59:59${DESLOCAMENTO}`).toISOString();
}

/** O dia `aaaa-mm-dd` de Recife em que cai o instante (para preencher o campo de data). */
export function diaDoVencimento(iso: string): string {
  return diaDeRecife.format(new Date(iso));
}

export interface SituacaoDoVencimento {
  tipo: "sem" | "em_dia" | "em_breve" | "vencida";
  texto: string;
  tom: "neutro" | "verde" | "ambar" | "vermelho";
}

export function situacaoDoVencimento(iso: string | null, agora: Date): SituacaoDoVencimento {
  if (iso === null) return { tipo: "sem", texto: "Sem vencimento", tom: "neutro" };
  const fim = new Date(iso).getTime();
  if (fim < agora.getTime()) return { tipo: "vencida", texto: `Venceu em ${data(iso)} · só leitura`, tom: "vermelho" };
  if (fim - agora.getTime() <= SETE_DIAS_MS) return { tipo: "em_breve", texto: `Vence em ${data(iso)}`, tom: "ambar" };
  return { tipo: "em_dia", texto: `Vence em ${data(iso)}`, tom: "verde" };
}
