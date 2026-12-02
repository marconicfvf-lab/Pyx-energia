import {
  getGetConversationQueryKey,
  getListConversationsQueryKey,
  useGetConversation,
  useListConversations,
  type LeadDetail,
} from "@workspace/api-client-react";
import { Botao, BotaoLink, Carregando, Cartao } from "../../componentes";
import { mensagemDoErro } from "../../lib/erros";
import { dataHora } from "../../lib/formato";

const ULTIMAS = 5;

/** As últimas mensagens da conversa do lead (só leitura) e o link para abrir a conversa. */
export function Conversa({ lead }: { lead: LeadDetail }) {
  // A API não filtra a lista por lead: acha-se a conversa do lead entre as que a pessoa enxerga.
  const lista = useListConversations(undefined, { query: { queryKey: getListConversationsQueryKey() } });
  const conversa = lista.data?.find((c) => c.leadId === lead.id);
  const detalhe = useGetConversation(conversa?.id ?? 0, {
    query: { queryKey: getGetConversationQueryKey(conversa?.id ?? 0), enabled: conversa !== undefined },
  });

  let corpo;
  if (lista.isLoading || (conversa && detalhe.isLoading)) {
    corpo = <Carregando rotulo="Carregando a conversa…" />;
  } else if (lista.isError || detalhe.isError) {
    const erro = lista.error ?? detalhe.error;
    corpo = (
      <div role="alert">
        <p className="app-campo-erro">{mensagemDoErro(erro)}</p>
        <Botao
          variante="secundario"
          onClick={() => {
            if (lista.isError) void lista.refetch();
            else void detalhe.refetch();
          }}
        >
          Tentar de novo
        </Botao>
      </div>
    );
  } else if (!conversa || !detalhe.data) {
    corpo = <p className="lead-nota">Este lead ainda não tem conversa.</p>;
  } else {
    const mensagens = detalhe.data.messages.slice(-ULTIMAS);
    corpo = (
      <>
        {mensagens.length === 0 ? (
          <p className="lead-nota">A conversa ainda não tem mensagens.</p>
        ) : (
          <ul className="lead-mensagens" aria-label="Últimas mensagens">
            {mensagens.map((m) => (
              <li key={m.id} className="lead-mensagem" data-direcao={m.direction}>
                <span className="lead-mensagem-quem">
                  {m.direction === "entrada" ? lead.name : m.fromAgent ? "Assistente" : "Equipe"} · {dataHora(m.createdAt)}
                </span>
                <span className="lead-mensagem-corpo">{m.body}</span>
              </li>
            ))}
          </ul>
        )}
        <BotaoLink para={`/conversas/${conversa.id}`} variante="secundario">
          Abrir a conversa
        </BotaoLink>
      </>
    );
  }

  return <Cartao titulo="Conversa">{corpo}</Cartao>;
}
