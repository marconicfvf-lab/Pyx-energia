import { useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import {
  getGetClienteQueryKey,
  getListEntidadesFaturadorasQueryKey,
  getListMembrosQueryKey,
  useExcluirCliente,
  useGetCliente,
  useListEntidadesFaturadoras,
  useListMembros,
  type ClienteDetalhe,
} from "@workspace/api-client-react";
import { Botao, BotaoLink, Carregando, Cartao, Confirmacao, ErroDeTela, Etiqueta, Pagina, useTelaGrande } from "../../componentes";
import { statusDoErro } from "../../lib/erros";
import { data as formatarData, telefone } from "../../lib/formato";
import { pode } from "../../lib/permissoes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import { descricaoDoTipoDePessoa, nomeDoResponsavel, situacaoDoCliente } from "./apresentacao";
import { documentoParaExibir } from "./documento";
import { FormularioDeCliente } from "./FormularioDeCliente";
import { Unidades } from "./Unidades";
import { useAposGravarCliente } from "./useAposGravarCliente";
import "./clientes.css";

function Voltar() {
  return (
    <Link href="/clientes" className="cli-voltar">
      <ArrowLeft size={18} aria-hidden="true" />
      Clientes
    </Link>
  );
}

function NaoEncontrado() {
  return (
    <Pagina titulo="Cliente não encontrado">
      <p>Este cliente não existe ou não está na sua carteira.</p>
      <div>
        <BotaoLink para="/clientes">Voltar para os clientes</BotaoLink>
      </div>
    </Pagina>
  );
}

function Dado({ rotulo, valor, largo }: { rotulo: string; valor: string | null | undefined; largo?: boolean }) {
  return (
    <div className="cli-dado" data-largo={largo ? "" : undefined}>
      <dt>{rotulo}</dt>
      <dd>{valor && valor.trim() ? valor : "—"}</dd>
    </div>
  );
}

function Dados({ cliente }: { cliente: ClienteDetalhe }) {
  const { perfil, somenteLeitura, usuario } = useSessao();
  const administrador = pode(perfil, "cliente.gravar");
  const [editando, setEditando] = useState(false);
  // Só o administrador lista a equipe e as entidades faturadoras; o vendedor só enxerga os
  // clientes em que ele é o responsável (por isso o nome dele basta).
  const membros = useListMembros({ query: { queryKey: getListMembrosQueryKey(), enabled: administrador } });
  const entidades = useListEntidadesFaturadoras({
    query: { queryKey: getListEntidadesFaturadorasQueryKey(), enabled: administrador },
  });
  const entidade = entidades.data?.find((e) => e.id === cliente.entidadeFaturadoraId);

  return (
    <Cartao
      titulo="Dados"
      acoes={
        administrador && (
          <Botao
            variante="secundario"
            icone={<Pencil size={16} aria-hidden="true" />}
            onClick={() => setEditando(true)}
            disabled={somenteLeitura}
            title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
          >
            Editar
          </Botao>
        )
      }
    >
      <dl className="cli-dados">
        <Dado rotulo="Tipo de cliente" valor={descricaoDoTipoDePessoa(cliente.tipoPessoa)} />
        <Dado rotulo="CPF ou CNPJ" valor={documentoParaExibir(cliente.cpfCnpj, { onde: "ficha", perfil })} />
        <Dado rotulo="E-mail" valor={cliente.email} />
        <Dado rotulo="Telefone" valor={cliente.telefone ? telefone(cliente.telefone) : null} />
        <Dado
          rotulo="Responsável"
          valor={nomeDoResponsavel(cliente.responsavelMembroId, {
            perfil,
            membros: membros.data,
            nomeDoUsuario: usuario.nome,
          })}
        />
        {administrador && <Dado rotulo="Entidade faturadora" valor={entidades.data ? (entidade?.nome ?? "Não encontrada") : "…"} />}
        <Dado rotulo="Cliente desde" valor={formatarData(cliente.criadoEm)} />
        <div className="cli-dado">
          <dt>Lead de origem</dt>
          <dd>
            {cliente.leadId === null ? (
              "Cadastrado direto, sem lead"
            ) : (
              <Link href={`/leads/${cliente.leadId}`} className="cli-link">
                Abrir o lead de origem
              </Link>
            )}
          </dd>
        </div>
      </dl>
      {administrador && <FormularioDeCliente cliente={cliente} aberta={editando} aoFechar={() => setEditando(false)} />}
    </Cartao>
  );
}

/** Excluir o cliente (só administrador): digitar o nome do cliente para confirmar. */
function Excluir({ cliente }: { cliente: ClienteDetalhe }) {
  const { somenteLeitura } = useSessao();
  const [aberta, setAberta] = useState(false);
  const [, navegar] = useLocation();
  const excluir = useExcluirCliente();
  const { aposExcluir } = useAposGravarCliente();

  return (
    <Cartao titulo="Excluir cliente">
      <p className="cli-nota" style={{ marginBottom: 12 }}>
        Apaga o cadastro do cliente e as unidades consumidoras dele. O lead de origem continua, mas, se estava em Cliente ativo,
        volta para Assinatura. Não dá para desfazer.
      </p>
      <Botao
        variante="perigo"
        icone={<Trash2 size={16} aria-hidden="true" />}
        onClick={() => setAberta(true)}
        disabled={somenteLeitura}
        title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
      >
        Excluir cliente
      </Botao>
      <Confirmacao
        aberta={aberta}
        aoFechar={() => setAberta(false)}
        titulo="Excluir este cliente?"
        texto={`${cliente.nome}${
          cliente.unidades.length === 0
            ? ""
            : cliente.unidades.length === 1
              ? " e a unidade consumidora dele"
              : ` e as ${cliente.unidades.length} unidades consumidoras dele`
        } saem do cadastro.${
          cliente.leadId === null ? "" : " O lead de origem continua; se estava em Cliente ativo, volta para Assinatura."
        } Não dá para desfazer.`}
        rotuloConfirmar="Excluir cliente"
        perigo
        exigirTexto={cliente.nome}
        aoConfirmar={async () => {
          await excluir.mutateAsync({ id: cliente.id });
          await aposExcluir({ id: cliente.id, leadId: cliente.leadId });
          navegar("/clientes", { replace: true });
        }}
      />
    </Cartao>
  );
}

function Ficha({ cliente }: { cliente: ClienteDetalhe }) {
  const { perfil } = useSessao();
  const grande = useTelaGrande();
  const situacao = situacaoDoCliente(cliente.situacao);
  const podeExcluir = pode(perfil, "cliente.gravar");

  return (
    <Pagina titulo={cliente.nome}>
      <div className="cli-pilha">
        <Voltar />
        <div className="cli-etiquetas" aria-label="Situação do cliente">
          <Etiqueta tom={situacao.tom}>{situacao.rotulo}</Etiqueta>
        </div>
        {grande ? (
          <div className="cli-colunas">
            <div className="cli-coluna">
              <Dados cliente={cliente} />
              {podeExcluir && <Excluir cliente={cliente} />}
            </div>
            <div className="cli-coluna">
              <Unidades cliente={cliente} />
            </div>
          </div>
        ) : (
          <>
            <Dados cliente={cliente} />
            <Unidades cliente={cliente} />
            {podeExcluir && <Excluir cliente={cliente} />}
          </>
        )}
      </div>
    </Pagina>
  );
}

/** A ficha do cliente: dados, responsável, lead de origem e unidades consumidoras. */
export default function Cliente({ titulo: _titulo }: { titulo: string }) {
  const parametros = useParams<{ id: string }>();
  const id = Number(parametros.id);
  const idValido = Number.isInteger(id) && id > 0;
  const consulta = useGetCliente(idValido ? id : 0, {
    query: { queryKey: getGetClienteQueryKey(idValido ? id : 0), enabled: idValido },
  });

  if (!idValido) return <NaoEncontrado />;
  if (consulta.isLoading) return <Carregando rotulo="Abrindo o cliente…" />;
  if (consulta.isError) {
    const status = statusDoErro(consulta.error);
    // 404: não existe ou não é da carteira de quem pergunta; 400: número impossível.
    if (status === 404 || status === 400) return <NaoEncontrado />;
    return <ErroDeTela erro={consulta.error} tentarDeNovo={() => void consulta.refetch()} />;
  }
  if (!consulta.data) return <Carregando rotulo="Abrindo o cliente…" />;
  // `key`: ao ir de um cliente para outro, nenhuma folha ou formulário guarda o estado do anterior.
  return <Ficha key={consulta.data.id} cliente={consulta.data} />;
}
