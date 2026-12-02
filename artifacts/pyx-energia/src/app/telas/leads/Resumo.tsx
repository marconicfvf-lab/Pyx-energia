import type { LeadsResumo } from "@workspace/api-client-react";

interface ResumoProps {
  resumo: LeadsResumo;
  /** Só o administrador vê (e usa) "Sem responsável". */
  administrador: boolean;
  /** Atalho do administrador: filtra os leads sem responsável. */
  aoVerSemResponsavel?: () => void;
}

/** Etapas em que o lead ainda está sendo trabalhado (as duas finais ficam de fora). */
const EM_ABERTO = ["novo_lead", "fatura_recebida", "proposta_enviada", "assinatura"] as const;

/** Três números no alto da tela: leads em aberto, parados e (administrador) sem responsável. */
export function Resumo({ resumo, administrador, aoVerSemResponsavel }: ResumoProps) {
  const emAberto = EM_ABERTO.reduce((soma, etapa) => soma + resumo.porEtapa[etapa], 0);
  return (
    <section className="leads-resumo" aria-label="Resumo dos leads">
      <div className="leads-resumo-item">
        <span className="leads-resumo-numero">{emAberto}</span>
        <span className="leads-resumo-rotulo">Em aberto</span>
      </div>
      <div className="leads-resumo-item" data-tom={resumo.parados > 0 ? "ambar" : undefined}>
        <span className="leads-resumo-numero">{resumo.parados}</span>
        <span className="leads-resumo-rotulo">Parados</span>
      </div>
      {administrador &&
        (aoVerSemResponsavel && resumo.semResponsavel > 0 ? (
          <button type="button" className="leads-resumo-item" onClick={aoVerSemResponsavel} data-tom="ambar">
            <span className="leads-resumo-numero">{resumo.semResponsavel}</span>
            <span className="leads-resumo-rotulo">Sem responsável</span>
          </button>
        ) : (
          <div className="leads-resumo-item">
            <span className="leads-resumo-numero">{resumo.semResponsavel}</span>
            <span className="leads-resumo-rotulo">Sem responsável</span>
          </div>
        ))}
    </section>
  );
}
