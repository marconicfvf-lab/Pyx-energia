import { getGetEuQueryKey, useGetEu } from "@workspace/api-client-react";
import { Aviso, Cartao, Carregando, ErroDeTela, Pagina } from "../../componentes";
import { useSessao } from "../../sessao/Sessao";
import { Configuracoes } from "./Configuracoes";
import { lerConfiguracoesCompletas } from "./configuracoes";
import { EntidadesFaturadoras } from "./EntidadesFaturadoras";
import { Marca } from "./Marca";
import "../administracao.css";
import "./empresa.css";

/** A empresa (só administrador): dados, marca com prévia, configurações e entidades faturadoras. */
export default function Empresa({ titulo }: { titulo: string }) {
  const { empresa } = useSessao();
  // O objeto completo das configurações vem do `/eu` (a sessão guarda só o que as outras telas usam).
  const eu = useGetEu({ query: { queryKey: getGetEuQueryKey() } });
  const salvas = lerConfiguracoesCompletas(eu.data?.empresaAtiva?.configuracoes);

  return (
    <Pagina titulo={titulo} subtitulo={empresa.nome}>
      <div className="adm-pilha emp-coluna">
        <Cartao titulo="Dados da empresa">
          <dl className="emp-dados">
            <div>
              <dt>Nome</dt>
              <dd>{empresa.nome}</dd>
            </div>
            <div>
              <dt>Identificador</dt>
              <dd>Empresa nº {empresa.id}</dd>
            </div>
          </dl>
          <p className="adm-nota">O nome e o plano da empresa são alterados pela equipe da plataforma.</p>
        </Cartao>
        <Marca />
        {eu.isLoading ? (
          <Carregando rotulo="Carregando configurações…" />
        ) : eu.isError ? (
          <ErroDeTela erro={eu.error} tentarDeNovo={() => void eu.refetch()} />
        ) : salvas ? (
          <Configuracoes salvas={salvas} />
        ) : (
          <Aviso tom="vermelho" papel="alert">
            Não foi possível ler as configurações da empresa. Atualize a página.
          </Aviso>
        )}
        <EntidadesFaturadoras />
      </div>
    </Pagina>
  );
}
