import { useState, type FormEvent } from "react";
import { Plus, X } from "lucide-react";
import { useUpdateEmpresa, type Configuracoes as ConfiguracoesDaEmpresa } from "@workspace/api-client-react";
import { Aviso, Botao, Campo, Cartao } from "../../componentes";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { UFS } from "../../lib/ufs";
import { useEnvioUnico } from "../../lib/useEnvioUnico";
import { useSessao } from "../../sessao/Sessao";
import { useFoco } from "../../lib/useFoco";
import {
  adicionarItem,
  alternarEstado,
  camposDasConfiguracoes,
  LIMITES_DAS_CONFIGURACOES,
  mudouAsConfiguracoes,
  removerItem,
  validarConfiguracoes,
  type CamposDasConfiguracoes,
  type ErrosDasConfiguracoes,
} from "./configuracoes";
import { useAposGravarEmpresa } from "./useAposGravarEmpresa";

type Lista = "origensLead" | "motivosPerda";
type Alvo = keyof CamposDasConfiguracoes | "geral" | "novaOrigem" | "novoMotivo";

interface EditorDeListaProps {
  titulo: string;
  ajuda: string;
  itens: string[];
  erro?: string;
  rotuloDoCampo: string;
  rotuloDoBotao: string;
  desabilitado: boolean;
  campoRef: (el: HTMLElement | null) => void;
  aoAdicionar: (texto: string) => string | undefined;
  aoRemover: (indice: number) => void;
}

/** Lista de textos: adicionar um por vez (Enter também), remover pelo "x". */
function EditorDeLista({ titulo, ajuda, itens, erro, rotuloDoCampo, rotuloDoBotao, desabilitado, campoRef, aoAdicionar, aoRemover }: EditorDeListaProps) {
  const [texto, setTexto] = useState("");
  const [erroLocal, setErroLocal] = useState<string | undefined>();

  function adicionar() {
    const recusa = aoAdicionar(texto);
    setErroLocal(recusa);
    if (!recusa) setTexto("");
  }

  return (
    <fieldset className="emp-lista">
      <legend className="app-subtitulo">{titulo}</legend>
      <p className="adm-nota">{ajuda}</p>
      {itens.length > 0 && (
        <ul className="emp-fichas" aria-label={titulo}>
          {itens.map((item, i) => (
            <li key={item} className="emp-ficha">
              <span>{item}</span>
              <button
                type="button"
                className="emp-ficha-x"
                aria-label={`Remover ${item}`}
                disabled={desabilitado}
                title={desabilitado ? DICA_SOMENTE_LEITURA : undefined}
                onClick={() => aoRemover(i)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="emp-nova">
        <Campo
          ref={campoRef as (el: HTMLInputElement | null) => void}
          rotulo={rotuloDoCampo}
          value={texto}
          erro={erroLocal ?? erro}
          maxLength={LIMITES_DAS_CONFIGURACOES.tamanhoDoItem}
          autoComplete="off"
          disabled={desabilitado}
          onChange={(e) => {
            setTexto(e.target.value);
            setErroLocal(undefined);
          }}
          onKeyDown={(e) => {
            // Enter aqui adiciona o item, não salva o formulário inteiro.
            if (e.key === "Enter") {
              e.preventDefault();
              adicionar();
            }
          }}
        />
        <Botao variante="secundario" icone={<Plus size={18} aria-hidden="true" />} onClick={adicionar} disabled={desabilitado}>
          {rotuloDoBotao}
        </Botao>
      </div>
    </fieldset>
  );
}

/** Estados atendidos, dias para lead parado, origens, motivos de perda e validade do convite. */
export function Configuracoes({ salvas }: { salvas: ConfiguracoesDaEmpresa }) {
  const { somenteLeitura } = useSessao();
  const atualizar = useUpdateEmpresa();
  const { aposAjustes } = useAposGravarEmpresa();
  const { guardar, focar } = useFoco<Alvo>();
  const [campos, setCampos] = useState<CamposDasConfiguracoes>(() => camposDasConfiguracoes(salvas));
  const [erros, setErros] = useState<ErrosDasConfiguracoes>({});
  const [geral, setGeral] = useState<string | null>(null);
  const [gravada, setGravada] = useState(false);

  const { enviar, ocupado } = useEnvioUnico(async (dados: ConfiguracoesDaEmpresa) => {
    await atualizar.mutateAsync({ data: { configuracoes: dados } });
    await aposAjustes();
    return true;
  });

  const mudou = mudouAsConfiguracoes(campos, salvas);
  const desabilitado = somenteLeitura;

  const mudar = <C extends keyof CamposDasConfiguracoes>(campo: C, valor: CamposDasConfiguracoes[C]) => {
    setCampos((c) => ({ ...c, [campo]: valor }));
    setErros((e) => ({ ...e, [campo]: undefined }));
    setGravada(false);
  };

  const adicionar = (campo: Lista) => (texto: string) => {
    const r = adicionarItem(campos[campo], texto);
    if (r.erro) return r.erro;
    mudar(campo, r.lista);
    return undefined;
  };

  async function submeter(evento: FormEvent) {
    evento.preventDefault();
    setGeral(null);
    const resultado = validarConfiguracoes(campos);
    setErros(resultado.erros);
    if (!resultado.dados) {
      const primeiro = (Object.keys(resultado.erros) as (keyof CamposDasConfiguracoes)[])[0];
      focar(primeiro === "origensLead" ? "novaOrigem" : primeiro === "motivosPerda" ? "novoMotivo" : primeiro);
      return;
    }
    try {
      if (await enviar(resultado.dados)) {
        setCampos(camposDasConfiguracoes(resultado.dados));
        setGravada(true);
      }
    } catch (e) {
      setGeral(codigoDoErro(e) === "corpo_invalido" ? "O servidor recusou estes valores. Confira os limites e tente de novo." : mensagemDoErro(e));
      focar("geral");
    }
  }

  return (
    <Cartao titulo="Configurações">
      <form className="adm-formulario" onSubmit={submeter} noValidate>
        {geral && (
          <p ref={guardar("geral")} className="adm-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
            {geral}
          </p>
        )}

        <fieldset className="emp-lista">
          <legend className="app-subtitulo">Estados atendidos</legend>
          <p className="adm-nota">
            Marque os estados em que a empresa atende. Sem nenhum marcado, vale o Brasil todo.
          </p>
          <div className="emp-ufs" role="group" aria-label="Estados atendidos">
            {UFS.map((uf, i) => (
              <label key={uf} className="emp-uf">
                <input
                  ref={i === 0 ? (guardar("estadosAtendidos") as (el: HTMLInputElement | null) => void) : undefined}
                  type="checkbox"
                  checked={campos.estadosAtendidos.includes(uf)}
                  disabled={desabilitado}
                  onChange={() => mudar("estadosAtendidos", alternarEstado(campos.estadosAtendidos, uf))}
                />
                <span>{uf}</span>
              </label>
            ))}
          </div>
          {erros.estadosAtendidos && (
            <p className="app-campo-erro" role="alert">
              {erros.estadosAtendidos}
            </p>
          )}
        </fieldset>

        <div className="adm-duas">
          <Campo
            ref={guardar("diasLeadParado") as (el: HTMLInputElement | null) => void}
            rotulo="Dias para lead parado"
            inputMode="numeric"
            value={campos.diasLeadParado}
            erro={erros.diasLeadParado}
            ajuda="Depois de tantos dias sem movimento, o lead aparece como parado."
            autoComplete="off"
            disabled={desabilitado}
            onChange={(e) => mudar("diasLeadParado", e.target.value)}
          />
          <Campo
            ref={guardar("validadeConviteDias") as (el: HTMLInputElement | null) => void}
            rotulo="Validade do convite (dias)"
            inputMode="numeric"
            value={campos.validadeConviteDias}
            erro={erros.validadeConviteDias}
            ajuda="Vale para os convites criados daqui em diante."
            autoComplete="off"
            disabled={desabilitado}
            onChange={(e) => mudar("validadeConviteDias", e.target.value)}
          />
        </div>

        <EditorDeLista
          titulo="Origens dos leads"
          ajuda="As opções de origem ao cadastrar um lead."
          itens={campos.origensLead}
          erro={erros.origensLead}
          rotuloDoCampo="Nova origem"
          rotuloDoBotao="Adicionar origem"
          desabilitado={desabilitado}
          campoRef={guardar("novaOrigem")}
          aoAdicionar={adicionar("origensLead")}
          aoRemover={(i) => mudar("origensLead", removerItem(campos.origensLead, i))}
        />
        <EditorDeLista
          titulo="Motivos de perda"
          ajuda="Um deles é exigido ao marcar um lead como perdido."
          itens={campos.motivosPerda}
          erro={erros.motivosPerda}
          rotuloDoCampo="Novo motivo de perda"
          rotuloDoBotao="Adicionar motivo"
          desabilitado={desabilitado}
          campoRef={guardar("novoMotivo")}
          aoAdicionar={adicionar("motivosPerda")}
          aoRemover={(i) => mudar("motivosPerda", removerItem(campos.motivosPerda, i))}
        />
        <p className="adm-nota">
          Tirar uma origem ou um motivo da lista não muda os leads que já o usam: eles continuam com o valor que têm. Só deixa
          de ser possível escolhê-lo em leads novos e em novas perdas.
        </p>

        {gravada && !mudou && <Aviso tom="verde" papel="status">Configurações salvas.</Aviso>}
        <div className="adm-acoes">
          <Botao
            type="submit"
            ocupado={ocupado}
            disabled={somenteLeitura || !mudou}
            title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
          >
            Salvar configurações
          </Botao>
          {mudou && (
            <Botao
              variante="secundario"
              disabled={ocupado}
              onClick={() => {
                setCampos(camposDasConfiguracoes(salvas));
                setErros({});
                setGeral(null);
              }}
            >
              Descartar
            </Botao>
          )}
        </div>
      </form>
    </Cartao>
  );
}
