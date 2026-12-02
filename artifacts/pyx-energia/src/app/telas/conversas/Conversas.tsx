import { MessageCircle } from "lucide-react";
import { useParams } from "wouter";
import { useListConversations } from "@workspace/api-client-react";
import { AvisoDeCanal, EstadoVazio, Pagina, useTelaGrande } from "../../componentes";
import { useCanal } from "../../lib/useCanal";
import { Fio } from "./Fio";
import { Lista } from "./Lista";
import "./conversas.css";

function subtitulo(total: number | undefined): string | undefined {
  if (total === undefined) return undefined;
  return total === 1 ? "1 em andamento" : `${total} em andamento`;
}

/**
 * A lista de conversas. No celular é uma tela só (tocar numa conversa abre `/conversas/:id`); no
 * computador a lista fica à esquerda e a conversa aberta à direita (`selecionada`), com um estado
 * vazio quando nenhuma está aberta. A conversa fora da lista (de outro vendedor) mostra "não
 * encontrada" na direita, sem estragar a lista.
 */
export function Painel({ selecionada }: { selecionada: number | null }) {
  const grande = useTelaGrande();
  const canal = useCanal();
  const consulta = useListConversations();
  const total = consulta.data?.length;

  const lista = (
    <Lista
      conversas={consulta.data}
      carregando={consulta.isLoading}
      erro={consulta.isError ? consulta.error : null}
      tentarDeNovo={() => void consulta.refetch()}
      selecionada={selecionada}
    />
  );

  if (!grande) {
    return (
      <Pagina titulo="Conversas" subtitulo={subtitulo(total)}>
        {canal.semCanal && <AvisoDeCanal />}
        {lista}
      </Pagina>
    );
  }

  return (
    <div className="conv-grade">
      <section className="conv-coluna-lista" aria-label="Lista de conversas">
        <header className="conv-coluna-topo">
          <h1 className="conv-coluna-titulo">Conversas</h1>
          {subtitulo(total) && <p className="conv-coluna-sub">{subtitulo(total)}</p>}
        </header>
        <div className="conv-coluna-corpo">{lista}</div>
      </section>
      <section className="conv-coluna-fio" aria-label="Conversa aberta">
        {canal.semCanal && selecionada === null && (
          <div className="conv-avisos">
            <AvisoDeCanal />
          </div>
        )}
        {selecionada === null ? (
          <div className="conv-vazio-direita">
            <EstadoVazio
              icone={<MessageCircle size={26} />}
              titulo="Selecione uma conversa"
              texto="Escolha uma conversa da lista para ler o histórico e responder."
            />
          </div>
        ) : (
          <Fio key={selecionada} id={selecionada} grande />
        )}
      </section>
    </div>
  );
}

/**
 * A rota `/conversas/:id?`: lista (sem id) ou conversa (com id). Uma rota só, para o computador não
 * remontar a lista (e perder a rolagem e o foco) a cada conversa aberta. No celular, com id, a
 * conversa ocupa a tela inteira.
 */
export default function Conversas({ titulo: _titulo }: { titulo: string }) {
  const grande = useTelaGrande();
  const { id } = useParams<{ id?: string }>();
  if (id === undefined) return <Painel selecionada={null} />;
  const numero = Number(id);
  const valido = Number.isInteger(numero) && numero > 0 ? numero : -1;
  if (grande) return <Painel selecionada={valido} />;
  return <Fio key={valido} id={valido} grande={false} />;
}
