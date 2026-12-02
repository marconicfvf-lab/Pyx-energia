import { useMemo, useState } from "react";
import type { Lead } from "@workspace/api-client-react";
import { Botao, Etiqueta, type Tom } from "../../componentes";
import { ETAPAS } from "../../lib/etapas";
import { CartaoDeLead } from "./CartaoDeLead";

/** Quantos cartões cada coluna desenha por vez (o resto vem por "Mostrar mais"). */
export const TAMANHO_DO_BLOCO = 50;

interface QuadroProps {
  leads: Lead[];
  agora: Date;
  diasLeadParado: number;
  administrador: boolean;
  aoMudarEtapa?: (lead: Lead) => void;
}

function Coluna({
  rotulo,
  tom,
  leads,
  ...contexto
}: Omit<QuadroProps, "leads"> & { rotulo: string; tom: Tom; leads: Lead[] }) {
  const [limite, setLimite] = useState(TAMANHO_DO_BLOCO);
  const visiveis = leads.slice(0, limite);
  return (
    <section className="leads-coluna" aria-label={`${rotulo}: ${leads.length}`}>
      <div className="leads-coluna-topo">
        <h2 className="leads-coluna-titulo">{rotulo}</h2>
        <Etiqueta tom={tom}>{leads.length}</Etiqueta>
      </div>
      <div className="leads-coluna-corpo">
        {leads.length === 0 && <p className="leads-coluna-vazia">Nenhum lead</p>}
        {visiveis.map((lead) => (
          <CartaoDeLead key={lead.id} lead={lead} {...contexto} />
        ))}
        {leads.length > limite && (
          <div className="leads-mais">
            <Botao variante="secundario" onClick={() => setLimite((n) => n + TAMANHO_DO_BLOCO)}>
              Mostrar mais ({leads.length - limite})
            </Botao>
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * O quadro do computador: as seis etapas lado a lado, cada uma com a contagem e os cartões, na
 * ordem que a API devolve (parados primeiro). Sem arrastar: a etapa muda na ficha do lead.
 * Quando as colunas não cabem, rola dentro do próprio quadro, nunca a página.
 */
export function Quadro({ leads, ...contexto }: QuadroProps) {
  const porEtapa = useMemo(() => {
    const mapa = new Map<string, Lead[]>(ETAPAS.map((e) => [e.id, []]));
    for (const lead of leads) mapa.get(lead.etapa)?.push(lead);
    return mapa;
  }, [leads]);

  return (
    <div className="leads-quadro" role="region" aria-label="Quadro de leads por etapa" tabIndex={0}>
      {ETAPAS.map((e) => (
        <Coluna key={e.id} rotulo={e.rotulo} tom={e.tom} leads={porEtapa.get(e.id) ?? []} {...contexto} />
      ))}
    </div>
  );
}
