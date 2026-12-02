import { useState } from "react";
import { useLocation } from "wouter";
import { Trash2 } from "lucide-react";
import { useExcluirLead, type LeadDetail } from "@workspace/api-client-react";
import { Botao, Cartao, Confirmacao } from "../../componentes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import { useAposGravar } from "./useAposGravar";

/** Excluir o lead (só administrador): a pessoa digita o nome do lead para confirmar. */
export function Excluir({ lead }: { lead: LeadDetail }) {
  const { somenteLeitura } = useSessao();
  const [aberta, setAberta] = useState(false);
  const [, navegar] = useLocation();
  const excluir = useExcluirLead();
  const { aposExcluir } = useAposGravar();

  return (
    <Cartao titulo="Excluir lead">
      <p style={{ marginBottom: 12 }} className="lead-nota">
        Apaga o lead e o histórico dele, as tarefas, a conversa e as mensagens. Não dá para desfazer.
      </p>
      <Botao
        variante="perigo"
        icone={<Trash2 size={16} aria-hidden="true" />}
        onClick={() => setAberta(true)}
        disabled={somenteLeitura}
        title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
      >
        Excluir lead
      </Botao>
      <Confirmacao
        aberta={aberta}
        aoFechar={() => setAberta(false)}
        titulo="Excluir este lead?"
        texto={`A conversa e as mensagens de ${lead.name} também são apagadas, junto com o histórico e as tarefas. Não dá para desfazer.`}
        rotuloConfirmar="Excluir lead"
        perigo
        exigirTexto={lead.name}
        aoConfirmar={async () => {
          await excluir.mutateAsync({ id: lead.id });
          await aposExcluir(lead.id);
          navegar("/leads", { replace: true });
        }}
      />
    </Cartao>
  );
}
