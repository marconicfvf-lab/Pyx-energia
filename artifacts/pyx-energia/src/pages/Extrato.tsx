import { useEffect, useState } from "react";
import { ApiError, useGetAgentStatement } from "@workspace/api-client-react";
import { BrandLogo } from "@/components/BrandLogo";
import { formatCents, formatDay } from "@/lib/agentFormat";
import { usePageMeta, type SeoPage } from "@/lib/seo";

const PAGE: SeoPage = {
  path: "/extrato",
  file: "spa.html",
  title: "Extrato do Agente | PYX Energia",
  description: "Extrato de comissão do Agente PYX.",
  ogTitle: "Extrato do Agente | PYX Energia",
  ogDescription: "Extrato de comissão do Agente PYX.",
  markers: [],
  robots: "noindex, nofollow",
};

// O segredo vem depois do #, que o navegador não envia a nenhum servidor.
const tokenFromHash = () => window.location.hash.slice(1);

export default function Extrato() {
  usePageMeta(PAGE);
  const [token, setToken] = useState(tokenFromHash);
  const { mutate, data, error, isPending } = useGetAgentStatement();

  useEffect(() => {
    const update = () => setToken(tokenFromHash());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);

  useEffect(() => {
    if (token) mutate({ data: { token } });
  }, [token, mutate]);

  const invalidLink = !token || (error instanceof ApiError && error.status === 404);

  return (
    <div className="pyx-landing min-h-screen bg-background font-sans text-foreground">
      <header className="border-b border-white/10 bg-black/40">
        <div className="container mx-auto max-w-3xl px-4 py-4 md:px-6">
          <a href="/" aria-label="PYX Energia — página inicial">
            <BrandLogo height={48} className="h-12 w-auto" />
          </a>
        </div>
      </header>

      <main className="container mx-auto max-w-3xl px-4 py-10 md:px-6">
        <h1 className="font-display text-3xl font-light tracking-tight">Extrato do Agente</h1>

        {invalidLink ? (
          <p className="mt-6 text-muted-foreground">
            Este link não é válido ou foi trocado. Peça o link novo à PYX pelo WhatsApp (81) 99408-0326.
          </p>
        ) : error ? (
          <div className="mt-6">
            <p className="text-muted-foreground">Não foi possível abrir o extrato agora.</p>
            <button
              type="button"
              onClick={() => mutate({ data: { token } })}
              className="mt-4 rounded-full bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground"
            >
              Tentar de novo
            </button>
          </div>
        ) : isPending || !data ? (
          <p className="mt-6 text-muted-foreground">Carregando...</p>
        ) : (
          <>
            <p className="mt-2 text-muted-foreground">
              {data.agentName} · código <strong className="text-foreground">{data.code}</strong>
            </p>

            <div className="mt-8 grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                <p className="text-sm text-muted-foreground">A receber</p>
                <p className="mt-1 font-display text-2xl text-primary">{formatCents(data.pendingCents)}</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                <p className="text-sm text-muted-foreground">Já pago</p>
                <p className="mt-1 font-display text-2xl">{formatCents(data.paidCents)}</p>
              </div>
            </div>

            <h2 className="mt-10 font-display text-xl">Comissões</h2>
            {data.entries.length === 0 ? (
              <p className="mt-3 text-muted-foreground">Nenhuma comissão ainda.</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/10">
                {data.entries.map((entry, index) => (
                  <li key={index} className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <p>{entry.client}</p>
                      <p className="text-sm text-muted-foreground">Fatura de {formatDay(entry.referenceMonth)}</p>
                    </div>
                    <div className="text-right">
                      <p>{formatCents(entry.commissionCents)}</p>
                      <p className="text-sm text-muted-foreground">
                        {entry.paidOn ? `Pago em ${formatDay(entry.paidOn)}` : `Pix até ${formatDay(entry.payBy)}`}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <h2 className="mt-10 font-display text-xl">Seus clientes</h2>
            {data.clients.length === 0 ? (
              <p className="mt-3 text-muted-foreground">Nenhum cliente ligado ao seu código ainda.</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/10">
                {data.clients.map((client, index) => (
                  <li key={index} className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <p>{client.name}</p>
                      <p className="text-sm text-muted-foreground">
                        Desde {new Date(client.linkedAt).toLocaleDateString("pt-BR")}
                      </p>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {client.months} de {client.maxMonths} meses
                    </p>
                  </li>
                ))}
              </ul>
            )}

            <p className="mt-10 text-sm leading-relaxed text-muted-foreground">
              A comissão só conta depois que o cliente paga a fatura do mês, por até 24 meses. O Pix sai até o dia 15 do
              mês seguinte, com a sua nota. Este link é só seu: não compartilhe.
            </p>
          </>
        )}
      </main>
    </div>
  );
}
