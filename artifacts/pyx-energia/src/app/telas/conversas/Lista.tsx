import { Link } from "wouter";
import { MessageCircle } from "lucide-react";
import type { Conversation } from "@workspace/api-client-react";
import { Carregando, ErroDeTela, EstadoVazio, Etiqueta } from "../../componentes";
import { useSessao } from "../../sessao/Sessao";
import { linhaDaConversa, textoDaListaVazia } from "./conversas";
import "./conversas.css";

function Linha({ conversa, selecionada, agora }: { conversa: Conversation; selecionada: boolean; agora: Date }) {
  const l = linhaDaConversa(conversa, agora);
  return (
    <li>
      <Link
        href={`/conversas/${conversa.id}`}
        className="conv-linha"
        data-selecionada={selecionada ? "" : undefined}
        data-aguardando={l.aguardando ? "" : undefined}
        aria-current={selecionada ? "true" : undefined}
      >
        <span className="conv-linha-topo">
          <span className="conv-linha-nome">{l.titulo}</span>
          <Etiqueta tom={l.situacao.tom}>{l.situacao.rotulo}</Etiqueta>
        </span>
        <span className="conv-linha-detalhe">{l.detalhe}</span>
        {l.aguardando && (
          <span className="conv-linha-atencao">
            <Etiqueta tom="ambar">Aguardando resposta</Etiqueta>
          </span>
        )}
      </Link>
    </li>
  );
}

interface ListaProps {
  conversas: Conversation[] | undefined;
  carregando: boolean;
  erro: unknown;
  tentarDeNovo: () => void;
  /** A conversa aberta (destacada na lista, no computador). */
  selecionada: number | null;
}

/** As conversas da carteira, da mais recente para a mais antiga (a ordem vem da API). */
export function Lista({ conversas, carregando, erro, tentarDeNovo, selecionada }: ListaProps) {
  const { perfil } = useSessao();
  if (carregando) return <Carregando rotulo="Carregando as conversas…" />;
  if (erro) return <ErroDeTela erro={erro} tentarDeNovo={tentarDeNovo} />;
  if (!conversas || conversas.length === 0) {
    return (
      <EstadoVazio
        icone={<MessageCircle size={26} />}
        titulo="Nenhuma conversa ainda"
        texto={textoDaListaVazia(perfil)}
      />
    );
  }
  const agora = new Date();
  return (
    <ul className="conv-lista" aria-label="Conversas">
      {conversas.map((c) => (
        <Linha key={c.id} conversa={c} selecionada={c.id === selecionada} agora={agora} />
      ))}
    </ul>
  );
}
