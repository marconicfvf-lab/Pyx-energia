import { useState } from "react";
import { Check } from "lucide-react";
import type { LeadDetail, LeadEtapa } from "@workspace/api-client-react";
import { Cartao } from "../../componentes";
import { pode } from "../../lib/permissoes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import { opcoesDeEtapa, type OpcaoDeEtapa } from "./etapaDoLead";
import { FolhaDeEtapa } from "./FolhaDeEtapa";

function ConteudoDoPasso({ opcao }: { opcao: OpcaoDeEtapa }) {
  return (
    <>
      <span className="lead-passo-linha">
        <span className="lead-passo-marca" aria-hidden="true">
          {opcao.situacao === "feita" && <Check size={13} strokeWidth={3} />}
        </span>
        <span>{opcao.rotulo}</span>
      </span>
      {opcao.explicacao && <span className="lead-passo-explicacao">{opcao.explicacao}</span>}
    </>
  );
}

/**
 * As 6 etapas como passos. Quem pode mudar a etapa (administrador) toca no passo e a folha
 * pergunta o que faltar; os outros perfis veem só onde o lead está (sem botão, nem apagado).
 */
export function Etapa({ lead }: { lead: LeadDetail }) {
  const { perfil, somenteLeitura } = useSessao();
  const [aberta, setAberta] = useState(false);
  // O alvo fica guardado ao fechar: a folha não troca de conteúdo durante a animação de saída.
  const [alvo, setAlvo] = useState<LeadEtapa | undefined>(undefined);
  const opcoes = opcoesDeEtapa(lead);
  const podeMudar = pode(perfil, "lead.etapa");

  return (
    <Cartao titulo="Etapa">
      <ol className="lead-passos" aria-label="Etapas do funil">
        {opcoes.map((o) => {
          const comum = { "data-situacao": o.situacao, "data-tom": o.tom, className: "lead-passo" } as const;
          return (
            <li key={o.id} style={{ minWidth: 0, display: "flex" }}>
              {podeMudar && !o.atual ? (
                <button
                  type="button"
                  {...comum}
                  disabled={somenteLeitura || o.desabilitada}
                  title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
                  onClick={() => {
                    setAlvo(o.id);
                    setAberta(true);
                  }}
                >
                  <ConteudoDoPasso opcao={o} />
                </button>
              ) : (
                <div {...comum} aria-current={o.atual ? "step" : undefined}>
                  <ConteudoDoPasso opcao={o} />
                  {o.atual && <span className="app-so-leitor"> (etapa atual)</span>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {lead.etapa === "perdido" && (
        <p className="lead-perda">
          <strong>Motivo da perda:</strong> {lead.motivoPerda ?? "não informado"}
          {lead.observacaoPerda ? ` — ${lead.observacaoPerda}` : ""}
        </p>
      )}
      {podeMudar && (
        <FolhaDeEtapa
          lead={lead}
          aberta={aberta}
          aoFechar={() => setAberta(false)}
          alvoInicial={alvo}
        />
      )}
    </Cartao>
  );
}
