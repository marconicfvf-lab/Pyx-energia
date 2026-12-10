import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  Briefcase,
  Building2,
  CheckCircle2,
  Gift,
  MessageCircle,
  Zap,
} from "lucide-react";
import { BrazilState, useCreateLead } from "@workspace/api-client-react";
import { Footer } from "@/components/Footer";
import { BrandLogo } from "@/components/BrandLogo";
import { COVERED_STATES, COVERAGE_SUMMARY, isCoveredState } from "@/lib/public-offer";
import { pages, usePageMeta } from "@/lib/seo";
import { trackPartnerSignup, trackWhatsAppClick, withAttribution } from "@/lib/tracking";
import { whatsappUrl } from "@/lib/whatsapp";
import { PARTNER_PROGRAMS, PARTNER_RULES, type PartnerProgram } from "@/lib/partners";

const WHATSAPP_MESSAGE = "Olá! Quero saber mais sobre o Programa de Parceiros da PYX.";
const CONSENT_TEXT =
  "Autorizo a PYX Energia a tratar meus dados para contato sobre o Programa de Parceiros, conforme a LGPD.";
const AGENT_ROLES = [
  "Corretor ou representante comercial",
  "Contador ou escritório contábil",
  "Eletricista ou integrador solar",
  "Consultor ou revendedor",
  "Outro",
];
const ICONS: Record<PartnerProgram, typeof Gift> = {
  indique: Gift,
  agente: Briefcase,
  beneficios: Building2,
};

const inputClass =
  "h-11 w-full rounded-xl border border-white/10 bg-background/60 px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50 focus:ring-2 focus:ring-primary/30";

function getInitialProgram(): PartnerProgram {
  if (typeof window === "undefined") return "agente";
  const requested = new URLSearchParams(window.location.search).get("tipo");
  return PARTNER_PROGRAMS.some((program) => program.id === requested)
    ? (requested as PartnerProgram)
    : "agente";
}

export default function Parceiros() {
  usePageMeta(pages.parceiros);
  const createLead = useCreateLead();
  const [program, setProgram] = useState<PartnerProgram>(getInitialProgram);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [organization, setOrganization] = useState("");
  const [role, setRole] = useState("");
  const [people, setPeople] = useState("");
  const [state, setState] = useState<BrazilState>("PE");
  const [city, setCity] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [formError, setFormError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const selected = PARTNER_PROGRAMS.find((item) => item.id === program) ?? PARTNER_PROGRAMS[1];

  const chooseAndScroll = (value: PartnerProgram) => {
    setProgram(value);
    document.getElementById("cadastro")?.scrollIntoView({ behavior: "smooth" });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");

    if (!name.trim() || !phone.trim() || !city.trim()) {
      setFormError("Preencha nome, WhatsApp e cidade.");
      return;
    }
    if (program === "beneficios" && !organization.trim()) {
      setFormError("Informe o nome da empresa ou entidade.");
      return;
    }
    if (program === "agente" && !role) {
      setFormError("Conte como você atua.");
      return;
    }
    const parsedPeople = people.trim() ? Number(people) : undefined;
    if (parsedPeople !== undefined && (!Number.isInteger(parsedPeople) || parsedPeople < 1)) {
      setFormError("Informe um número inteiro de pessoas, a partir de 1.");
      return;
    }
    if (!isCoveredState(state)) {
      setFormError(`O programa vale para ${COVERAGE_SUMMARY}.`);
      return;
    }
    if (!consentAccepted) {
      setFormError("É necessário aceitar o uso dos dados para continuar.");
      return;
    }

    createLead.mutate(
      {
        data: {
          name: name.trim(),
          phone: phone.trim(),
          customerType: program === "beneficios" ? "CNPJ" : "CPF",
          ...(organization.trim() ? { company: organization.trim() } : {}),
          jobTitle: program === "agente" ? `Agente PYX: ${role}` : selected.title,
          segment: "outro",
          ...(program === "beneficios" && parsedPeople !== undefined ? { unitCount: parsedPeople } : {}),
          state,
          city: city.trim(),
          averageBill: 0,
          estimatedMonthlySavings: 0,
          estimatedAnnualSavings: 0,
          source: withAttribution(`parceiros:${program}`),
          consentAccepted: true,
          consentText: CONSENT_TEXT,
        },
      },
      {
        onSuccess: () => {
          trackPartnerSignup(program);
          setSubmitted(true);
        },
        onError: () => setFormError("Não foi possível registrar seus dados. Tente novamente ou escreva para comercial@pyxenergia.com."),
      },
    );
  };

  return (
    <div className="pyx-landing flex min-h-screen flex-col bg-background font-sans text-foreground">
      <header className="border-b border-white/10 bg-black/40">
        <div className="container mx-auto flex items-center justify-between px-4 py-4 md:px-6">
          <a href="/" aria-label="PYX Energia — página inicial">
            <BrandLogo height={48} priority className="h-12 w-auto" />
          </a>
          <a
            href={whatsappUrl(WHATSAPP_MESSAGE)}
            onClick={() => trackWhatsAppClick("parceiros")}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-10 items-center gap-2 rounded-full border border-primary/30 px-4 text-sm font-medium text-foreground transition-colors hover:bg-primary/10"
          >
            <MessageCircle className="h-4 w-4 text-primary" />
            Falar no WhatsApp
          </a>
        </div>
      </header>

      <main className="flex-1">
        <section className="relative overflow-hidden py-20 md:py-28">
          <div className="container relative mx-auto px-4 md:px-6">
            <div className="max-w-4xl">
              <p className="mb-5 inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.3em] text-primary">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                Programa de Parceiros PYX
              </p>
              <h1 className="mb-6 font-display text-4xl font-light tracking-tight md:text-6xl">
                Indique energia mais barata e{" "}
                <span className="text-primary text-glow">ganhe todo mês</span> com a PYX.
              </h1>
              <p className="max-w-3xl text-lg leading-relaxed text-muted-foreground md:text-xl">
                Quem traz um cliente ganha enquanto ele economiza. Sem taxa de adesão, sem meta e
                sem exclusividade: a PYX faz a análise da conta, a proposta e todo o atendimento.
              </p>
              <div className="mt-9 flex flex-col gap-3 sm:flex-row">
                <a
                  href="#cadastro"
                  className="glow-button inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-7 font-medium text-primary-foreground"
                >
                  Quero ser parceiro <ArrowRight className="h-4 w-4" />
                </a>
                <a
                  href="#programas"
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-white/15 px-7 font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5"
                >
                  Ver os programas
                </a>
              </div>
            </div>
          </div>
        </section>

        <section id="programas" className="relative py-20 scroll-mt-20 md:py-24">
          <div className="container mx-auto px-4 md:px-6">
            <div className="mb-10 max-w-3xl">
              <p className="mb-4 text-xs font-medium uppercase tracking-[0.3em] text-primary">
                Três formas de ganhar
              </p>
              <h2 className="font-display text-3xl font-light tracking-tight md:text-5xl">
                Escolha o programa que combina com você
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              {PARTNER_PROGRAMS.map((item) => {
                const Icon = ICONS[item.id];
                return (
                  <article key={item.id} className="top-line glass flex flex-col rounded-3xl p-7 md:p-8">
                    <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
                      <Icon className="h-6 w-6" />
                    </div>
                    <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
                      {item.audience}
                    </p>
                    <h3 className="mb-3 mt-2 font-display text-2xl">{item.title}</h3>
                    <p className="font-display text-3xl text-primary">{item.headline}</p>
                    <p className="mt-2 text-sm text-muted-foreground">{item.headlineNote}</p>
                    <ul className="mb-6 mt-6 space-y-3">
                      {item.points.map((point) => (
                        <li key={point} className="flex items-start gap-3 text-sm leading-relaxed">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                    {item.example && (
                      <p className="mb-6 rounded-2xl border border-white/10 bg-white/[0.02] p-4 text-sm leading-relaxed text-muted-foreground">
                        {item.example}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => chooseAndScroll(item.id)}
                      className="mt-auto inline-flex items-center gap-2 text-sm font-semibold text-primary hover:text-primary/80"
                    >
                      {item.cta} <ArrowRight className="h-4 w-4" />
                    </button>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section className="relative py-20 md:py-24">
          <div className="container mx-auto px-4 md:px-6">
            <div className="mb-10 max-w-3xl">
              <p className="mb-4 text-xs font-medium uppercase tracking-[0.3em] text-primary">
                Regras do programa
              </p>
              <h2 className="font-display text-3xl font-light tracking-tight md:text-5xl">
                Simples e por escrito
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {PARTNER_RULES.map((rule) => (
                <div key={rule} className="glass flex items-start gap-4 rounded-2xl p-5">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                  <p className="text-sm leading-relaxed text-foreground md:text-base">{rule}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="cadastro" className="relative py-20 scroll-mt-20 md:py-24">
          <div className="container mx-auto px-4 md:px-6">
            <div className="mx-auto max-w-3xl">
              <div className="mb-8 text-center">
                <p className="mb-4 text-xs font-medium uppercase tracking-[0.3em] text-primary">
                  Cadastro de parceiro
                </p>
                <h2 className="font-display text-3xl font-light tracking-tight md:text-5xl">
                  Comece a ganhar com a PYX
                </h2>
                <p className="mt-4 text-muted-foreground">
                  A equipe da PYX confirma o cadastro e manda as regras completas pelo WhatsApp.
                </p>
              </div>
              <div className="top-line glass rounded-3xl p-6 md:p-9">
                {submitted ? (
                  <div className="py-7 text-center">
                    <CheckCircle2 className="mx-auto mb-5 h-12 w-12 text-primary" />
                    <p className="text-lg font-medium leading-relaxed text-foreground">
                      Recebemos seu cadastro! A PYX vai falar com você pelo WhatsApp.
                    </p>
                    <p className="mt-3 text-sm text-muted-foreground">
                      Dúvidas? Escreva para{" "}
                      <a href="mailto:comercial@pyxenergia.com" className="text-primary hover:text-primary/80">
                        comercial@pyxenergia.com
                      </a>
                      .
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} noValidate className="space-y-5">
                    <fieldset>
                      <legend className="mb-3 text-sm font-medium text-foreground">Programa</legend>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        {PARTNER_PROGRAMS.map((item) => (
                          <label
                            key={item.id}
                            className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-3 text-sm transition-colors ${
                              program === item.id
                                ? "border-primary/60 bg-primary/10 text-foreground"
                                : "border-white/10 text-muted-foreground hover:border-primary/30"
                            }`}
                          >
                            <input
                              type="radio"
                              name="programa"
                              value={item.id}
                              checked={program === item.id}
                              onChange={() => setProgram(item.id)}
                              className="h-4 w-4 accent-primary"
                            />
                            {item.title}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <label className="space-y-2 text-sm font-medium text-foreground">
                        Nome
                        <input
                          required
                          minLength={2}
                          value={name}
                          onChange={(event) => setName(event.target.value)}
                          autoComplete="name"
                          className={inputClass}
                        />
                      </label>
                      <label className="space-y-2 text-sm font-medium text-foreground">
                        WhatsApp (DDD + número)
                        <input
                          required
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          minLength={8}
                          value={phone}
                          onChange={(event) => setPhone(event.target.value)}
                          className={inputClass}
                        />
                      </label>
                      {program === "agente" && (
                        <label className="space-y-2 text-sm font-medium text-foreground">
                          Como você atua
                          <select
                            required
                            value={role}
                            onChange={(event) => setRole(event.target.value)}
                            className={inputClass}
                          >
                            <option value="" disabled>Selecione</option>
                            {AGENT_ROLES.map((item) => (
                              <option key={item} value={item}>{item}</option>
                            ))}
                          </select>
                        </label>
                      )}
                      {program !== "indique" && (
                        <label className="space-y-2 text-sm font-medium text-foreground">
                          {program === "beneficios" ? "Empresa ou entidade" : "Empresa (se tiver)"}
                          <input
                            required={program === "beneficios"}
                            minLength={2}
                            value={organization}
                            onChange={(event) => setOrganization(event.target.value)}
                            autoComplete="organization"
                            className={inputClass}
                          />
                        </label>
                      )}
                      {program === "beneficios" && (
                        <label className="space-y-2 text-sm font-medium text-foreground">
                          Funcionários ou associados (aprox.)
                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={people}
                            onChange={(event) => setPeople(event.target.value)}
                            className={inputClass}
                          />
                        </label>
                      )}
                      <label className="space-y-2 text-sm font-medium text-foreground">
                        UF
                        <select
                          required
                          value={state}
                          onChange={(event) => setState(event.target.value as BrazilState)}
                          className={inputClass}
                        >
                          {COVERED_STATES.map((uf) => (
                            <option key={uf} value={uf}>{uf}</option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-2 text-sm font-medium text-foreground">
                        Cidade
                        <input
                          required
                          minLength={2}
                          value={city}
                          onChange={(event) => setCity(event.target.value)}
                          autoComplete="address-level2"
                          className={inputClass}
                        />
                      </label>
                    </div>
                    <label className="flex items-start gap-3 text-xs leading-relaxed text-muted-foreground">
                      <input
                        required
                        type="checkbox"
                        checked={consentAccepted}
                        onChange={(event) => setConsentAccepted(event.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-primary"
                      />
                      <span>{CONSENT_TEXT}</span>
                    </label>
                    {formError && (
                      <p role="alert" className="text-sm font-medium text-destructive">{formError}</p>
                    )}
                    <button
                      type="submit"
                      disabled={createLead.isPending}
                      className="glow-button inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-7 font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {createLead.isPending ? "Enviando..." : "Quero ser parceiro"}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <p className="text-center text-xs text-muted-foreground">
                      Prefere e-mail? Escreva para{" "}
                      <a href="mailto:comercial@pyxenergia.com?subject=Programa%20de%20Parceiros" className="text-primary hover:text-primary/80">
                        comercial@pyxenergia.com
                      </a>
                      .
                    </p>
                  </form>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
      <a
        href={whatsappUrl(WHATSAPP_MESSAGE)}
        onClick={() => trackWhatsAppClick("parceiros")}
        target="_blank"
        rel="noreferrer"
        aria-label="Falar com a PYX pelo WhatsApp"
        className="fixed bottom-5 right-5 z-30 flex h-12 w-12 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg transition-transform hover:scale-105"
      >
        <Zap className="h-5 w-5" />
      </a>
    </div>
  );
}
