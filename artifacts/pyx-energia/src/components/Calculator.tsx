import { useState } from "react";
import { Button } from "@/components/ui/button";
import { BillUpload } from "@/components/BillUpload";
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
  isOnHold,
  MIN_BILL,
  BA_MIN_KWH,
  minBillForState,
  MINIMUM_KWH_BY_CONNECTION,
  parseBillInput,
  quoteSavings,
} from "@/lib/pricing";

const SLIDER_MIN = MIN_BILL;

// Cada estado atendido tem uma única distribuidora: ela é inferida do estado
// escolhido e enviada no lead, sem perguntar ao cliente.
const STATE_INFO: Record<string, { label: string; distributor: string }> = {
  PE: { label: "Pernambuco", distributor: "Neoenergia Pernambuco (CELPE)" },
  AL: { label: "Alagoas", distributor: "Equatorial Alagoas" },
  BA: { label: "Bahia", distributor: "Neoenergia Coelba" },
  CE: { label: "Ceará", distributor: "Enel Ceará" },
  GO: { label: "Goiás", distributor: "Equatorial Goiás" },
  RN: { label: "Rio Grande do Norte", distributor: "Neoenergia Cosern" },
  PI: { label: "Piauí", distributor: "Equatorial Piauí" },
  PA: { label: "Pará", distributor: "Equatorial Pará" },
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
  const [state, setState] = useState<BrazilState>("PE");
  const [city, setCity] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [billFile, setBillFile] = useState<File | null>(null);
  const [formError, setFormError] = useState("");
  // keepalive: o registro segue mesmo quando o WhatsApp abre e o app troca de tela.
  const createLead = useCreateLead({ request: { keepalive: true } });

  // Monthly and annual come from the same quote and update in the same render.
  // A deferred counter on only the monthly figure restarts on every keystroke
  // and can show a few hundred reais while the year total is already final.
  const stateInfo = STATE_INFO[state] ?? STATE_INFO.PE;
  const selectState = (uf: BrazilState) => {
    if (uf === state) return;
    setState(uf);
  };
  const quote = quoteSavings(bill, connection, state);
  const discountPercent = quote.discountPercent;
  const stateMinBill = minBillForState(state);
  const onHold = isOnHold(state);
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
    if (name.trim().length < 2 || city.trim().length < 2) {
      setFormError("Preencha nome e cidade para continuar.");
      return;
    }
    const phoneDigits = phone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
    if (phoneDigits.length < 10 || phoneDigits.length > 11 || Number(phoneDigits.slice(0, 2)) < 11) {
      setFormError("Confira o WhatsApp: informe DDD + número, ex.: (81) 99999-9999.");
      return;
    }
    if (!isCoveredState(state)) {
      setFormError(`A PYX atende ${COVERAGE_SUMMARY}.`);
      return;
    }
    if (belowStateMin) {
      setFormError(`${stateInfo.label}: o atendimento é somente via parceiro Altis, para contas a partir de ${BA_MIN_KWH.toLocaleString("pt-BR")} kWh por mês (cerca de ${formatCurrency(stateMinBill)}). Abaixo disso não há oferta.`);
      return;
    }
    if (!consentAccepted) {
      setFormError("É necessário aceitar o uso dos dados para continuar.");
      return;
    }
    const text = onHold
      ? `Olá! Sou ${name.trim()}, de ${city.trim()}/${state}. Meu WhatsApp é ${phone.trim()}. Quero saber quando a PYX começar a atender o ${stateInfo.label}.`
      : `Olá! Sou ${name.trim()}, de ${city.trim()}/${state}. Meu WhatsApp é ${phone.trim()}. Minha conta de luz é de aproximadamente ${formatCurrency(bill)} por mês e a simulação mostrou uma economia de cerca de ${formatCurrency(estimatedSavings)} por mês (${discountPercent}% sobre a parte compensável). Quero saber como a PYX pode me ajudar. Sei que para a proposta preciso enviar aqui a foto/PDF da minha última conta de luz.`;
    createLead.mutate(
      {
        data: {
          name: name.trim(),
          phone: phone.trim(),
          state,
          city: city.trim(),
          distributor: stateInfo.distributor,
          averageBill: onHold ? 0 : bill,
          estimatedMonthlySavings: onHold ? 0 : estimatedSavings,
          estimatedAnnualSavings: onHold ? 0 : yearlySavings,
          source: withAttribution("calculator"),
          consentAccepted: true,
          consentText:
            "Autorizo a PYX Energia a tratar meus dados para contato comercial e simulação de economia, conforme a LGPD.",
        },
      },
      {
        // O registro no CRM é em segundo plano: se a API demorar ou falhar,
        // o cliente (com os dados e a conta na mão) não fica travado — os
        // dados vão também no texto do WhatsApp.
        onError: (error) => console.error("Falha ao registrar lead do simulador", error),
      },
    );
    trackLead("calculator", onHold ? 0 : bill);
    // Abrir no clique (gesto do usuário): abrir depois da resposta da API
    // é bloqueado como pop-up no celular.
    openWhatsApp("calculator", text);
  };

  return (
    <div className="glass glow-ring rounded-[2rem] p-6 md:p-10 w-full relative overflow-hidden">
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
          {onHold ? `${stateInfo.label} em breve` : "Simule sua economia"}
        </h3>
        <p className="text-muted-foreground mb-8">
          {onHold
            ? "A PYX ainda não atende o seu estado. Deixe seu contato e avisamos quando começar."
            : "Descubra quanto você pode economizar todos os meses."}
        </p>

        {!onHold && (
        <>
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
            min={stateMinBill}
            step={100}
            value={[Math.min(SLIDER_MAX, Math.max(stateMinBill, Math.round((bill || stateMinBill) / 100) * 100))]}
            onValueChange={(val) => setBill(val[0] ?? stateMinBill)}
            aria-label="Ajustar o valor médio da conta de luz"
            className="my-6"
          />
          <div className="flex justify-between text-xs text-muted-foreground mt-2">
            <span>{formatCurrency(stateMinBill)}</span>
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
            {quote.retainedIcms > 0 && (
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">ICMS da energia compensada (fica na fatura)</dt>
                <dd className="text-foreground">{formatCurrency(quote.retainedIcms)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Energia compensável estimada</dt>
              <dd className="text-foreground">{formatCurrency(compensatedEnergy - quote.retainedIcms)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-foreground">Desconto sobre a energia compensável</dt>
              <dd className="font-semibold text-primary">{discountPercent}%</dd>
            </div>
          </dl>
          {belowStateMin && (
            <p className="mt-3 text-xs text-muted-foreground">
              Na Bahia, o atendimento é somente via parceiro Altis, para contas a partir de {BA_MIN_KWH.toLocaleString("pt-BR")} kWh por mês (cerca de {formatCurrency(stateMinBill)}). Abaixo disso não há oferta.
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

        </>
        )}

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
          <p className="text-sm font-semibold text-foreground">{onHold ? "Como podemos avisar você?" : "Como podemos enviar sua simulação?"}</p>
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
          {!onHold && <BillUpload onChange={setBillFile} />}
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

        <Button onClick={handleWhatsApp} size="lg" className="w-full gap-2 text-lg h-14 rounded-full glow-button">
          {onHold ? "Quero receber o aviso" : "Quero economizar agora"}
          <ArrowRight className="w-5 h-5" />
        </Button>
        {!onHold && (
          <p className="text-center text-xs text-muted-foreground mt-4">
            *Estimativas para contas de baixa tensão: para contas a partir de 1.000 kWh/mês, 20% até 10.000 kWh/mês em Pernambuco e na Bahia; no Ceará, 20% até 5.000 kWh/mês e 25% de 5.000 a 10.000 kWh/mês; em Alagoas, Pará e Rio Grande do Norte, 15% abaixo de 10.000 kWh/mês e 20% a partir daí; em Goiás, 20% a partir de R$ 450, também acima de 10.000 kWh/mês (sem as faixas de 30% e 32%); em Pernambuco, Ceará e Bahia, 30% de 10.000 a 20.000 kWh/mês e 32% acima de 20.000 kWh/mês. Na Bahia, o atendimento é somente via parceiro Altis e apenas a partir de 1.000 kWh/mês — abaixo disso não há oferta. Desconto aplicado sobre a tarifa compensável, com contrato de 1 ano, cancelável com aviso de 90 dias e sem multa. Ficam de fora do desconto a taxa mínima de disponibilidade e a iluminação pública, que seguem na fatura da distribuidora. Onde a usina parceira passa de 1 MW, o ICMS da energia compensada aparece separado na fatura. Fora da Bahia, contas abaixo de 1.000 kWh/mês são simuladas com 15% — em Goiás, 20% a partir de R$ 450. Em condições especiais, o desconto pode chegar a até 35%, conforme análise da fatura e condições da proposta. Valores estimados com a tarifa comercial de cada estado (R$ 0,93 a R$ 1,38/kWh com impostos); a proposta final dependerá da análise da sua fatura.</p>
        )}
      </div>
    </div>
  );
}
