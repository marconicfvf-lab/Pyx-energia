import { useState, type FormEvent } from "react";
import { UserRound } from "lucide-react";
import {
  getListMembrosQueryKey,
  useDefinirResponsavelDoLead,
  useListMembros,
  type LeadDetail,
} from "@workspace/api-client-react";
import { Botao, CampoSelecao, Cartao, Folha } from "../../componentes";
import { mensagemDoErro } from "../../lib/erros";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import { mudancaDeResponsavel, opcoesDeResponsavel } from "./responsavel";
import { useAposGravar } from "./useAposGravar";
import { useFoco } from "../../lib/useFoco";
import { useEnvioUnico } from "../../lib/useEnvioUnico";

type Alvo = "membro" | "geral";

function FolhaDeResponsavel({ lead, aberta, aoFechar }: { lead: LeadDetail; aberta: boolean; aoFechar: () => void }) {
  const definir = useDefinirResponsavelDoLead();
  const { aposGravar } = useAposGravar();
  const { guardar, focar } = useFoco<Alvo>();
  const membros = useListMembros({ query: { queryKey: getListMembrosQueryKey(), enabled: aberta } });
  const [escolhido, setEscolhido] = useState(lead.responsavelMembroId === null ? "" : String(lead.responsavelMembroId));
  const [erro, setErro] = useState<string | null>(null);

  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setEscolhido(lead.responsavelMembroId === null ? "" : String(lead.responsavelMembroId));
      setErro(null);
    }
  }

  const opcoes = opcoesDeResponsavel(membros.data ?? [], { id: lead.responsavelMembroId, nome: lead.responsavelNome });
  // Sem a lista de membros não dá para saber o que é válido: Salvar fica desligado, com a mensagem.
  const semMembros = membros.isLoading || membros.isError;

  // A trava cobre a gravação e o recarregamento depois dela: a folha só reabilita no fim.
  const envioUnico = useEnvioUnico(gravar);
  const ocupado = envioUnico.ocupado;

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    void envioUnico.enviar();
  }

  async function gravar() {
    setErro(null);
    const mudanca = mudancaDeResponsavel(escolhido, lead.responsavelMembroId);
    if (!mudanca) {
      aoFechar();
      return;
    }
    try {
      await definir.mutateAsync({ id: lead.id, data: mudanca });
      await aposGravar(lead.id);
      aoFechar();
    } catch (e) {
      setErro(mensagemDoErro(e));
      focar("membro");
    }
  }

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo="Responsável pelo lead"
      descricao="Quem acompanha este lead. O vendedor só enxerga os leads da própria carteira."
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form={`responsavel-lead-${lead.id}`} ocupado={ocupado} disabled={semMembros}>
            Salvar
          </Botao>
        </>
      }
    >
      <form id={`responsavel-lead-${lead.id}`} className="lead-formulario" onSubmit={enviar} noValidate>
        {membros.isError && (
          <p className="lead-aviso" data-tom="vermelho" role="alert">
            Não deu para carregar a equipe, então não dá para trocar o responsável agora. {mensagemDoErro(membros.error)}
          </p>
        )}
        <CampoSelecao
          ref={guardar("membro")}
          rotulo="Responsável"
          vazio="Sem responsável"
          value={escolhido}
          erro={erro}
          onChange={(e) => {
            setEscolhido(e.target.value);
            setErro(null);
          }}
          opcoes={opcoes}
        />
      </form>
    </Folha>
  );
}

/** Quem é o responsável pelo lead; só o administrador altera (para os outros a seção nem aparece). */
export function Responsavel({ lead }: { lead: LeadDetail }) {
  const { somenteLeitura } = useSessao();
  const [aberta, setAberta] = useState(false);
  return (
    <Cartao
      titulo="Responsável"
      acoes={
        <Botao
          variante="secundario"
          icone={<UserRound size={16} aria-hidden="true" />}
          onClick={() => setAberta(true)}
          disabled={somenteLeitura}
          title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
        >
          Alterar
        </Botao>
      }
    >
      <p>{lead.responsavelNome ?? "Sem responsável"}</p>
      <FolhaDeResponsavel lead={lead} aberta={aberta} aoFechar={() => setAberta(false)} />
    </Cartao>
  );
}
