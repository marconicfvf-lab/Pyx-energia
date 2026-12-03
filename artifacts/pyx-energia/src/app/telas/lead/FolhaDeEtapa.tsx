import { useEffect, useState, type FormEvent } from "react";
import { useMudarEtapaDoLead, type LeadEtapa } from "@workspace/api-client-react";
import { Botao, CampoSelecao, CampoTextoLongo, Folha } from "../../componentes";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { etapa as dadosDaEtapa } from "../../lib/etapas";
import { useSessao } from "../../sessao/Sessao";
import {
  LIMITE_DA_OBSERVACAO,
  alvoDaRecusaDaEtapa,
  opcoesDeEtapa,
  validarMudancaDeEtapa,
  type ErrosDaMudanca,
  type LeadParaEtapa,
} from "./etapaDoLead";
import { useAposGravar } from "./useAposGravar";
import { useFoco } from "../../lib/useFoco";
import "./lead.css";
import { useEnvioUnico } from "../../lib/useEnvioUnico";

export interface FolhaDeEtapaProps {
  /** O lead que muda de etapa (a ficha e o cartão da lista passam o que já têm). */
  lead: LeadParaEtapa & { id: number; name: string };
  aberta: boolean;
  aoFechar: () => void;
  /**
   * A etapa já escolhida (o passo tocado na ficha). Sem ela, a folha pede a etapa numa lista
   * (o botão do cartão da lista).
   */
  alvoInicial?: LeadEtapa;
}

type Alvo = "etapa" | "motivo" | "observacao" | "geral";

/**
 * Folha de mudar de etapa. Pergunta só o que a etapa pede (motivo e observação para "Perdido"),
 * grava com `useMudarEtapaDoLead` e mostra a recusa do servidor dentro dela, sem fechar.
 * Só o administrador chega aqui (a tela não mostra o botão para os outros).
 */
export function FolhaDeEtapa({ lead, aberta, aoFechar, alvoInicial }: FolhaDeEtapaProps) {
  const { configuracoes } = useSessao();
  const mudar = useMudarEtapaDoLead();
  const { aposGravar } = useAposGravar();
  const { guardar, focar } = useFoco<Alvo>();

  const [escolhida, setEscolhida] = useState<string>(alvoInicial ?? "");
  const [motivo, setMotivo] = useState("");
  const [observacao, setObservacao] = useState("");
  const [erros, setErros] = useState<ErrosDaMudanca & { etapa?: string }>({});
  const [geral, setGeral] = useState<string | null>(null);

  useEffect(() => {
    if (!aberta) return;
    setEscolhida(alvoInicial ?? "");
    setMotivo("");
    setObservacao("");
    setErros({});
    setGeral(null);
    mudar.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao abrir
  }, [aberta, alvoInicial]);

  const opcoes = opcoesDeEtapa(lead);
  const alvo = escolhida as LeadEtapa | "";
  const motivosPerda = configuracoes.motivosPerda ?? [];
  const idDoFormulario = `etapa-lead-${lead.id}`;

  // A trava cobre a gravação e o recarregamento depois dela: a folha só reabilita no fim.
  const envioUnico = useEnvioUnico(gravar);
  const ocupado = envioUnico.ocupado;

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    void envioUnico.enviar();
  }

  async function gravar() {
    setGeral(null);
    if (!alvo) {
      setErros({ etapa: "Escolha a nova etapa." });
      focar("etapa");
      return;
    }
    const { erros: novos, dados } = validarMudancaDeEtapa({ alvo, motivo, observacao }, { motivosPerda });
    setErros(novos);
    if (!dados) {
      focar(novos.motivo ? "motivo" : "observacao");
      return;
    }
    try {
      await mudar.mutateAsync({ id: lead.id, data: dados });
      await aposGravar(lead.id, { clientes: lead.etapa === "cliente_ativo" || alvo === "cliente_ativo" });
      aoFechar();
    } catch (e) {
      const onde = alvoDaRecusaDaEtapa(codigoDoErro(e));
      const mensagem = mensagemDoErro(e);
      if (onde === "motivo") {
        setErros({ motivo: mensagem });
        focar("motivo");
      } else {
        setGeral(mensagem);
        focar("geral");
      }
    }
  }

  const perdido = alvo === "perdido";
  const saindoDeCliente = lead.etapa === "cliente_ativo" && alvo !== "" && alvo !== "cliente_ativo";

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo="Mudar etapa"
      descricao={
        alvoInicial
          ? `${lead.name}: de ${dadosDaEtapa(lead.etapa).rotulo} para ${dadosDaEtapa(alvoInicial).rotulo}.`
          : `${lead.name} está em ${dadosDaEtapa(lead.etapa).rotulo}.`
      }
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form={idDoFormulario} ocupado={ocupado}>
            Mudar etapa
          </Botao>
        </>
      }
    >
      <form id={idDoFormulario} className="lead-formulario" onSubmit={enviar} noValidate>
        {geral && (
          <p ref={guardar("geral")} className="lead-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
            {geral}
          </p>
        )}

        {!alvoInicial && (
          <CampoSelecao
            ref={guardar("etapa")}
            rotulo="Nova etapa"
            vazio="Escolha a etapa"
            value={escolhida}
            erro={erros.etapa}
            onChange={(e) => {
              setEscolhida(e.target.value);
              setErros({});
              setGeral(null);
            }}
            opcoes={opcoes.map((o) => ({
              valor: o.id,
              rotulo: o.explicacao
                ? `${o.rotulo} — ${o.explicacao}`
                : o.atual
                  ? `${o.rotulo} (etapa atual)`
                  : o.rotulo,
              // As que não dão para escolher ficam apagadas e dizem por quê.
              desabilitada: o.desabilitada,
            }))}
            ajuda={
              opcoes.some((o) => o.explicacao)
                ? "Cliente ativo só fica disponível depois de converter o lead em cliente."
                : undefined
            }
          />
        )}

        {saindoDeCliente && (
          <p className="lead-nota">O cliente ligado a este lead deixa de contar como ativo.</p>
        )}

        {perdido && (
          <>
            <CampoSelecao
              ref={guardar("motivo")}
              rotulo="Motivo da perda"
              vazio="Escolha o motivo"
              value={motivo}
              erro={erros.motivo}
              onChange={(e) => {
                setMotivo(e.target.value);
                setErros((atual) => ({ ...atual, motivo: undefined }));
              }}
              opcoes={motivosPerda.map((m) => ({ valor: m, rotulo: m }))}
              ajuda={motivosPerda.length === 0 ? "A empresa ainda não tem motivos de perda cadastrados." : undefined}
            />
            <CampoTextoLongo
              ref={guardar("observacao")}
              rotulo="Observação (opcional)"
              rows={3}
              maxLength={LIMITE_DA_OBSERVACAO}
              value={observacao}
              erro={erros.observacao}
              onChange={(e) => setObservacao(e.target.value)}
              ajuda={`${observacao.length}/${LIMITE_DA_OBSERVACAO} caracteres`}
            />
          </>
        )}
      </form>
    </Folha>
  );
}
