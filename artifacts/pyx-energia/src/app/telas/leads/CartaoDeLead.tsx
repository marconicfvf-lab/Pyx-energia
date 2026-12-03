import { memo } from "react";
import { ArrowRightLeft } from "lucide-react";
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
  /**
   * Abre a folha de mudar de etapa para este lead. Só vem quando a pessoa pode mudar a etapa e a
   * empresa não está em somente leitura; sem ela o cartão não tem o botão. Precisa ser estável
   * (useCallback/useMemo) para o `memo` do cartão valer.
   */
  aoMudarEtapa?: (lead: Lead) => void;
  /** Variante do quadro do computador: nome numa linha, telefone, Parado/Sem responsável e a próxima ação. */
  compacto?: boolean;
}

/** O cartão de um lead (lista do celular e coluna do quadro): inteiro é um link para a ficha. */
export const CartaoDeLead = memo(function CartaoDeLead({
  lead,
  agora,
  diasLeadParado,
  administrador,
  aoMudarEtapa,
  compacto = false,
}: CartaoDeLeadProps) {
  const linhas = linhasDoCartao(lead, agora, { diasLeadParado, administrador, compacto });
  const rodape = [
    administrador && lead.responsavelNome ? lead.responsavelNome : null,
    haQuantoTempo(lead.ultimaMovimentacaoEm, agora),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    // O botão de etapa fica ao lado do link (não dentro): link e botão não se aninham.
    <div className="leads-cartao-caixa" data-compacto={compacto ? "" : undefined}>
      <Link href={`/leads/${lead.id}`} className="leads-cartao" data-parado={linhas.parado}>
        <div className="leads-cartao-titulos" data-menu={aoMudarEtapa ? "" : undefined}>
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
        {!compacto && <p className="leads-cartao-rodape">{rodape}</p>}
      </Link>
      {aoMudarEtapa && (
        <button
          type="button"
          className="app-botao-icone leads-cartao-etapa"
          aria-label={`Mudar a etapa de ${lead.name}`}
          onClick={() => aoMudarEtapa(lead)}
        >
          <ArrowRightLeft size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
});
