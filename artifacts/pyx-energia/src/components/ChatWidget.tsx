import { useState } from "react";
import { MessageCircle, X, Zap } from "lucide-react";
import { whatsappUrl } from "@/lib/whatsapp";
import { BillUpload } from "@/components/BillUpload";
import { trackWhatsAppClick } from "@/lib/tracking";

/** Elektra: filtra o lead no site; só lead quente vai para o WhatsApp, com resumo. */
type Step = "nome" | "cidade" | "tipo" | "conta" | "decisor" | "prazo" | "fim";

// Cada estado atendido tem uma única distribuidora: inferida da cidade/estado
// informados e incluída no resumo, sem perguntar ao cliente.
const DISTRIBUIDORA_POR_UF: Record<string, string> = {
  PE: "Neoenergia Pernambuco",
  AL: "Equatorial Alagoas",
  BA: "Neoenergia Coelba",
  CE: "Enel Ceará",
  RN: "Neoenergia Cosern",
  PI: "Equatorial Piauí",
  PA: "Equatorial Pará",
};

function distribuidoraInferida(cidade: string): string {
  const uf = cidade.toUpperCase().match(/\b(PE|AL|BA|CE|RN|PI|PA)\b/)?.[1];
  return uf ? DISTRIBUIDORA_POR_UF[uf] : "";
}

export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("nome");
  const [nome, setNome] = useState("");
  const [cidade, setCidade] = useState("");
  const [tipo, setTipo] = useState("");
  const [conta, setConta] = useState("");
  const [decisor, setDecisor] = useState("");
  const [prazo, setPrazo] = useState("");
  const [billFile, setBillFile] = useState<File | null>(null);

  const valor = Number(conta.replace(/[^\d]/g, "")) || 0;
  const quente = valor >= 450 && decisor === "sim" && prazo !== "depois";
  const morno = valor >= 450 && !quente;

  const resumo =
    `Olá! Sou ${nome || "lead do site"}, de ${cidade || "cidade não informada"}. ` +
    `Falei com a Elektra no site: ${tipo || "perfil não informado"}, conta média de R$ ${valor || conta}, ` +
    `${decisor === "sim" ? "sou quem decide" : "a decisão envolve outra pessoa"}, ` +
    `quero começar ${prazo === "agora" ? "o quanto antes" : prazo === "mes" ? "neste mês" : "mais para frente"}. ` +
    (distribuidoraInferida(cidade) ? `Distribuidora: ${distribuidoraInferida(cidade)}. ` : "") +
    `Pode me mandar a simulação?${billFile ? " Vou anexar aqui na conversa a foto/PDF da minha conta de luz." : ""}`;

  const perguntas: Record<Exclude<Step, "fim">, string> = {
    nome: "Oi, eu sou a Elektra, da PYX Energia. Em 30 segundos eu vejo se você já entra economizando. Como é seu nome?",
    cidade: `Prazer, ${nome.split(" ")[0]}! Você está em qual cidade e estado?`,
    tipo: "É para sua casa ou para sua empresa?",
    conta: "Quanto vem, em média, sua conta de luz por mês? Se forem várias unidades, soma tudo.",
    decisor: "Você é quem decide sobre a conta, ou outra pessoa decide junto?",
    prazo: "Se a economia fizer sentido, quando você quer começar?",
  };

  const inputCls =
    "w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary";
  const btnCls =
    "rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:brightness-110";
  const chipCls =
    "rounded-full border border-white/15 bg-white/5 px-3 py-2 text-sm text-foreground hover:border-primary";

  return (
    <>
      {open && (
        <div className="fixed bottom-24 right-5 z-50 flex max-h-[70vh] w-[min(92vw,360px)] flex-col overflow-hidden rounded-3xl border border-white/10 bg-black/95 shadow-2xl">
          <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <Zap className="h-5 w-5" />
            </span>
            <div className="flex-1">
              <p className="text-sm font-semibold text-foreground">Elektra</p>
              <p className="text-xs text-muted-foreground">PYX Energia · responde na hora</p>
            </div>
            <button type="button" aria-label="Fechar conversa" onClick={() => setOpen(false)} className="p-1 text-muted-foreground hover:text-foreground">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="space-y-3 overflow-y-auto px-4 py-4">
            {step !== "fim" ? (
              <>
                <p className="max-w-[90%] rounded-2xl rounded-bl-sm bg-white/[0.07] px-3 py-2.5 text-sm text-foreground">
                  {perguntas[step]}
                </p>
                {step === "nome" && (
                  <form onSubmit={(e) => { e.preventDefault(); if (nome.trim()) setStep("cidade"); }} className="flex gap-2">
                    <input autoFocus value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Seu nome" className={inputCls} />
                    <button className={btnCls}>OK</button>
                  </form>
                )}
                {step === "cidade" && (
                  <form onSubmit={(e) => { e.preventDefault(); if (cidade.trim()) setStep("tipo"); }} className="flex gap-2">
                    <input autoFocus value={cidade} onChange={(e) => setCidade(e.target.value)} placeholder="Ex.: Recife/PE" className={inputCls} />
                    <button className={btnCls}>OK</button>
                  </form>
                )}
                {step === "tipo" && (
                  <div className="flex flex-wrap gap-2">
                    {["Casa", "Empresa", "Empresa com várias unidades"].map((o) => (
                      <button key={o} className={chipCls} onClick={() => { setTipo(o); setStep("conta"); }}>{o}</button>
                    ))}
                  </div>
                )}
                {step === "conta" && (
                  <form onSubmit={(e) => { e.preventDefault(); if (valor > 0) setStep("decisor"); }} className="flex gap-2">
                    <input autoFocus inputMode="numeric" value={conta} onChange={(e) => setConta(e.target.value)} placeholder="Ex.: 1200" className={inputCls} />
                    <button className={btnCls}>OK</button>
                  </form>
                )}
                {step === "decisor" && (
                  <div className="flex flex-wrap gap-2">
                    <button className={chipCls} onClick={() => { setDecisor("sim"); setStep("prazo"); }}>Eu decido</button>
                    <button className={chipCls} onClick={() => { setDecisor("nao"); setStep("prazo"); }}>Outra pessoa decide</button>
                  </div>
                )}
                {step === "prazo" && (
                  <div className="flex flex-wrap gap-2">
                    <button className={chipCls} onClick={() => { setPrazo("agora"); setStep("fim"); }}>O quanto antes</button>
                    <button className={chipCls} onClick={() => { setPrazo("mes"); setStep("fim"); }}>Neste mês</button>
                    <button className={chipCls} onClick={() => { setPrazo("depois"); setStep("fim"); }}>Só pesquisando</button>
                  </div>
                )}
              </>
            ) : (
              <>
                <p className="max-w-[90%] rounded-2xl rounded-bl-sm bg-white/[0.07] px-3 py-2.5 text-sm text-foreground">
                  {quente
                    ? `${nome.split(" ")[0]}, você já entra no perfil de economia da PYX. Vou te passar para o WhatsApp com tudo resumido, para a simulação sair sem você repetir nada.`
                    : morno
                      ? `${nome.split(" ")[0]}, sua conta tem perfil para economizar. Quando a decisão estiver na sua mão, chama no WhatsApp que a simulação sai na hora — já deixo o resumo pronto.`
                      : `${nome.split(" ")[0]}, hoje a PYX atende contas a partir de R$ 450/mês. Se somar outras contas da casa ou da empresa e passar disso, volta aqui que eu te passo direto para a simulação.`}
                </p>
                {(quente || morno) && <BillUpload onChange={setBillFile} />}
                {(quente || morno) && (
                  <a
                    href={whatsappUrl(resumo)}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => trackWhatsAppClick(quente ? "elektra-quente" : "elektra-morno")}
                    className="block rounded-full bg-primary px-4 py-3 text-center text-sm font-semibold text-primary-foreground hover:brightness-110"
                  >
                    Continuar no WhatsApp
                  </a>
                )}
                <button
                  className="text-xs text-muted-foreground underline"
                  onClick={() => { setStep("nome"); setNome(""); setCidade(""); setTipo(""); setConta(""); setDecisor(""); setPrazo(""); }}
                >
                  Recomeçar
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="fixed bottom-5 right-5 z-40 flex h-14 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-[0_0_32px_-6px_hsl(var(--primary)/0.7)] transition hover:brightness-110"
        aria-label="Falar com a Elektra, da PYX Energia"
      >
        <MessageCircle className="h-5 w-5" />
        Falar com a Elektra
      </button>
    </>
  );
}
