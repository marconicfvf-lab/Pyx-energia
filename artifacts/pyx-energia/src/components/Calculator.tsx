import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ArrowRight, Info, CheckCircle2 } from "lucide-react";
import { trackLead, withAttribution } from "@/lib/tracking";
import { openWhatsApp } from "@/lib/whatsapp";
import { BrazilState, useCreateLead } from "@workspace/api-client-react";
import { COVERED_STATES, COVERAGE_SUMMARY, isCoveredState } from "@/lib/public-offer";
import {
  ConnectionType,
  DEFAULT_CONNECTION,
  formatCurrency,
  MIN_BILL,
  BA_MIN_KWH,
  minBillForState,
  MINIMUM_KWH_BY_CONNECTION,
  parseBillInput,
  quoteSavings,
} from "@/lib/pricing";

const SLIDER_MIN = MIN_BILL;

const STATE_INFO: Record<string, { label: string; distributors: string[] }> = {
  PE: { label: "Pernambuco", distributors: ["Neoenergia Pernambuco (CELPE)"] },
  AL: { label: "Alagoas", distributors: ["Equatorial Alagoas"] },
  BA: { label: "Bahia", distributors: ["Neoenergia Coelba"] },
  CE: { label: "Ceará", distributors: ["Enel Ceará"] },
  RN: { label: "Rio Grande do Norte", distributors: ["Neoenergia Cosern"] },
  PI: { label: "Piauí", distributors: ["Equatorial Piauí"] },
  PA: { label: "Pará", distributors: ["Equatorial Pará"] },
};

const SLIDER_MAX = 20000;

const CONNECTION_OPTIONS: { value: ConnectionType; label: string }[] = [
  { value: "monofasica", label: "Monofásica" },
  { value: "bifasica", label: "Bifásica" },
  { value: "trifasica", label: "Trifásica" },
];

export function Calculator() {
  const [bill, setBill] = useState(2500);
  const [billFocused, setBillFocused] = useState(false);
  const [connection, setConnection] = useState<ConnectionType>(DEFAULT_CONNECTION);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [customerType, setCustomerType] = useState<"CPF" | "CNPJ">("CPF");
  const [cpfCnpj, setCpfCnpj] = useState("");
  const [state, setState] = useState<BrazilState>("PE");
  const [city, setCity] = useState("");
  const [distributor, setDistributor] = useState(STATE_INFO.PE.distributors[0]);
  const [customDistributor, setCustomDistributor] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [formError, setFormError] = useState("");
  const createLead = useCreateLead();

  // Monthly and annual come from the same quote and update in the same render.
  // A deferred counter on only the monthly figure restarts on every keystroke
  // and can show a few hundred reais while the year total is already final.
  const stateInfo = STATE_INFO[state] ?? STATE_INFO.PE;
  const selectState = (uf: BrazilState) => {
    if (uf === state) return;
    setState(uf);
    const dists = STATE_INFO[uf]?.distributors ?? [];
    if (!dists.includes(distributor)) setDistributor(dists[0] ?? "");
  };
  const quote = quoteSavings(bill, connection, state);
  const discountPercent = quote.discountPercent;
  const stateMinBill = minBillForState(state);
  const belowStateMin = state === "BA" && bill > 0 && bill < stateMinBill;
  const compensatedEnergy = quote.compensatedEnergy;
  const minimumCharge = quote.minimumCharge;
  const estimatedSavings = quote.monthly;
  const yearlySavings = quote.annual;
  const yearlyKwh = Math.round((compensatedEnergy / quote.tariff) * 12);
  const co2KgYear = Math.round(yearlyKwh * 0.0354);
  const treesPerYear = Math.max(1, Math.round(co2KgYear / 63));

  const handleWhatsApp = () => {
    setFormError("");
    if (!name.trim() || !phone.trim() || !cpfCnpj.trim() || !city.trim()) {
      setFormError("Preencha seus dados para receber a simulação pelo WhatsApp.");
      return;
    }
    if (distributor === "__outra__" && !customDistributor.trim()) {
      setFormError("Digite o nome da sua distribuidora.");
      return;
    }
    if (!isCoveredState(state)) {
      setFormError(`A PYX atende ${COVERAGE_SUMMARY}.`);
      return;
    }
    if (belowStateMin) {
      setFormError(`${stateInfo.label}: a assinatura vale para contas a partir de ${BA_MIN_KWH.toLocaleString("pt-BR")} kWh por mês (cerca de ${formatCurrency(stateMinBill)}).`);
      return;
    }
    if (!consentAccepted) {
      setFormError("É necessário aceitar o uso dos dados para continuar.");
      return;
    }
    const text = `Olá! Minha conta de luz é de aproximadamente ${formatCurrency(bill)} por mês e quero o desconto de ${discountPercent}%. Gostaria de saber como a PYX pode me ajudar a economizar até ${formatCurrency(estimatedSavings)} mensais.`;
    createLead.mutate(
      {
        data: {
          name: name.trim(),
          phone: phone.trim(),
          customerType,
          cpfCnpj: cpfCnpj.trim(),
          state,
          city: city.trim(),
          distributor: distributor === "__outra__" ? customDistributor.trim() || "Outra" : distributor,
          averageBill: bill,
          estimatedMonthlySavings: estimatedSavings,
          estimatedAnnualSavings: yearlySavings,
          source: withAttribution("calculator"),
          consentAccepted: true,
          consentText:
            "Autorizo a PYX Energia a tratar meus dados para contato comercial e simulação de economia, conforme a LGPD.",
        },
      },
      {
        onSuccess: () => {
          trackLead("calculator", bill);
          openWhatsApp("calculator", text);
        },
        onError: () => setFormError("Não foi possível registrar seus dados. Tente novamente."),
      },
    );
  };

  return (
    <div className="glass glow-ring rounded-[2rem] p-6 md:p-10 max-w-2xl mx-auto relative overflow-hidden">
      {/* Decorative background element */}
      <div className="absolute top-0 right-0 w-64 h-64 bg-primary/15 rounded-full blur-3xl -mr-20 -mt-20 pointer-events-none"></div>

      <div className="relative z-10">

          <div className="mb-6">
            <p className="text-sm font-medium text-foreground mb-2">Seu estado</p>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Estado">
              {COVERED_STATES.map((uf) => (
                <button
                  key={uf}
                  type="button"
                  role="tab"
                  aria-selected={state === uf}
                  title={STATE_INFO[uf]?.label}
                  onClick={() => selectState(uf as BrazilState)}
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                    event.preventDefault();
                    const idx = COVERED_STATES.indexOf(uf);
                    const next = event.key === "ArrowRight" ? idx + 1 : idx - 1;
                    const target = COVERED_STATES[(next + COVERED_STATES.length) % COVERED_STATES.length];
                    selectState(target as BrazilState);
                    document.getElementById("state-tab-" + target)?.focus();
                  }}
                  id={"state-tab-" + uf}
                  className={
                    state === uf
                      ? "h-9 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground"
                      : "h-9 rounded-full border border-white/10 bg-background/60 px-3.5 text-xs text-muted-foreground hover:border-primary/40 hover:text-foreground"
                  }
                >
                  {uf}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">{stateInfo.label}</p>
          </div>

        <h3 className="text-2xl md:text-3xl font-display font-normal text-foreground mb-2">
          Simule sua economia
        </h3>
        <p className="text-muted-foreground mb-8">
          Descubra quanto você pode economizar todos os meses.
        </p>

        <div className="mb-10">
          <div className="flex justify-between items-end mb-4 gap-4">
            <label htmlFor="calculator-bill" className="text-sm font-medium text-foreground">
              Qual o valor médio da sua conta de luz?
            </label>
            <span className="flex items-baseline gap-1 text-2xl font-display font-medium text-primary text-glow">
              <span className="text-base">R$</span>
              <input
                id="calculator-bill"
                inputMode="numeric"
                autoComplete="off"
                value={
                  billFocused
                    ? bill ? String(bill) : ""
                    : new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(bill)
                }
                onFocus={() => setBillFocused(true)}
                onBlur={() => {
                  setBillFocused(false);
                  if (bill < SLIDER_MIN) setBill(SLIDER_MIN);
                }}
                onChange={(event) => setBill(parseBillInput(event.target.value))}
                className="w-36 bg-transparent text-right outline-none border-b border-transparent focus:border-primary/50"
              />
            </span>
          </div>
          <Slider
            max={SLIDER_MAX}
            min={SLIDER_MIN}
            step={100}
            value={[Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, Math.round((bill || SLIDER_MIN) / 100) * 100))]}
            onValueChange={(val) => setBill(val[0] ?? SLIDER_MIN)}
            aria-label="Ajustar o valor médio da conta de luz"
            className="my-6"
          />
          <div className="flex justify-between text-xs text-muted-foreground mt-2">
            <span>R$ 500</span>
            <span>R$ 20.000+</span>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <label htmlFor="calculator-connection" className="text-sm font-medium text-foreground">
              Tipo de ligação
            </label>
            <select
              id="calculator-connection"
              value={connection}
              onChange={(event) => setConnection(event.target.value as ConnectionType)}
              className="h-10 rounded-xl border border-white/10 bg-background/60 px-3 text-sm text-foreground"
            >
              {CONNECTION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <dl className="mt-4 space-y-1.5 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">
                Taxa mínima ({MINIMUM_KWH_BY_CONNECTION[connection]} kWh, fora da base)
              </dt>
              <dd className="text-foreground">{formatCurrency(minimumCharge)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Iluminação pública (não compensável)</dt>
              <dd className="text-foreground">{formatCurrency(bill * 0.08)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Energia compensada estimada</dt>
              <dd className="text-foreground">{formatCurrency(compensatedEnergy)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-foreground">Desconto sobre a energia compensada</dt>
              <dd className="font-semibold text-primary">{discountPercent}%</dd>
            </div>
          </dl>
          {belowStateMin && (
            <p className="mt-3 text-xs text-muted-foreground">
              Na Bahia, a assinatura vale para contas a partir de {BA_MIN_KWH.toLocaleString("pt-BR")} kWh por mês (cerca de {formatCurrency(stateMinBill)}).
            </p>
          )}
        </div>

        <div className="bg-background/60 rounded-2xl p-6 border border-primary/20 mb-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <p className="text-sm text-muted-foreground flex items-center gap-1.5 mb-1">
                Economia mensal estimada
                <Info className="w-3.5 h-3.5" />
              </p>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl md:text-4xl font-display font-medium text-primary text-glow">
                  {formatCurrency(estimatedSavings)}
                </span>
              </div>
            </div>
            
            <div className="md:border-l md:border-primary/10 md:pl-6">
              <p className="text-sm text-muted-foreground flex items-center gap-1.5 mb-1">
                Economia em 1 ano
              </p>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-display font-medium text-secondary">
                  {formatCurrency(yearlySavings)}
                </span>
              </div>
            </div>
          </div>
          <p className="mt-4 text-sm text-muted-foreground border-t border-primary/10 pt-3">
            Cerca de <span className="text-foreground font-medium">{co2KgYear} kg de CO₂</span> neutralizados por ano — equivalente ao plantio de <span className="text-foreground font-medium">{treesPerYear} {treesPerYear === 1 ? "árvore" : "árvores"}</span>.
          </p>
        </div>

        <div className="space-y-3 mb-8">
          <div className="flex items-center gap-2 text-sm text-foreground">
            <CheckCircle2 className="w-5 h-5 text-primary shrink-0" />
            <span>Sem investimento inicial ou custo de adesão</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-foreground">
            <CheckCircle2 className="w-5 h-5 text-primary shrink-0" />
            <span>Sem instalação de placas ou obras no imóvel</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-foreground">
            <CheckCircle2 className="w-5 h-5 text-primary shrink-0" />
            <span>Energia 100% limpa, gerada por usinas solares parceiras, injetada na rede da sua distribuidora</span>
          </div>
        </div>

        <div className="space-y-4 mb-8">
          <p className="text-sm font-semibold text-foreground">Como podemos enviar sua simulação?</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Nome completo"
              aria-label="Nome completo"
              className="h-11 rounded-xl border border-white/10 bg-background/60 placeholder:text-muted-foreground px-3 text-sm text-foreground outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/30"
            />
            <input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="WhatsApp (DDD + número)"
              aria-label="WhatsApp"
              inputMode="tel"
              className="h-11 rounded-xl border border-white/10 bg-background/60 placeholder:text-muted-foreground px-3 text-sm text-foreground outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/30"
            />
            <div className="flex gap-2">
              <select
                value={customerType}
                onChange={(event) => setCustomerType(event.target.value as "CPF" | "CNPJ")}
                aria-label="Tipo de cliente"
                className="h-11 rounded-xl border border-white/10 bg-background/60 placeholder:text-muted-foreground px-2 text-sm text-foreground"
              >
                <option value="CPF">CPF</option>
                <option value="CNPJ">CNPJ</option>
              </select>
              <input
                value={cpfCnpj}
                onChange={(event) => setCpfCnpj(event.target.value)}
                placeholder={customerType}
                aria-label={customerType}
                className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-background/60 placeholder:text-muted-foreground px-3 text-sm text-foreground outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/30"
              />
            </div>
            <div className="flex gap-2">
              <input
                value={city}
                onChange={(event) => setCity(event.target.value)}
                placeholder="Cidade"
                aria-label="Cidade"
                className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-background/60 placeholder:text-muted-foreground px-3 text-sm text-foreground outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/30"
              />
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground md:col-span-2">
              {`Cobertura atual: ${COVERAGE_SUMMARY}.`}
            </p>
          </div>
          <div>
            <label htmlFor="calculator-distributor" className="mb-1 block text-xs text-muted-foreground">
              Distribuidora do seu estado{stateInfo.distributors.length === 1 ? " (única atendida)" : ""}
            </label>
            <select
              id="calculator-distributor"
              value={distributor}
              onChange={(event) => setDistributor(event.target.value)}
              aria-label="Distribuidora"
              className="h-11 w-full rounded-xl border border-white/10 bg-background/60 px-3 text-sm text-foreground"
            >
              {stateInfo.distributors.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
              <option value="__outra__">Outra distribuidora</option>
            </select>
            {distributor === "__outra__" ? (
              <input
                value={customDistributor}
                onChange={(event) => setCustomDistributor(event.target.value)}
                placeholder="Qual distribuidora?"
                aria-label="Outra distribuidora"
                className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-background/60 placeholder:text-muted-foreground px-3 text-sm text-foreground outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/30"
              />
            ) : null}
          </div>
          <label className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <input
              type="checkbox"
              checked={consentAccepted}
              onChange={(event) => setConsentAccepted(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-primary"
            />
            <span>
              Autorizo a PYX Energia a tratar meus dados para contato comercial e
              simulação de economia, conforme a LGPD.
            </span>
          </label>
          {formError && <p className="text-sm font-medium text-destructive">{formError}</p>}
        </div>

        <Button onClick={handleWhatsApp} disabled={createLead.isPending} size="lg" className="w-full gap-2 text-lg h-14 rounded-full glow-button">
          {createLead.isPending ? "Registrando..." : "Quero economizar agora"}
          <ArrowRight className="w-5 h-5" />
        </Button>
        <p className="text-center text-xs text-muted-foreground mt-4">
          *Estimativas para contas de baixa tensão: o desconto depende do valor da conta — 20% para contas a partir de R$ 450 e até 10.000 kWh/mês, em todos os estados; em Pernambuco, Ceará e Bahia, 30% de 10.000 a 20.000 kWh/mês e 32% acima de 20.000 kWh/mês (na Bahia, só a partir de 1.000 kWh/mês; no Ceará, 25% de 5.000 a 10.000 kWh/mês) — aplicado sobre a tarifa compensável, com contrato de 2 anos. Ficam de fora do desconto a taxa mínima de disponibilidade e a iluminação pública, que seguem na fatura da distribuidora. Onde a usina parceira passa de 1 MW, o ICMS da energia compensada aparece separado na fatura. Funcionários e clientes de empresas parceiras entram a partir de R$ 350, com 15%. Valores estimados com a tarifa comercial de cada estado (R$ 0,93 a R$ 1,38/kWh com impostos); a proposta final dependerá da análise da sua fatura.</p>
      </div>
    </div>
  );
}
