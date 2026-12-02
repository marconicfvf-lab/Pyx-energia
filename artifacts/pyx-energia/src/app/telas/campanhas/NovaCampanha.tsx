import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getListCampaignsQueryKey, useCreateCampaign } from "@workspace/api-client-react";
import { Aviso, Botao, Campo, CampoTextoLongo, Folha } from "../../componentes";
import { mensagemDoErro } from "../../lib/erros";
import { useSessao } from "../../sessao/Sessao";
import { useFoco } from "../../lib/useFoco";
import { modeloPadrao, modelosProntos, validarCampanha } from "./campanhas";
import { useEnvioUnico } from "../../lib/useEnvioUnico";

type Alvo = "nome" | "modelo" | "topo";

interface Props {
  aberta: boolean;
  aoFechar: () => void;
  aoCriar: (nome: string) => void;
}

/** Folha "Nova campanha": modelos prontos por segmento, nome e mensagem (as regras de envio são do servidor). */
export function NovaCampanha({ aberta, aoFechar, aoCriar }: Props) {
  const client = useQueryClient();
  const { empresa } = useSessao();
  const nomeDaEmpresa = empresa.marca.nomeExibicao;
  const criar = useCreateCampaign();
  const { guardar, focar } = useFoco<Alvo>();
  const [nome, setNome] = useState("");
  const [modelo, setModelo] = useState(() => modeloPadrao(nomeDaEmpresa));
  const [erros, setErros] = useState<{ nome?: string; modelo?: string }>({});
  const [recusa, setRecusa] = useState<string | null>(null);

  useEffect(() => {
    if (!aberta) return;
    setNome("");
    setModelo(modeloPadrao(nomeDaEmpresa));
    setErros({});
    setRecusa(null);
  }, [aberta, nomeDaEmpresa]);

  // A trava cobre a gravação e o recarregamento depois dela: a folha só reabilita no fim.
  const envioUnico = useEnvioUnico(gravar);
  const ocupado = envioUnico.ocupado;

  function aoSubmeter(evento: FormEvent) {
    evento.preventDefault();
    void envioUnico.enviar();
  }

  async function gravar() {
    const encontrados = validarCampanha({ nome, modelo });
    setErros(encontrados);
    setRecusa(null);
    if (encontrados.nome) return focar("nome");
    if (encontrados.modelo) return focar("modelo");
    try {
      await criar.mutateAsync({ data: { name: nome.trim(), messageTemplate: modelo.trim() } });
      await client.invalidateQueries({ queryKey: getListCampaignsQueryKey() });
      aoCriar(nome.trim());
      aoFechar();
    } catch (e) {
      // O texto digitado fica; a recusa aparece no topo da folha, com o foco nela.
      setRecusa(mensagemDoErro(e));
      focar("topo");
    }
  }

  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo="Nova campanha"
      descricao={
        <>
          Use {"{{nome}}"}, {"{{cidade}}"} e {"{{negocio}}"} para personalizar. O envio respeita horário comercial,
          limite diário, intervalo entre mensagens e a palavra SAIR.
        </>
      }
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form="form-nova-campanha" ocupado={ocupado}>
            Criar campanha
          </Botao>
        </>
      }
    >
      <form id="form-nova-campanha" onSubmit={(e) => void aoSubmeter(e)} noValidate className="camp-formulario">
        {recusa && (
          <div ref={guardar("topo")} tabIndex={-1} className="camp-recusa">
            <Aviso tom="vermelho" papel="alert">
              {recusa}
            </Aviso>
          </div>
        )}
        <fieldset className="camp-modelos">
          <legend className="app-campo-rotulo">Modelos prontos</legend>
          <div className="camp-modelos-botoes">
            {modelosProntos(nomeDaEmpresa).map((m) => (
              <Botao
                key={m.nome}
                variante="secundario"
                onClick={() => {
                  setNome(m.nome);
                  setModelo(m.mensagem);
                  setErros({});
                }}
              >
                {m.nome}
              </Botao>
            ))}
          </div>
        </fieldset>
        <Campo
          ref={guardar("nome")}
          rotulo="Nome da campanha"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          erro={erros.nome}
          autoComplete="off"
        />
        <CampoTextoLongo
          ref={guardar("modelo")}
          rotulo="Mensagem da campanha"
          rows={6}
          value={modelo}
          onChange={(e) => setModelo(e.target.value)}
          erro={erros.modelo}
          ajuda="Ao enviar, o servidor acrescenta no fim: Se não quiser receber mensagens, responda SAIR."
        />
      </form>
    </Folha>
  );
}
