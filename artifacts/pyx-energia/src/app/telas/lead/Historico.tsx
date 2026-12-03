import { useMemo, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { useCreateLeadActivity, type LeadDetail } from "@workspace/api-client-react";
import { Botao, CampoSelecao, CampoTextoLongo, Cartao, Etiqueta, Folha, type Tom } from "../../componentes";
import { mensagemDoErro } from "../../lib/erros";
import { dataHora } from "../../lib/formato";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import { montarLinhaDoTempo, type TipoDoItem } from "./linhaDoTempo";
import { useAposGravar } from "./useAposGravar";
import { useFoco } from "../../lib/useFoco";
import { useEnvioUnico } from "../../lib/useEnvioUnico";

const TOM: Record<TipoDoItem, Tom> = {
  nota: "neutro",
  ligacao: "neutro",
  whatsapp: "verde",
  email: "neutro",
  etapa: "ambar",
  responsavel: "ambar",
  tarefa: "verde",
};

const DE_UMA_VEZ = 15;

type Alvo = "texto" | "geral";

function FolhaDeRegistro({ lead, aberta, aoFechar }: { lead: LeadDetail; aberta: boolean; aoFechar: () => void }) {
  const registrar = useCreateLeadActivity();
  const { aposGravar } = useAposGravar();
  const { guardar, focar } = useFoco<Alvo>();
  const [tipo, setTipo] = useState("nota");
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [geral, setGeral] = useState<string | null>(null);

  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setTipo("nota");
      setTexto("");
      setErro(null);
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
    const conteudo = texto.trim();
    if (!conteudo) {
      setErro("Escreva o que aconteceu.");
      focar("texto");
      return;
    }
    try {
      await registrar.mutateAsync({ id: lead.id, data: { type: tipo === "ligacao" ? "ligacao" : "nota", content: conteudo } });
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
      titulo="Registrar no histórico"
      descricao="Anote uma conversa, uma ligação ou algo que combinaram com o lead."
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form={`registro-lead-${lead.id}`} ocupado={ocupado}>
            Registrar
          </Botao>
        </>
      }
    >
      <form id={`registro-lead-${lead.id}`} className="lead-formulario" onSubmit={enviar} noValidate>
        {geral && (
          <p ref={guardar("geral")} className="lead-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
            {geral}
          </p>
        )}
        <CampoSelecao
          rotulo="Tipo"
          value={tipo}
          onChange={(e) => setTipo(e.target.value)}
          opcoes={[
            { valor: "nota", rotulo: "Nota" },
            { valor: "ligacao", rotulo: "Ligação" },
          ]}
        />
        <CampoTextoLongo
          ref={guardar("texto")}
          rotulo="O que aconteceu"
          rows={5}
          value={texto}
          erro={erro}
          onChange={(e) => {
            setTexto(e.target.value);
            setErro(null);
          }}
        />
      </form>
    </Folha>
  );
}

/** Notas, ligações, mudanças de etapa e de responsável e tarefas concluídas, a mais nova primeiro. */
export function Historico({ lead }: { lead: LeadDetail }) {
  const { somenteLeitura } = useSessao();
  const [registrando, setRegistrando] = useState(false);
  const [limite, setLimite] = useState(DE_UMA_VEZ);
  const itens = useMemo(() => montarLinhaDoTempo(lead.activities, lead.tasks), [lead.activities, lead.tasks]);

  return (
    <Cartao
      titulo="Histórico"
      acoes={
        <Botao
          variante="secundario"
          icone={<Plus size={18} aria-hidden="true" />}
          onClick={() => setRegistrando(true)}
          disabled={somenteLeitura}
          title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
        >
          Registrar
        </Botao>
      }
    >
      {itens.length === 0 ? (
        <p className="lead-nota">Ainda não há nada no histórico deste lead.</p>
      ) : (
        <ul className="lead-historico">
          {itens.slice(0, limite).map((item) => (
            <li key={item.chave} className="lead-historico-item">
              <div className="lead-historico-topo">
                <Etiqueta tom={TOM[item.tipo]}>{item.rotulo}</Etiqueta>
                <span className="lead-historico-data">{dataHora(item.em)}</span>
              </div>
              <p className="lead-historico-texto">{item.texto}</p>
            </li>
          ))}
        </ul>
      )}
      {itens.length > limite && (
        <div className="lead-mais">
          <Botao variante="secundario" onClick={() => setLimite((n) => n + DE_UMA_VEZ)}>
            Mostrar mais ({itens.length - limite})
          </Botao>
        </div>
      )}
      <FolhaDeRegistro lead={lead} aberta={registrando} aoFechar={() => setRegistrando(false)} />
    </Cartao>
  );
}
