import { useState, type FormEvent } from "react";
import { Pencil, Plus } from "lucide-react";
import {
  getListEntidadesFaturadorasQueryKey,
  useCreateEntidadeFaturadora,
  useListEntidadesFaturadoras,
  useUpdateEntidadeFaturadora,
  type EntidadeFaturadora,
} from "@workspace/api-client-react";
import { Botao, Campo, Cartao, Carregando, ErroDeTela, EstadoVazio, Etiqueta, Folha } from "../../componentes";
import { codigoDoErro, mensagemDoErro } from "../../lib/erros";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useEnvioUnico } from "../../lib/useEnvioUnico";
import { useSessao } from "../../sessao/Sessao";
import { formatarDocumento, mascararEntrada } from "../clientes/documento";
import { useFoco } from "../../lib/useFoco";
import {
  alvoDaRecusaDaEntidade,
  camposDaEntidade,
  CAMPOS_VAZIOS_DA_ENTIDADE,
  LIMITE_DO_NOME_DA_ENTIDADE,
  rotuloDoTipo,
  validarEntidade,
  type AlvoDaEntidade,
  type CamposDaEntidade,
  type ErrosDaEntidade,
} from "./entidades";
import { useAposGravarEmpresa } from "./useAposGravarEmpresa";

interface FolhaDaEntidadeProps {
  /** Sem entidade: cadastro de uma cooperativa. Com entidade: edição. */
  entidade?: EntidadeFaturadora;
  aberta: boolean;
  aoFechar: () => void;
}

function FolhaDaEntidade({ entidade, aberta, aoFechar }: FolhaDaEntidadeProps) {
  const criar = useCreateEntidadeFaturadora();
  const atualizar = useUpdateEntidadeFaturadora();
  const { aposEntidade } = useAposGravarEmpresa();
  const { guardar, focar } = useFoco<AlvoDaEntidade>();
  const [campos, setCampos] = useState<CamposDaEntidade>(() => (entidade ? camposDaEntidade(entidade) : CAMPOS_VAZIOS_DA_ENTIDADE));
  const [erros, setErros] = useState<ErrosDaEntidade>({});
  const [geral, setGeral] = useState<string | null>(null);

  const [anterior, setAnterior] = useState(aberta);
  if (aberta !== anterior) {
    setAnterior(aberta);
    if (aberta) {
      setCampos(entidade ? camposDaEntidade(entidade) : CAMPOS_VAZIOS_DA_ENTIDADE);
      setErros({});
      setGeral(null);
    }
  }

  const { enviar, ocupado } = useEnvioUnico(async (corpo: Parameters<typeof criar.mutateAsync>[0]["data"] | Parameters<typeof atualizar.mutateAsync>[0]["data"]) => {
    if (entidade) await atualizar.mutateAsync({ id: entidade.id, data: corpo });
    else await criar.mutateAsync({ data: corpo as Parameters<typeof criar.mutateAsync>[0]["data"] });
    await aposEntidade();
    return true;
  });

  async function submeter(evento: FormEvent) {
    evento.preventDefault();
    setGeral(null);
    const resultado = entidade ? validarEntidade(campos, { modo: "editar", original: entidade }) : validarEntidade(campos, { modo: "criar" });
    setErros(resultado.erros);
    if (!resultado.dados) {
      focar(resultado.erros.nome ? "nome" : "cnpj");
      return;
    }
    if (entidade && Object.keys(resultado.dados).length === 0) {
      aoFechar();
      return;
    }
    try {
      if (await enviar(resultado.dados)) aoFechar();
    } catch (e) {
      const alvo = alvoDaRecusaDaEntidade(codigoDoErro(e));
      const mensagem = mensagemDoErro(e);
      if (alvo === "geral") {
        setGeral(mensagem);
        focar("geral");
      } else {
        setErros({ [alvo]: mensagem });
        focar(alvo);
      }
    }
  }

  const id = entidade ? `editar-entidade-${entidade.id}` : "nova-entidade";
  return (
    <Folha
      aberta={aberta}
      aoMudar={(a) => !a && !ocupado && aoFechar()}
      titulo={entidade ? "Editar entidade faturadora" : "Nova entidade faturadora"}
      descricao={entidade ? undefined : "Cooperativa ou outra empresa que emite a cobrança dos seus clientes."}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao type="submit" form={id} ocupado={ocupado}>
            {entidade ? "Salvar" : "Cadastrar"}
          </Botao>
        </>
      }
    >
      <form id={id} className="adm-formulario" onSubmit={submeter} noValidate>
        {geral && (
          <p ref={guardar("geral")} className="adm-aviso" data-tom="vermelho" role="alert" tabIndex={-1}>
            {geral}
          </p>
        )}
        <Campo
          ref={guardar("nome")}
          rotulo="Nome da entidade"
          value={campos.nome}
          erro={erros.nome}
          maxLength={LIMITE_DO_NOME_DA_ENTIDADE}
          autoComplete="off"
          onChange={(e) => {
            setCampos((c) => ({ ...c, nome: e.target.value }));
            setErros((er) => ({ ...er, nome: undefined }));
          }}
        />
        <Campo
          ref={guardar("cnpj")}
          rotulo="CNPJ (opcional)"
          inputMode="numeric"
          value={campos.cnpj}
          erro={erros.cnpj}
          autoComplete="off"
          onChange={(e) => {
            setCampos((c) => ({ ...c, cnpj: mascararEntrada(e.target.value) }));
            setErros((er) => ({ ...er, cnpj: undefined }));
          }}
        />
      </form>
    </Folha>
  );
}

/** Quem emite a cobrança dos clientes. A própria da empresa já existe; o administrador acrescenta cooperativas. */
export function EntidadesFaturadoras() {
  const { somenteLeitura } = useSessao();
  const lista = useListEntidadesFaturadoras({ query: { queryKey: getListEntidadesFaturadorasQueryKey() } });
  const [novaAberta, setNovaAberta] = useState(false);
  const [editando, setEditando] = useState<EntidadeFaturadora | null>(null);
  const [ultima, setUltima] = useState<EntidadeFaturadora | null>(null);
  const editar = (e: EntidadeFaturadora) => {
    setUltima(e);
    setEditando(e);
  };

  const dica = somenteLeitura ? DICA_SOMENTE_LEITURA : undefined;
  return (
    <Cartao
      titulo="Entidades faturadoras"
      acoes={
        <Botao variante="secundario" icone={<Plus size={18} aria-hidden="true" />} onClick={() => setNovaAberta(true)} disabled={somenteLeitura} title={dica}>
          Nova entidade
        </Botao>
      }
    >
      <div className="adm-pilha">
        <p className="adm-nota">Cada cliente é cobrado por uma entidade. A entidade própria da empresa já vem cadastrada.</p>
        {lista.isLoading ? (
          <Carregando rotulo="Carregando entidades…" />
        ) : lista.isError ? (
          <ErroDeTela erro={lista.error} tentarDeNovo={() => void lista.refetch()} />
        ) : (lista.data ?? []).length === 0 ? (
          <EstadoVazio titulo="Nenhuma entidade faturadora" />
        ) : (
          <ul className="adm-lista" aria-label="Entidades faturadoras">
            {(lista.data ?? []).map((e) => (
              <li key={e.id}>
                <div className="adm-item">
                  <div className="adm-item-topo">
                    <h3 className="adm-item-nome">{e.nome}</h3>
                    <Etiqueta tom={e.tipo === "propria" ? "verde" : "neutro"}>{rotuloDoTipo(e.tipo)}</Etiqueta>
                  </div>
                  <p className="adm-item-linha">{e.cnpj ? formatarDocumento(e.cnpj) : "Sem CNPJ informado"}</p>
                  <div className="adm-acoes">
                    <Botao
                      variante="secundario"
                      icone={<Pencil size={16} aria-hidden="true" />}
                      onClick={() => editar(e)}
                      disabled={somenteLeitura}
                      title={dica}
                      aria-label={`Editar ${e.nome}`}
                    >
                      Editar
                    </Botao>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <FolhaDaEntidade aberta={novaAberta} aoFechar={() => setNovaAberta(false)} />
      {ultima && <FolhaDaEntidade key={ultima.id} entidade={ultima} aberta={editando !== null} aoFechar={() => setEditando(null)} />}
    </Cartao>
  );
}
