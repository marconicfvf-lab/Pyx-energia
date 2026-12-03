import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowLeft, Bot, Send, UserRound } from "lucide-react";
import {
  getGetConversationQueryKey,
  getListConversationsQueryKey,
  useGetConversation,
  useSendConversationMessage,
  useUpdateConversation,
  type ConversationDetail,
} from "@workspace/api-client-react";
import { Aviso, AvisoDeCanal, Botao, BotaoLink, Carregando, ErroDeTela, EstadoVazio, Etiqueta, Pagina } from "../../componentes";
import { statusDoErro, mensagemDoErro } from "../../lib/erros";
import { horaDoDia, telefone } from "../../lib/formato";
import { useCanal } from "../../lib/useCanal";
import { useEnvioUnico } from "../../lib/useEnvioUnico";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import {
  agruparPorDia,
  alternancia,
  autorDaMensagem,
  canalDaConversa,
  controlesDaConversa,
  mensagemDoEnvio,
  situacaoDaConversa,
  textoParaEnviar,
  tituloDaConversa,
} from "./conversas";
import { alturaDoTeclado } from "./teclado";
import "./conversas.css";

/** Quanto o teclado do celular cobre do pé da janela (0 sem teclado); atualiza ao abrir e fechar. */
function useTeclado(): number {
  const [altura, setAltura] = useState(0);
  useEffect(() => {
    const visual = window.visualViewport;
    if (!visual) return;
    const medir = () =>
      setAltura(
        alturaDoTeclado({ alturaDaJanela: window.innerHeight, alturaVisivel: visual.height, topoVisivel: visual.offsetTop }),
      );
    medir();
    visual.addEventListener("resize", medir);
    visual.addEventListener("scroll", medir);
    return () => {
      visual.removeEventListener("resize", medir);
      visual.removeEventListener("scroll", medir);
    };
  }, []);
  return altura;
}

function NaoEncontrada({ grande }: { grande: boolean }) {
  const texto = "Esta conversa não existe ou não é de um lead da sua carteira.";
  if (!grande) {
    return (
      <Pagina titulo="Conversa não encontrada">
        <p>{texto}</p>
        <div>
          <BotaoLink para="/conversas">Voltar para as conversas</BotaoLink>
        </div>
      </Pagina>
    );
  }
  return (
    <div className="conv-vazio-direita">
      <EstadoVazio titulo="Conversa não encontrada" texto={texto} />
    </div>
  );
}

interface CabecalhoProps {
  conversa: ConversationDetail;
  grande: boolean;
  desabilitar: boolean;
  mostrarAlternar: boolean;
  aoAlternar: () => void;
  alternando: boolean;
}

function Cabecalho({ conversa, grande, desabilitar, mostrarAlternar, aoAlternar, alternando }: CabecalhoProps) {
  const situacao = situacaoDaConversa(conversa.status);
  const troca = alternancia(conversa);
  const Titulo = grande ? "h2" : "h1";
  const contato = conversa.channel === "whatsapp" ? telefone(conversa.contactKey) : null;
  const detalhe = [canalDaConversa(conversa), conversa.displayName?.trim() ? contato : null].filter(Boolean).join(" · ");
  return (
    <div className="conv-cabecalho">
      <header className="conv-topo">
        {!grande && (
          <Link href="/conversas" className="app-botao-icone conv-voltar" aria-label="Voltar para as conversas">
            <ArrowLeft size={22} aria-hidden="true" />
          </Link>
        )}
        <div className="conv-topo-textos">
          <Titulo className="conv-topo-nome">{tituloDaConversa(conversa)}</Titulo>
          <p className="conv-topo-detalhe">{detalhe}</p>
        </div>
      </header>
      <div className="conv-quem">
        <Etiqueta tom={situacao.tom}>{situacao.rotulo}</Etiqueta>
        {mostrarAlternar && (
          <Botao
            variante={conversa.botEnabled ? "secundario" : "primario"}
            onClick={aoAlternar}
            ocupado={alternando}
            disabled={desabilitar}
            title={desabilitar ? DICA_SOMENTE_LEITURA : undefined}
            icone={conversa.botEnabled ? <UserRound size={18} aria-hidden="true" /> : <Bot size={18} aria-hidden="true" />}
          >
            {troca.rotulo}
          </Botao>
        )}
      </div>
    </div>
  );
}

function Mensagens({ conversa }: { conversa: ConversationDetail }) {
  const grupos = useMemo(() => agruparPorDia(conversa.messages), [conversa.messages]);
  if (grupos.length === 0) {
    return <p className="conv-sem-mensagens">A conversa ainda não tem mensagens.</p>;
  }
  return (
    <div className="conv-mensagens" role="log" aria-label="Mensagens da conversa">
      {grupos.map((g) => (
        <section key={g.chave} className="conv-dia" aria-label={g.rotulo}>
          <h3 className="conv-dia-rotulo">
            <span>{g.rotulo}</span>
          </h3>
          <ul className="conv-dia-lista">
            {g.mensagens.map((m) => {
              const quem = autorDaMensagem(m);
              return (
                <li key={m.id} className="conv-bolha" data-autor={quem.autor} data-lado={quem.lado}>
                  <p className="conv-bolha-texto">{m.body.trim() === "" ? "(mensagem sem texto)" : m.body}</p>
                  <p className="conv-bolha-meta">
                    {quem.rotulo} · {horaDoDia(m.createdAt)}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

interface CampoDeMensagemProps {
  conversaId: number;
  desabilitar: boolean;
  robo: boolean;
  teclado: number;
  grande: boolean;
  semCanal: boolean;
  aoEnviada: () => void;
}

/** O campo fixo embaixo: o texto digitado só sai do campo quando o servidor aceita. */
function CampoDeMensagem({ conversaId, desabilitar, robo, teclado, grande, semCanal, aoEnviada }: CampoDeMensagemProps) {
  const client = useQueryClient();
  const enviar = useSendConversationMessage();
  const canal = useCanal();
  const [rascunho, setRascunho] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  // Trava síncrona: `enviar.isPending` só muda na renderização seguinte, e dois cliques (ou dois
  // Enter) muito rápidos chegariam os dois aqui antes dela. Uma segunda tentativa não envia nada.
  const emEnvio = useRef(false);

  // Cada conversa começa com o campo limpo (o rascunho de uma não vai para outra).
  useEffect(() => {
    setRascunho("");
    setErro(null);
  }, [conversaId]);

  // O campo cresce com o texto, até umas cinco linhas.
  useLayoutEffect(() => {
    const el = campo.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [rascunho]);

  const texto = textoParaEnviar(rascunho);
  const bloqueado = desabilitar || semCanal;

  async function enviarAgora() {
    if (!texto || bloqueado || emEnvio.current) return;
    emEnvio.current = true;
    setErro(null);
    try {
      await enviar.mutateAsync({ id: conversaId, data: { body: texto } });
      canal.aoFuncionar();
      setRascunho("");
      await Promise.all([
        client.invalidateQueries({ queryKey: getGetConversationQueryKey(conversaId) }),
        client.invalidateQueries({ queryKey: getListConversationsQueryKey() }),
      ]);
      aoEnviada();
    } catch (e) {
      canal.aoFalhar(e);
      setErro(mensagemDoEnvio(e));
      // A recusa aparece onde a pessoa está olhando e o foco volta ao campo, com o texto intacto.
      campo.current?.focus();
    } finally {
      emEnvio.current = false;
    }
  }

  function aoSubmeter(evento: FormEvent) {
    evento.preventDefault();
    void enviarAgora();
  }

  function aoTeclar(evento: KeyboardEvent<HTMLTextAreaElement>) {
    // No computador, Enter envia e Shift+Enter quebra a linha; no celular, Enter quebra a linha.
    if (grande && evento.key === "Enter" && !evento.shiftKey && !evento.nativeEvent.isComposing) {
      evento.preventDefault();
      void enviarAgora();
    }
  }

  const dica = desabilitar ? DICA_SOMENTE_LEITURA : semCanal ? "Esta empresa não tem número de WhatsApp configurado." : undefined;
  return (
    <form
      className="conv-envio"
      onSubmit={aoSubmeter}
      data-teclado={teclado > 0 ? "" : undefined}
      style={teclado > 0 ? ({ "--conv-teclado": `${teclado}px` } as React.CSSProperties) : undefined}
    >
      {erro && (
        <Aviso tom="vermelho" papel="alert">
          {erro}
        </Aviso>
      )}
      {robo && !erro && (
        <p className="conv-envio-dica">O robô está respondendo esta conversa. Assuma a conversa para responder você mesmo.</p>
      )}
      <div className="conv-envio-linha">
        <label htmlFor="conv-resposta" className="app-so-leitor">
          Resposta
        </label>
        <textarea
          id="conv-resposta"
          ref={campo}
          rows={1}
          value={rascunho}
          onChange={(e) => setRascunho(e.target.value)}
          onKeyDown={aoTeclar}
          placeholder="Responder como consultor"
          className="app-controle conv-envio-campo"
          enterKeyHint="send"
          disabled={desabilitar}
          title={dica}
          aria-invalid={erro ? true : undefined}
        />
        <button
          type="submit"
          className="conv-envio-botao"
          aria-label="Enviar mensagem"
          disabled={!texto || bloqueado || enviar.isPending}
          aria-busy={enviar.isPending || undefined}
          title={dica}
        >
          <Send size={20} aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}

interface FioProps {
  id: number;
  /** No computador a conversa fica ao lado da lista (rola por dentro); no celular é a tela inteira. */
  grande: boolean;
}

/** A conversa aberta: cabeçalho, mensagens por dia e o campo de resposta (só para quem pode enviar). */
export function Fio({ id, grande }: FioProps) {
  const client = useQueryClient();
  const { perfil, somenteLeitura } = useSessao();
  const canal = useCanal();
  const teclado = useTeclado();
  const idValido = Number.isInteger(id) && id > 0;
  const consulta = useGetConversation(idValido ? id : 0, {
    query: { queryKey: getGetConversationQueryKey(idValido ? id : 0), enabled: idValido },
  });
  const atualizar = useUpdateConversation();
  const [erroDaTroca, setErroDaTroca] = useState<string | null>(null);
  const rolagem = useRef<HTMLDivElement>(null);
  const abertaEm = useRef<number | null>(null);
  const aoFim = useRef(true);
  const conversa = consulta.data;
  const controles = controlesDaConversa(perfil, somenteLeitura);

  const rolarParaOFim = useCallback(() => {
    if (grande) {
      const el = rolagem.current;
      if (el) el.scrollTop = el.scrollHeight;
    } else {
      window.scrollTo({ top: document.documentElement.scrollHeight });
    }
  }, [grande]);

  // Ao abrir a conversa e depois de enviar, a mensagem mais nova fica à vista. Quando chegam
  // mensagens novas com a pessoa lendo o começo, a leitura não é interrompida.
  const total = conversa?.messages.length ?? 0;
  useLayoutEffect(() => {
    if (!conversa) return;
    if (abertaEm.current !== conversa.id) {
      abertaEm.current = conversa.id;
      aoFim.current = true;
    }
    if (aoFim.current) rolarParaOFim();
  }, [conversa?.id, total, rolarParaOFim]);

  useEffect(() => {
    const quemRola: HTMLElement | Window = grande && rolagem.current ? rolagem.current : window;
    const medir = () => {
      const topo = quemRola instanceof Window ? window.scrollY + window.innerHeight : quemRola.scrollTop + quemRola.clientHeight;
      const fim = quemRola instanceof Window ? document.documentElement.scrollHeight : quemRola.scrollHeight;
      aoFim.current = fim - topo < 200;
    };
    quemRola.addEventListener("scroll", medir, { passive: true });
    return () => quemRola.removeEventListener("scroll", medir);
  }, [grande, conversa?.id]);

  // A conversa de antes não deixa erro da troca na seguinte.
  useEffect(() => setErroDaTroca(null), [id]);

  // Robô/atendente: a trava cobre a troca e o recarregamento da conversa e da lista.
  const troca = useEnvioUnico(async () => {
    if (!conversa) return;
    setErroDaTroca(null);
    try {
      await atualizar.mutateAsync({ id: conversa.id, data: alternancia(conversa).corpo });
      await Promise.all([
        client.invalidateQueries({ queryKey: getGetConversationQueryKey(conversa.id) }),
        client.invalidateQueries({ queryKey: getListConversationsQueryKey() }),
      ]);
    } catch (e) {
      setErroDaTroca(mensagemDoErro(e));
    }
  });

  if (!idValido) return <NaoEncontrada grande={grande} />;
  if (consulta.isLoading) return <Carregando rotulo="Abrindo a conversa…" />;
  if (consulta.isError) {
    const status = statusDoErro(consulta.error);
    // 404: não existe ou é de outro vendedor; 400: número de conversa impossível.
    if (status === 404 || status === 400) return <NaoEncontrada grande={grande} />;
    return <ErroDeTela erro={consulta.error} tentarDeNovo={() => void consulta.refetch()} />;
  }
  if (!conversa) return <Carregando rotulo="Abrindo a conversa…" />;

  return (
    <div className="conv-fio" data-grande={grande ? "" : undefined}>
      <Cabecalho
        conversa={conversa}
        grande={grande}
        desabilitar={controles.desabilitar}
        mostrarAlternar={controles.mostrarAlternar}
        aoAlternar={() => void troca.enviar()}
        alternando={troca.ocupado}
      />
      {(canal.semCanal || erroDaTroca) && (
        <div className="conv-avisos">
          {canal.semCanal && <AvisoDeCanal />}
          {erroDaTroca && (
            <Aviso tom="vermelho" papel="alert">
              {erroDaTroca}
            </Aviso>
          )}
        </div>
      )}
      <div className="conv-rolagem" ref={rolagem}>
        <Mensagens conversa={conversa} />
      </div>
      {controles.mostrarCampo && (
        <CampoDeMensagem
          conversaId={conversa.id}
          desabilitar={controles.desabilitar}
          robo={conversa.botEnabled}
          teclado={teclado}
          grande={grande}
          semCanal={canal.semCanal}
          aoEnviada={() => {
            aoFim.current = true;
            requestAnimationFrame(rolarParaOFim);
          }}
        />
      )}
    </div>
  );
}
