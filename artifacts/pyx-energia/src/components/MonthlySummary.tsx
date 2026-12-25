import { CheckCheck } from "lucide-react";
import { formatCurrency } from "@/lib/pricing";
import { monthlySummaryExample } from "@/lib/monthly-summary";

const summary = monthlySummaryExample();

const LINES = [
  { label: "Sem a PYX, você pagaria", value: formatCurrency(summary.bill) },
  { label: "Conta da distribuidora", value: formatCurrency(summary.distributor) },
  { label: "Fatura da PYX", value: formatCurrency(summary.pyx) },
  { label: "Total com a PYX", value: formatCurrency(summary.total) },
];

const ITEMS = [
  { title: "A economia do mês em reais", desc: "Quanto você pagaria sem a PYX e quanto pagou, somando as duas faturas." },
  { title: "A energia abatida", desc: "Quantos kWh da usina solar entraram na sua conta." },
  { title: "O total acumulado", desc: "Quanto você já economizou desde que entrou." },
];

/** Resumo mensal de economia. Em preparação: manter o "Em breve" até o envio funcionar. */
export function MonthlySummary() {
  return (
    <section id="resumo-mensal" className="relative py-24 md:py-32 scroll-mt-20">
      <div className="container mx-auto px-4 md:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-14 items-center">
          <div>
            <p className="mb-5 inline-flex rounded-full border border-accent/40 bg-accent/10 px-4 py-1.5 text-sm font-medium text-accent">
              Em breve para clientes PYX, sem custo
            </p>
            <h2 className="text-4xl md:text-6xl font-display font-light tracking-tight mb-6">
              Todo mês, sua economia <span className="text-primary text-glow font-normal">em reais</span>
            </h2>
            <p className="text-lg text-muted-foreground mb-10">
              Estamos preparando um resumo mensal pelo WhatsApp, para você conferir o desconto sem precisar fazer conta.
            </p>
            <dl className="space-y-6">
              {ITEMS.map((item) => (
                <div key={item.title}>
                  <dt className="font-display text-xl mb-1">{item.title}</dt>
                  <dd className="text-muted-foreground">{item.desc}</dd>
                </div>
              ))}
            </dl>
          </div>

          <figure className="mx-auto w-full max-w-md">
            <div className="glass rounded-3xl p-6 md:p-8">
              <p className="mb-5 font-medium">Seu resumo PYX do mês</p>
              <dl className="space-y-3 text-sm">
                {LINES.map((line) => (
                  <div key={line.label} className="flex items-baseline justify-between gap-4">
                    <dt className="text-muted-foreground">{line.label}</dt>
                    <dd className="font-medium tabular-nums">{line.value}</dd>
                  </div>
                ))}
              </dl>
              <div className="my-6 border-t border-white/10 pt-6">
                <p className="text-sm text-muted-foreground">Você economizou</p>
                <p className="text-5xl font-display font-medium text-primary tabular-nums">{formatCurrency(summary.saved)}</p>
              </div>
              <p className="text-sm text-muted-foreground">
                Energia abatida: {summary.creditKwh} kWh. Em {summary.months} meses, você já economizou {formatCurrency(summary.accumulated)}.
              </p>
              <CheckCheck aria-hidden="true" className="ml-auto mt-3 h-4 w-4 text-primary" />
            </div>
            <figcaption className="mt-4 text-center text-sm text-muted-foreground">
              Exemplo ilustrativo: conta de {formatCurrency(summary.bill)} em Pernambuco, ligação trifásica, desconto de 20% sobre a parte compensável.
            </figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}
