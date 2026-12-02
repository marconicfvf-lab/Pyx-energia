import { memo } from "react";
import { Link } from "wouter";
import type { Lead } from "@workspace/api-client-react";
import { Etiqueta } from "../../componentes";
import { haQuantoTempo } from "../../lib/formato";
import { linhasDoCartao } from "./cartao";

interface CartaoDeLeadProps {
  lead: Lead;
  agora: Date;
  diasLeadParado: number;
  /** O administrador vê quem é o responsável e a etiqueta "Sem responsável". */
  administrador: boolean;
}

/** O cartão de um lead (lista do celular e coluna do quadro): inteiro é um link para a ficha. */
export const CartaoDeLead = memo(function CartaoDeLead({ lead, agora, diasLeadParado, administrador }: CartaoDeLeadProps) {
  const linhas = linhasDoCartao(lead, agora, { diasLeadParado, administrador });
  const parado =
    lead.diasParado === null ? undefined : lead.diasParado >= diasLeadParado * 2 ? "vermelho" : "ambar";
  const rodape = [
    administrador && lead.responsavelNome ? lead.responsavelNome : null,
    haQuantoTempo(lead.ultimaMovimentacaoEm, agora),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Link href={`/leads/${lead.id}`} className="leads-cartao" data-parado={parado}>
      <div style={{ minWidth: 0 }}>
        <h3 className="leads-cartao-nome" title={linhas.titulo}>
          {linhas.titulo}
        </h3>
        <p className="leads-cartao-sub">{linhas.subtitulo}</p>
      </div>
      {linhas.etiquetas.length > 0 && (
        <div className="leads-cartao-etiquetas">
          {linhas.etiquetas.map((e) => (
            <Etiqueta key={e.texto} tom={e.tom}>
              {e.texto}
            </Etiqueta>
          ))}
        </div>
      )}
      {linhas.proximaAcao && <p className="leads-cartao-acao">{linhas.proximaAcao}</p>}
      <p className="leads-cartao-rodape">{rodape}</p>
    </Link>
  );
});
