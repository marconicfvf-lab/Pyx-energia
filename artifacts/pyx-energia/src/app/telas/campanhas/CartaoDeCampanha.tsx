import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Pause, Play, Send, Upload } from "lucide-react";
import {
  getListCampaignContactsQueryKey,
  getListCampaignsQueryKey,
  useDispatchCampaign,
  useListCampaignContacts,
  useUpdateCampaign,
  type Campaign,
} from "@workspace/api-client-react";
import { Aviso, Botao, Confirmacao, Etiqueta } from "../../componentes";
import { mensagemDoErro } from "../../lib/erros";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useCanal } from "../../lib/useCanal";
import { useSessao } from "../../sessao/Sessao";
import {
  acaoDeStatus,
  confirmacaoDaAcao,
  contagemPorSituacao,
  mensagemDoDisparo,
  motivoDeNaoDisparar,
  progressoDaCampanha,
  resumoDosLimites,
  situacaoDaCampanha,
  type TipoDeAcao,
} from "./campanhas";

interface Props {
  campanha: Campaign;
  aoImportar: (c: { id: number; name: string }) => void;
}

/** Uma campanha em cartão: situação, andamento por situação do contato e as ações (todas com confirmação). */
export function CartaoDeCampanha({ campanha, aoImportar }: Props) {
  const client = useQueryClient();
  const { somenteLeitura } = useSessao();
  const canal = useCanal();
  const contatos = useListCampaignContacts(campanha.id);
  const atualizar = useUpdateCampaign();
  const disparar = useDispatchCampaign();
  const [confirmando, setConfirmando] = useState<TipoDeAcao | "disparar" | null>(null);
  const [resultado, setResultado] = useState<{ texto: string; enviou: boolean } | null>(null);

  const situacao = situacaoDaCampanha(campanha.status);
  const acao = acaoDeStatus(campanha.status);
  const carregou = contatos.data !== undefined;
  const lista = contatos.data ?? [];
  const progresso = progressoDaCampanha(lista);
  const contagem = contagemPorSituacao(lista);

  // Ativar, retomar, reativar e disparar mandam mensagens: precisam de canal e da contagem da fila.
  const ativa = acao.novoStatus === "ativa";
  const motivoDoDisparo = motivoDeNaoDisparar(campanha.status, progresso.naFila);
  const dicaDoCanal = "Esta empresa não tem número de WhatsApp configurado.";
  const dicaDeLeitura = somenteLeitura ? DICA_SOMENTE_LEITURA : undefined;

  const dicaDoDisparo = dicaDeLeitura ?? (canal.semCanal ? dicaDoCanal : (carregou ? motivoDoDisparo : null) ?? undefined);
  const dicaDaAcao = dicaDeLeitura ?? (ativa && canal.semCanal ? dicaDoCanal : undefined);

  function depois() {
    return Promise.all([
      client.invalidateQueries({ queryKey: getListCampaignsQueryKey() }),
      client.invalidateQueries({ queryKey: getListCampaignContactsQueryKey(campanha.id) }),
    ]);
  }

  async function confirmar() {
    try {
      if (confirmando === "disparar") {
        const r = await disparar.mutateAsync({ id: campanha.id });
        canal.aoFuncionar();
        setResultado({ texto: mensagemDoDisparo(r), enviou: r.sent > 0 });
      } else {
        await atualizar.mutateAsync({ id: campanha.id, data: { status: acao.novoStatus } });
        if (ativa) canal.aoFuncionar();
        setResultado(null);
      }
      await depois();
    } catch (e) {
      // A recusa de canal vira o aviso do topo; a folha continua aberta com a mensagem da API.
      canal.aoFalhar(e);
      throw e;
    }
  }

  const textos = confirmando ? confirmacaoDaAcao(confirmando, campanha.name, progresso.naFila) : null;
  return (
    <section className="app-cartao camp-cartao" aria-labelledby={`camp-${campanha.id}-nome`}>
      <div className="camp-topo">
        <h2 id={`camp-${campanha.id}-nome`} className="camp-nome">
          {campanha.name}
        </h2>
        <Etiqueta tom={situacao.tom}>{situacao.rotulo}</Etiqueta>
      </div>
      <p className="camp-limites">{resumoDosLimites(campanha)}</p>

      <div className="camp-andamento">
        {contatos.isError ? (
          <p className="app-campo-erro" role="alert">
            Não foi possível carregar os contatos: {mensagemDoErro(contatos.error)}{" "}
            <button type="button" className="camp-link" onClick={() => void contatos.refetch()}>
              Tentar de novo
            </button>
          </p>
        ) : !carregou ? (
          <p className="camp-nota">Carregando os contatos…</p>
        ) : progresso.total === 0 ? (
          <p className="camp-nota">Nenhum contato importado ainda.</p>
        ) : (
          <>
            <div
              className="camp-barra"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progresso.total}
              aria-valuenow={progresso.trabalhados}
              aria-label="Contatos trabalhados"
            >
              <span style={{ width: `${progresso.percentual}%` }} />
            </div>
            <p className="camp-progresso">
              {progresso.trabalhados} de {progresso.total} contatos trabalhados
            </p>
            <ul className="camp-contagem" aria-label="Contatos por situação">
              {contagem.map((c) => (
                <li key={c.situacao}>
                  <Etiqueta tom={c.tom}>
                    {c.rotulo}: {c.total}
                  </Etiqueta>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <details className="camp-detalhes">
        <summary>Mensagem da campanha</summary>
        <p className="camp-mensagem">{campanha.messageTemplate}</p>
      </details>

      {resultado && (
        <Aviso tom={resultado.enviou ? "verde" : "ambar"} papel="status">
          {resultado.texto}
        </Aviso>
      )}

      <div className="camp-acoes">
        <Botao
          onClick={() => setConfirmando("disparar")}
          disabled={somenteLeitura || canal.semCanal || !carregou || motivoDoDisparo !== null || disparar.isPending}
          title={dicaDoDisparo}
          icone={<Send size={18} aria-hidden="true" />}
          ocupado={disparar.isPending}
        >
          Disparar
        </Botao>
        <Botao
          variante="secundario"
          onClick={() => setConfirmando(acao.tipo)}
          disabled={somenteLeitura || (ativa && canal.semCanal) || !carregou || atualizar.isPending}
          title={dicaDaAcao}
          icone={acao.tipo === "pausar" ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
        >
          {acao.rotulo}
        </Botao>
        <Botao
          variante="secundario"
          onClick={() => aoImportar({ id: campanha.id, name: campanha.name })}
          disabled={somenteLeitura}
          title={dicaDeLeitura}
          icone={<Upload size={18} aria-hidden="true" />}
        >
          Importar contatos
        </Botao>
      </div>
      {dicaDoDisparo && !somenteLeitura && !canal.semCanal && (
        <p className="camp-nota" id={`camp-${campanha.id}-dica`}>
          {dicaDoDisparo}
        </p>
      )}

      {textos && (
        <Confirmacao
          aberta
          aoFechar={() => setConfirmando(null)}
          titulo={textos.titulo}
          texto={textos.texto}
          rotuloConfirmar={textos.rotuloConfirmar}
          aoConfirmar={confirmar}
        />
      )}
    </section>
  );
}
