import { useState } from "react";
import { Link, useParams } from "wouter";
import { ArrowLeft, Pencil } from "lucide-react";
import { getGetGeradorQueryKey, useGetGerador, type GeradorDetalhe } from "@workspace/api-client-react";
import { Botao, BotaoLink, Carregando, Cartao, ErroDeTela, Etiqueta, Pagina, useTelaGrande } from "../../componentes";
import { statusDoErro } from "../../lib/erros";
import { percentual, telefone } from "../../lib/formato";
import { pode } from "../../lib/permissoes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import { formatarDocumento } from "../clientes/documento";
import { situacaoDoCadastro } from "./apresentacao";
import { FormularioDeGerador } from "./FormularioDeGerador";
import { Usinas } from "./Usinas";
import "./geradores.css";

function Voltar() {
  return (
    <Link href="/geradores" className="ger-voltar">
      <ArrowLeft size={18} aria-hidden="true" />
      Geradores
    </Link>
  );
}

function NaoEncontrado() {
  return (
    <Pagina titulo="Gerador não encontrado">
      <p>Este gerador não existe nesta empresa.</p>
      <div>
        <BotaoLink para="/geradores">Voltar para os geradores</BotaoLink>
      </div>
    </Pagina>
  );
}

function Dado({ rotulo, valor }: { rotulo: string; valor: string | null | undefined }) {
  return (
    <div className="ger-dado">
      <dt>{rotulo}</dt>
      <dd>{valor && valor.trim() ? valor : "—"}</dd>
    </div>
  );
}

function Dados({ gerador }: { gerador: GeradorDetalhe }) {
  const { somenteLeitura } = useSessao();
  const [editando, setEditando] = useState(false);
  return (
    <Cartao
      titulo="Dados"
      acoes={
        <Botao
          variante="secundario"
          icone={<Pencil size={16} aria-hidden="true" />}
          onClick={() => setEditando(true)}
          disabled={somenteLeitura}
          title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
        >
          Editar
        </Botao>
      }
    >
      <dl className="ger-dados">
        <Dado rotulo="CNPJ" valor={gerador.cnpj ? formatarDocumento(gerador.cnpj) : null} />
        <Dado rotulo="Contato" valor={gerador.contatoNome} />
        <Dado rotulo="E-mail do contato" valor={gerador.contatoEmail} />
        <Dado rotulo="Telefone do contato" valor={gerador.contatoTelefone ? telefone(gerador.contatoTelefone) : null} />
        <Dado rotulo="Margem padrão" valor={percentual(gerador.margemPadrao, 2)} />
        <Dado rotulo="Piso de spread padrão" valor={percentual(gerador.pisoSpreadPadrao, 2)} />
      </dl>
      <p className="ger-nota">As usinas sem margem ou piso próprios usam estes valores.</p>
      <FormularioDeGerador gerador={gerador} aberta={editando} aoFechar={() => setEditando(false)} />
    </Cartao>
  );
}

function Ficha({ gerador }: { gerador: GeradorDetalhe }) {
  const grande = useTelaGrande();
  const situacao = situacaoDoCadastro(gerador.situacao, "gerador");
  return (
    <Pagina titulo={gerador.nome}>
      <div className="ger-pilha">
        <Voltar />
        <div className="ger-etiquetas" aria-label="Situação do gerador">
          <Etiqueta tom={situacao.tom}>{situacao.rotulo}</Etiqueta>
        </div>
        {grande ? (
          <div className="ger-colunas">
            <div className="ger-coluna">
              <Dados gerador={gerador} />
            </div>
            <div className="ger-coluna">
              <Usinas gerador={gerador} />
            </div>
          </div>
        ) : (
          <>
            <Dados gerador={gerador} />
            <Usinas gerador={gerador} />
          </>
        )}
      </div>
    </Pagina>
  );
}

/** A ficha do gerador: dados, margem e piso padrão e as usinas dele. */
export default function Gerador({ titulo: _titulo }: { titulo: string }) {
  const { perfil } = useSessao();
  const parametros = useParams<{ id: string }>();
  const id = Number(parametros.id);
  const idValido = Number.isInteger(id) && id > 0;
  const consulta = useGetGerador(idValido ? id : 0, {
    query: { queryKey: getGetGeradorQueryKey(idValido ? id : 0), enabled: idValido && pode(perfil, "cadastros.ver") },
  });

  if (!idValido) return <NaoEncontrado />;
  if (consulta.isLoading) return <Carregando rotulo="Abrindo o gerador…" />;
  if (consulta.isError) {
    const status = statusDoErro(consulta.error);
    if (status === 404 || status === 400) return <NaoEncontrado />;
    return <ErroDeTela erro={consulta.error} tentarDeNovo={() => void consulta.refetch()} />;
  }
  if (!consulta.data) return <Carregando rotulo="Abrindo o gerador…" />;
  // `key`: ao ir de um gerador para outro, nenhuma folha ou formulário guarda o estado do anterior.
  return <Ficha key={consulta.data.id} gerador={consulta.data} />;
}
