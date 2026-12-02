import { useState } from "react";
import { Plus, Sun } from "lucide-react";
import { Link, useLocation } from "wouter";
import { useListGeradores, getListGeradoresQueryKey, type Gerador } from "@workspace/api-client-react";
import { Botao, BotaoFlutuante, Carregando, ErroDeTela, EstadoVazio, Etiqueta, Pagina, useTelaGrande } from "../../componentes";
import { percentual, telefone } from "../../lib/formato";
import { pode } from "../../lib/permissoes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import { formatarDocumento } from "../clientes/documento";
import { situacaoDoCadastro } from "./apresentacao";
import { FormularioDeGerador } from "./FormularioDeGerador";
import "./geradores.css";

function CartaoDeGerador({ gerador }: { gerador: Gerador }) {
  const situacao = situacaoDoCadastro(gerador.situacao, "gerador");
  return (
    <Link href={`/geradores/${gerador.id}`} className="ger-cartao">
      <div className="ger-cartao-topo">
        <h3 className="ger-cartao-nome">{gerador.nome}</h3>
        <Etiqueta tom={situacao.tom}>{situacao.rotulo}</Etiqueta>
      </div>
      {gerador.cnpj && <p className="ger-cartao-doc">{formatarDocumento(gerador.cnpj)}</p>}
      <p className="ger-cartao-rodape">
        Margem {percentual(gerador.margemPadrao, 2)} · Piso {percentual(gerador.pisoSpreadPadrao, 2)}
      </p>
      {gerador.contatoNome && <p className="ger-cartao-rodape">{gerador.contatoNome}</p>}
    </Link>
  );
}

function LinhaDaTabela({ gerador }: { gerador: Gerador }) {
  const situacao = situacaoDoCadastro(gerador.situacao, "gerador");
  return (
    <tr>
      <td>
        <Link href={`/geradores/${gerador.id}`} className="ger-tabela-nome">
          {gerador.nome}
        </Link>
      </td>
      <td>{gerador.cnpj ? formatarDocumento(gerador.cnpj) : "—"}</td>
      <td>
        {gerador.contatoNome ?? "—"}
        {gerador.contatoTelefone && <span className="ger-suave"> · {telefone(gerador.contatoTelefone)}</span>}
      </td>
      <td data-numero="">{percentual(gerador.margemPadrao, 2)}</td>
      <td data-numero="">{percentual(gerador.pisoSpreadPadrao, 2)}</td>
      <td>
        <Etiqueta tom={situacao.tom}>{situacao.rotulo}</Etiqueta>
      </td>
    </tr>
  );
}

/** Os geradores da empresa (só administrador): quem é dono das usinas e a margem comercial padrão. */
export default function Geradores({ titulo }: { titulo: string }) {
  const { perfil, somenteLeitura } = useSessao();
  const administrador = pode(perfil, "cadastros.ver");
  const grande = useTelaGrande();
  const [, navegar] = useLocation();
  const [novoAberto, setNovoAberto] = useState(false);
  const lista = useListGeradores({ query: { queryKey: getListGeradoresQueryKey(), enabled: administrador } });

  const geradores = lista.data ?? [];
  const subtitulo = lista.data ? (geradores.length === 1 ? "1 gerador" : `${geradores.length} geradores`) : undefined;

  const novoGerador = grande && (
    <Botao
      icone={<Plus size={18} aria-hidden="true" />}
      onClick={() => setNovoAberto(true)}
      disabled={somenteLeitura}
      title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
    >
      Novo gerador
    </Botao>
  );

  let conteudo;
  if (lista.isLoading) conteudo = <Carregando rotulo="Carregando geradores…" />;
  else if (lista.isError) conteudo = <ErroDeTela erro={lista.error} tentarDeNovo={() => void lista.refetch()} />;
  else if (geradores.length === 0) {
    conteudo = (
      <EstadoVazio
        icone={<Sun size={28} />}
        titulo="Nenhum gerador ainda"
        texto="Cadastre a empresa dona das usinas solares, com a margem e o piso de spread que valem para ela."
        acao={
          <Botao onClick={() => setNovoAberto(true)} disabled={somenteLeitura} icone={<Plus size={18} aria-hidden="true" />}>
            Novo gerador
          </Botao>
        }
      />
    );
  } else if (grande) {
    conteudo = (
      <div className="ger-tabela-caixa">
        <table className="ger-tabela">
          <caption className="app-so-leitor">Geradores</caption>
          <thead>
            <tr>
              <th scope="col">Nome</th>
              <th scope="col">CNPJ</th>
              <th scope="col">Contato</th>
              <th scope="col" data-numero="">
                Margem padrão
              </th>
              <th scope="col" data-numero="">
                Piso de spread
              </th>
              <th scope="col">Situação</th>
            </tr>
          </thead>
          <tbody>
            {geradores.map((g) => (
              <LinhaDaTabela key={g.id} gerador={g} />
            ))}
          </tbody>
        </table>
      </div>
    );
  } else {
    conteudo = (
      <ul className="ger-lista" aria-label="Geradores">
        {geradores.map((g) => (
          <li key={g.id}>
            <CartaoDeGerador gerador={g} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <Pagina titulo={titulo} subtitulo={subtitulo} acoes={novoGerador || undefined}>
      <div className="ger-pilha">{conteudo}</div>
      {administrador && (
        <FormularioDeGerador
          aberta={novoAberto}
          aoFechar={() => setNovoAberto(false)}
          aoGravar={(g) => navegar(`/geradores/${g.id}`)}
        />
      )}
      {!grande && administrador && geradores.length > 0 && (
        <BotaoFlutuante
          rotulo="Novo gerador"
          aoClicar={() => setNovoAberto(true)}
          desabilitado={somenteLeitura}
          dica={DICA_SOMENTE_LEITURA}
        />
      )}
    </Pagina>
  );
}
