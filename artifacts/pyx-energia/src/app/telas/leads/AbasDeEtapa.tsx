import { useEffect, useRef } from "react";
import type { LeadEtapa, LeadsResumoPorEtapa } from "@workspace/api-client-react";
import { ETAPAS } from "../../lib/etapas";

interface AbasDeEtapaProps {
  atual: LeadEtapa;
  /** Contagem por etapa (do resumo); sem ela, as abas aparecem sem número. */
  contagens?: LeadsResumoPorEtapa;
  aoEscolher: (etapa: LeadEtapa) => void;
  /** Gruda embaixo do cabeçalho enquanto a lista rola. */
  fixa?: boolean;
}

/** Abas roláveis, uma por etapa do funil, com a contagem de cada uma. */
export function AbasDeEtapa({ atual, contagens, aoEscolher, fixa }: AbasDeEtapaProps) {
  const faixa = useRef<HTMLDivElement>(null);
  const selecionada = useRef<HTMLButtonElement>(null);
  const comContagens = contagens !== undefined;

  // A aba escolhida (pela URL ou por um toque) fica à vista, no meio da faixa rolável. Refaz
  // quando as contagens chegam, porque elas alargam as abas. Só rola a faixa, nunca a página.
  useEffect(() => {
    const f = faixa.current;
    const a = selecionada.current;
    if (!f || !a) return;
    const aba = a.getBoundingClientRect();
    const caixa = f.getBoundingClientRect();
    f.scrollTo({ left: f.scrollLeft + aba.left - caixa.left - (caixa.width - aba.width) / 2 });
  }, [atual, comContagens]);

  return (
    <div ref={faixa} className="leads-abas" data-fixa={fixa ? "" : undefined}>
      <div className="leads-abas-lista" role="tablist" aria-label="Etapas do funil">
        {ETAPAS.map((e) => {
          const ativa = e.id === atual;
          return (
            <button
              key={e.id}
              ref={ativa ? selecionada : undefined}
              type="button"
              role="tab"
              id={`aba-${e.id}`}
              aria-selected={ativa}
              aria-controls="painel-leads"
              tabIndex={ativa ? 0 : -1}
              className="leads-aba"
              onClick={() => aoEscolher(e.id)}
              onKeyDown={(ev) => {
                const i = ETAPAS.findIndex((x) => x.id === atual);
                const proxima = ev.key === "ArrowRight" ? i + 1 : ev.key === "ArrowLeft" ? i - 1 : null;
                if (proxima === null) return;
                const destino = ETAPAS[(proxima + ETAPAS.length) % ETAPAS.length];
                ev.preventDefault();
                aoEscolher(destino.id);
                document.getElementById(`aba-${destino.id}`)?.focus();
              }}
            >
              <span>{e.rotulo}</span>
              {contagens && <span className="leads-aba-contagem">{contagens[e.id]}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
