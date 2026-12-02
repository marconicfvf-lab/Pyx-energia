import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Plus, Search, Users } from "lucide-react";
import { Link, useLocation, useSearch } from "wouter";
import {
  getGetClienteQueryKey,
  getListMembrosQueryKey,
  useGetCliente,
  useListClientes,
  useListMembros,
  type Cliente,
} from "@workspace/api-client-react";
import {
  Botao,
  BotaoFlutuante,
  Carregando,
  ErroDeTela,
  EstadoVazio,
  Etiqueta,
  Pagina,
  useTelaGrande,
} from "../../componentes";
import { pode } from "../../lib/permissoes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import { nomeDoResponsavel, rotuloDeUnidades, situacaoDoCliente } from "./apresentacao";
import { documentoParaExibir } from "./documento";
import { escreverFiltros, lerFiltros, parametrosDaConsulta, type Filtros } from "./filtros";
import { FormularioDeCliente } from "./FormularioDeCliente";
import "./clientes.css";

const ATRASO_DA_BUSCA_MS = 350;
const TAMANHO_DO_BLOCO = 50;

/** A lista não traz as unidades: a contagem vem da ficha de cada linha (a mesma consulta que a ficha usa). */
function useNumeroDeUnidades(id: number): { texto: string; numero: number | null } {
  const ficha = useGetCliente(id, { query: { queryKey: getGetClienteQueryKey(id), staleTime: 30_000 } });
  if (ficha.data) return { texto: rotuloDeUnidades(ficha.data.unidades.length), numero: ficha.data.unidades.length };
  return { texto: ficha.isError ? "—" : "…", numero: null };
}

interface LinhaProps {
  cliente: Cliente;
  /** Só o administrador vê o nome do responsável (o vendedor só enxerga os clientes dele). */
  mostrarResponsavel: boolean;
  responsavel: string;
}

function CartaoDeCliente({ cliente, mostrarResponsavel, responsavel }: LinhaProps) {
  const { perfil } = useSessao();
  const unidades = useNumeroDeUnidades(cliente.id);
  const situacao = situacaoDoCliente(cliente.situacao);
  const rodape = [mostrarResponsavel ? responsavel : null, unidades.texto].filter(Boolean).join(" · ");
  return (
    <Link href={`/clientes/${cliente.id}`} className="cli-cartao">
      <div className="cli-cartao-topo">
        <h3 className="cli-cartao-nome">{cliente.nome}</h3>
        <Etiqueta tom={situacao.tom}>{situacao.rotulo}</Etiqueta>
      </div>
      <p className="cli-cartao-doc">{documentoParaExibir(cliente.cpfCnpj, { onde: "lista", perfil })}</p>
      <p className="cli-cartao-rodape">{rodape}</p>
    </Link>
  );
}

function LinhaDaTabela({ cliente, mostrarResponsavel, responsavel }: LinhaProps) {
  const { perfil } = useSessao();
  const unidades = useNumeroDeUnidades(cliente.id);
  const situacao = situacaoDoCliente(cliente.situacao);
  return (
    <tr>
      <td>
        <Link href={`/clientes/${cliente.id}`} className="cli-tabela-nome">
          {cliente.nome}
        </Link>
      </td>
      <td>{documentoParaExibir(cliente.cpfCnpj, { onde: "lista", perfil })}</td>
      <td>
        <Etiqueta tom={situacao.tom}>{situacao.rotulo}</Etiqueta>
      </td>
      {mostrarResponsavel && <td>{responsavel}</td>}
      <td data-numero="">{unidades.numero ?? unidades.texto}</td>
    </tr>
  );
}

/** A busca digitada espera um instante antes de ir para a URL (e vai na hora com Enter). */
function CampoDeBusca({ valor, aoMudar }: { valor: string; aoMudar: (texto: string) => void }) {
  const [texto, setTexto] = useState(valor);
  const ultimoEnviado = useRef(valor);

  // Mudança que veio de fora (limpar filtros, voltar no histórico) chega ao campo; a que o
  // próprio campo enviou não, para não apagar o que a pessoa continuou digitando.
  useEffect(() => {
    if (valor !== ultimoEnviado.current) {
      ultimoEnviado.current = valor;
      setTexto(valor);
    }
  }, [valor]);

  const enviar = (novo: string) => {
    if (novo === ultimoEnviado.current) return;
    ultimoEnviado.current = novo;
    aoMudar(novo);
  };

  useEffect(() => {
    const espera = setTimeout(() => enviar(texto), ATRASO_DA_BUSCA_MS);
    return () => clearTimeout(espera);
    // `enviar` só usa a ref e `aoMudar`; o que importa aqui é o texto.
  }, [texto]);

  const submeter = (e: FormEvent) => {
    e.preventDefault();
    enviar(texto);
  };

  return (
    <form className="cli-busca" role="search" onSubmit={submeter}>
      <Search size={18} aria-hidden="true" />
      <input
        type="search"
        className="app-controle"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder="Nome ou CPF/CNPJ"
        aria-label="Buscar por nome ou CPF/CNPJ"
        enterKeyHint="search"
        autoComplete="off"
        maxLength={120}
      />
    </form>
  );
}

const OPCOES_DE_SITUACAO: readonly { id: Filtros["situacao"]; rotulo: string }[] = [
  { id: "todas", rotulo: "Todos" },
  { id: "em_adesao", rotulo: "Em adesão" },
  { id: "ativo", rotulo: "Ativos" },
  { id: "inativo", rotulo: "Inativos" },
];

export default function Clientes({ titulo }: { titulo: string }) {
  const { perfil, somenteLeitura, usuario } = useSessao();
  const administrador = pode(perfil, "cliente.gravar");
  const grande = useTelaGrande();
  const [, navegar] = useLocation();
  const search = useSearch();
  const [novoAberto, setNovoAberto] = useState(false);
  const [limite, setLimite] = useState(TAMANHO_DO_BLOCO);

  const filtros = useMemo(() => lerFiltros(search), [search]);
  const mudar = (parcial: Partial<Filtros>) => {
    setLimite(TAMANHO_DO_BLOCO);
    navegar(`/clientes${escreverFiltros({ ...filtros, ...parcial })}`, { replace: true });
  };

  const lista = useListClientes(parametrosDaConsulta(filtros));
  const membros = useListMembros({ query: { queryKey: getListMembrosQueryKey(), enabled: administrador } });
  const filtrando = filtros.busca.trim() !== "" || filtros.situacao !== "todas";

  const responsavelDe = (c: Cliente) =>
    nomeDoResponsavel(c.responsavelMembroId, { perfil, membros: membros.data, nomeDoUsuario: usuario.nome });

  const clientes = lista.data ?? [];
  const subtitulo = lista.data
    ? clientes.length === 1
      ? filtrando
        ? "1 cliente encontrado"
        : "1 cliente"
      : `${clientes.length} clientes${filtrando ? " encontrados" : ""}`
    : undefined;

  const novoCliente = grande && administrador && (
    <Botao
      icone={<Plus size={18} aria-hidden="true" />}
      onClick={() => setNovoAberto(true)}
      disabled={somenteLeitura}
      title={somenteLeitura ? DICA_SOMENTE_LEITURA : undefined}
    >
      Novo cliente
    </Botao>
  );

  let conteudo;
  if (lista.isLoading) conteudo = <Carregando rotulo="Carregando clientes…" />;
  else if (lista.isError) conteudo = <ErroDeTela erro={lista.error} tentarDeNovo={() => void lista.refetch()} />;
  else if (clientes.length === 0) {
    conteudo = filtrando ? (
      <EstadoVazio
        icone={<Users size={28} />}
        titulo="Nenhum cliente com esses filtros"
        texto="Tente outro nome ou documento, ou tire algum filtro."
        acao={
          <Botao variante="secundario" onClick={() => mudar({ busca: "", situacao: "todas" })}>
            Limpar filtros
          </Botao>
        }
      />
    ) : (
      <EstadoVazio
        icone={<Users size={28} />}
        titulo="Nenhum cliente ainda"
        texto={
          administrador
            ? "Converta um lead que fechou contrato ou cadastre o cliente aqui."
            : "Os clientes que você acompanha aparecem aqui."
        }
        acao={
          administrador ? (
            <Botao onClick={() => setNovoAberto(true)} disabled={somenteLeitura} icone={<Plus size={18} aria-hidden="true" />}>
              Novo cliente
            </Botao>
          ) : undefined
        }
      />
    );
  } else {
    const visiveis = clientes.slice(0, limite);
    const maisBotao = clientes.length > limite && (
      <div className="cli-mais">
        <Botao variante="secundario" onClick={() => setLimite((n) => n + TAMANHO_DO_BLOCO)}>
          Mostrar mais ({clientes.length - limite})
        </Botao>
      </div>
    );
    conteudo = grande ? (
      <div className="cli-pilha">
        <div className="cli-tabela-caixa">
          <table className="cli-tabela">
            <caption className="app-so-leitor">Clientes</caption>
            <thead>
              <tr>
                <th scope="col">Nome</th>
                <th scope="col">Documento</th>
                <th scope="col">Situação</th>
                {administrador && <th scope="col">Responsável</th>}
                <th scope="col">Unidades</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((c) => (
                <LinhaDaTabela key={c.id} cliente={c} mostrarResponsavel={administrador} responsavel={responsavelDe(c)} />
              ))}
            </tbody>
          </table>
        </div>
        {maisBotao}
      </div>
    ) : (
      <div className="cli-pilha">
        <ul className="cli-lista" aria-label="Clientes">
          {visiveis.map((c) => (
            <li key={c.id}>
              <CartaoDeCliente cliente={c} mostrarResponsavel={administrador} responsavel={responsavelDe(c)} />
            </li>
          ))}
        </ul>
        {maisBotao}
      </div>
    );
  }

  return (
    <Pagina titulo={titulo} subtitulo={subtitulo} acoes={novoCliente || undefined}>
      <div className="cli-pilha">
        <CampoDeBusca valor={filtros.busca} aoMudar={(busca) => mudar({ busca })} />
        <div className="cli-situacoes" role="group" aria-label="Situação do cliente">
          {OPCOES_DE_SITUACAO.map((o) => (
            <button
              key={o.id}
              type="button"
              className="cli-situacao"
              aria-pressed={filtros.situacao === o.id}
              onClick={() => mudar({ situacao: o.id })}
            >
              {o.rotulo}
            </button>
          ))}
        </div>
        {conteudo}
      </div>
      {administrador && (
        <FormularioDeCliente
          aberta={novoAberto}
          aoFechar={() => setNovoAberto(false)}
          aoGravar={(c) => navegar(`/clientes/${c.id}`)}
        />
      )}
      {!grande && administrador && (
        <BotaoFlutuante
          rotulo="Novo cliente"
          aoClicar={() => setNovoAberto(true)}
          desabilitado={somenteLeitura}
          dica={DICA_SOMENTE_LEITURA}
        />
      )}
    </Pagina>
  );
}
