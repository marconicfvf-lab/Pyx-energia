import { useMemo, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import {
  useCreateLeadTask,
  useUpdateFollowUpTask,
  type FollowUpTask,
  type LeadDetail,
} from "@workspace/api-client-react";
import { Botao, Campo, Cartao, Etiqueta, Folha } from "../../componentes";
import { mensagemDoErro } from "../../lib/erros";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import { ordenarTarefasAbertas, prazoPadrao, textoDoPrazo, tomDoPrazo, validarTarefa, type ErrosDaTarefa } from "./tarefas";
import { useAposGravar } from "./useAposGravar";
import { useFoco } from "../../lib/useFoco";
import { useEnvioUnico } from "../../lib/useEnvioUnico";

type Alvo = "titulo" | "prazo" | "geral";

function FolhaDeTarefa({ lead, aberta, aoFechar }: { lead: LeadDetail; aberta: boolean; aoFechar: () => void }) {
  const criar = useCreateLeadTask();
  const { aposGravar } = useAposGravar();
  const { guardar, focar } = useFoco<Alvo>();
  const [titulo, setTitulo] = useState("");
  const [prazo, setPrazo] = useState(() => prazoPadrao(new Date()));
  const [erros, setErros] = useState<ErrosDaTarefa>({});
  const [geral, setGeral] = useState<string | null>(null);

  // Cada vez que a folha abre, o formulário começa limpo (prazo: amanhã às 9h).
  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setTitulo("");
      setPrazo(prazoPadrao(new Date()));
      setErros({});
      setGeral(null);
    }
  }

  // A trava cobre a gravação e o recarregamento depois dela: a folha só reabilita no fim.
  const envioUnico = useEnvioUnico(gravar);
  const ocupado = envioUnico.ocupado;

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    void envioUnico.enviar();
  }

  async function gravar() {
    setGeral(null);
    const { erros: novos, dados } = validarTarefa({ titulo, prazo });
    setErros(novos);
    if (!dados) {
      focar(novos.titulo ? "titulo" : "prazo");
      return;
    }
    try {
      await criar.mutateAsync({ id: lead.id, data: dados });
      await aposGravar(lead.id);
      aoFechar();
    } catch (e) {
      setGeral(mensagemDoErro(e));
      focar("geral");
    }
  }

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo="Nova tarefa"
      descricao="O que precisa ser feito neste lead, e quando."
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form={`tarefa-lead-${lead.id}`} ocupado={ocupado}>
            Agendar
          </Botao>
        </>
      }
    >
      <form id={`tarefa-lead-${lead.id}`} className="lead-formulario" onSubmit={enviar} noValidate>
        {geral && (
          <p ref={guardar("geral")} className="lead-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
            {geral}
          </p>
        )}
        <Campo
          ref={guardar("titulo")}
          rotulo="O que fazer"
          value={titulo}
          erro={erros.titulo}
          onChange={(e) => {
            setTitulo(e.target.value);
            setErros((atual) => ({ ...atual, titulo: undefined }));
          }}
          placeholder="Ligar para confirmar a fatura"
          autoComplete="off"
        />
        <Campo
          ref={guardar("prazo")}
          rotulo="Quando"
          type="datetime-local"
          value={prazo}
          erro={erros.prazo}
          onChange={(e) => {
            setPrazo(e.target.value);
            setErros((atual) => ({ ...atual, prazo: undefined }));
          }}
        />
      </form>
    </Folha>
  );
}

/** "Concluir" de uma tarefa; a recusa do servidor aparece logo abaixo do botão. */
function BotaoConcluir({
  tarefa,
  variante,
  desabilitado,
}: {
  tarefa: FollowUpTask;
  variante: "primario" | "secundario";
  desabilitado: boolean;
}) {
  const concluir = useUpdateFollowUpTask();
  const { aposGravar } = useAposGravar();
  const [erro, setErro] = useState<string | null>(null);

  const conclusao = useEnvioUnico(async () => {
    setErro(null);
    try {
      await concluir.mutateAsync({ id: tarefa.id, data: { completed: true } });
      await aposGravar(tarefa.leadId);
    } catch (e) {
      setErro(mensagemDoErro(e));
    }
  });
  const aoConcluir = () => void conclusao.enviar();

  return (
    <>
      <Botao
        variante={variante}
        onClick={aoConcluir}
        ocupado={conclusao.ocupado}
        disabled={desabilitado}
        title={desabilitado ? DICA_SOMENTE_LEITURA : undefined}
        aria-label={`Concluir: ${tarefa.title}`}
      >
        Concluir
      </Botao>
      {erro && (
        <p className="app-campo-erro lead-linha-erro" role="alert">
          {erro}
        </p>
      )}
    </>
  );
}

function Linha({ tarefa, agora, desabilitado }: { tarefa: FollowUpTask; agora: Date; desabilitado: boolean }) {
  return (
    <li className="lead-linha" data-vertical>
      <div className="lead-linha-texto">
        <span className="lead-linha-titulo">{tarefa.title}</span>
        <span>
          <Etiqueta tom={tomDoPrazo(tarefa.dueAt, agora)}>{textoDoPrazo(tarefa.dueAt, agora)}</Etiqueta>
        </span>
      </div>
      <BotaoConcluir tarefa={tarefa} variante="secundario" desabilitado={desabilitado} />
    </li>
  );
}

/** Próxima ação (a tarefa que vence primeiro, em destaque) e as outras tarefas em aberto. */
export function Tarefas({ lead }: { lead: LeadDetail }) {
  const { somenteLeitura } = useSessao();
  const [nova, setNova] = useState(false);
  const agora = useMemo(() => new Date(), [lead.tasks]);
  const abertas = useMemo(() => ordenarTarefasAbertas(lead.tasks), [lead.tasks]);
  const [proxima, ...outras] = abertas;

  return (
    <Cartao
      titulo="Próxima ação"
      acoes={
        <Botao
          variante="secundario"
          icone={<Plus size={18} aria-hidden="true" />}
          onClick={() => setNova(true)}
          disabled={somenteLeitura}
          title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
        >
          Nova tarefa
        </Botao>
      }
    >
      {!proxima ? (
        <p className="lead-nota">Nenhuma tarefa em aberto. Agende o próximo contato para este lead não ficar parado.</p>
      ) : (
        <>
          <div className="lead-proxima">
            <p className="lead-proxima-titulo">{proxima.title}</p>
            <div className="lead-proxima-linha">
              <Etiqueta tom={tomDoPrazo(proxima.dueAt, agora)}>{textoDoPrazo(proxima.dueAt, agora)}</Etiqueta>
              <BotaoConcluir tarefa={proxima} variante="primario" desabilitado={somenteLeitura} />
            </div>
          </div>
          {outras.length > 0 && (
            <ul className="lead-linhas" aria-label="Outras tarefas em aberto">
              {outras.map((t) => (
                <Linha key={t.id} tarefa={t} agora={agora} desabilitado={somenteLeitura} />
              ))}
            </ul>
          )}
        </>
      )}
      <FolhaDeTarefa lead={lead} aberta={nova} aoFechar={() => setNova(false)} />
    </Cartao>
  );
}
