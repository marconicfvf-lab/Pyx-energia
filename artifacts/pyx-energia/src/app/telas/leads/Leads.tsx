import { useEffect, useMemo, useState, useCallback, type ReactNode } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useLocation, useSearch } from "wouter";
import {
  getListLeadsQueryKey,
  useGetLeadsResumo,
  useListLeads,
  useListMembros,
  getListMembrosQueryKey,
  type Lead,
  type ListLeadsParams,
} from "@workspace/api-client-react";
import {
  Aviso,
  Botao,
  BotaoFlutuante,
  BotaoLink,
  Carregando,
  ErroDeTela,
  EstadoVazio,
  Pagina,
  useTelaGrande,
} from "../../componentes";
import { etapa as dadosDaEtapa } from "../../lib/etapas";
import { pode } from "../../lib/permissoes";
import { DICA_SOMENTE_LEITURA } from "../../lib/somenteLeitura";
import { useSessao } from "../../sessao/Sessao";
import { AbasDeEtapa } from "./AbasDeEtapa";
import { CartaoDeLead } from "./CartaoDeLead";
import { BarraDeFiltros } from "./Filtros";
import {
  consultaComEtapa,
  contarPorEtapa,
  escreverFiltros,
  etapaComResultado,
  filtrando as temFiltro,
  lerFiltros,
  leadsDaAba,
  termoDeBusca,
  type Filtros,
} from "./filtros";
import { Quadro, TAMANHO_DO_BLOCO } from "./Quadro";
import { Resumo } from "./Resumo";
import { FolhaDeEtapa } from "../lead/FolhaDeEtapa";
import "./leads.css";

function parametrosDaConsulta(filtros: Filtros, comEtapa: boolean): ListLeadsParams {
  const params: ListLeadsParams = {};
  if (comEtapa) params.etapa = filtros.etapa;
  const busca = termoDeBusca(filtros.busca);
  if (busca) params.search = busca;
  if (filtros.responsavel === "sem") params.responsavelMembroId = 0;
  else if (filtros.responsavel !== "todos") params.responsavelMembroId = filtros.responsavel;
  if (filtros.origem) params.origem = filtros.origem;
  return params;
}

interface ListaProps {
  leads: Lead[];
  agora: Date;
  diasLeadParado: number;
  administrador: boolean;
  aoMudarEtapa?: (lead: Lead) => void;
  /** Dá a mensagem de lista vazia. */
  vazio: ReactNode;
}

/** Os cartões da etapa, na ordem da API, de 50 em 50 (mesmo com centenas de leads a rolagem é leve). */
function ListaDeCartoes({ leads, vazio, ...contexto }: ListaProps) {
  const [limite, setLimite] = useState(TAMANHO_DO_BLOCO);
  if (leads.length === 0) return <>{vazio}</>;
  return (
    <ul className="leads-lista" aria-label="Leads">
      {leads.slice(0, limite).map((lead) => (
        <li key={lead.id} style={{ minWidth: 0 }}>
          <CartaoDeLead lead={lead} {...contexto} />
        </li>
      ))}
      {leads.length > limite && (
        <li className="leads-mais">
          <Botao variante="secundario" onClick={() => setLimite((n) => n + TAMANHO_DO_BLOCO)}>
            Mostrar mais ({leads.length - limite})
          </Botao>
        </li>
      )}
    </ul>
  );
}

export default function Leads({ titulo }: { titulo: string }) {
  const { perfil, somenteLeitura, configuracoes } = useSessao();
  const administrador = pode(perfil, "lead.responsavel");
  const grande = useTelaGrande();
  const [, navegar] = useLocation();
  const search = useSearch();

  // Mudar a etapa pelo cartão: uma folha só para a lista inteira, aberta para o lead escolhido.
  const [leadDaEtapa, setLeadDaEtapa] = useState<Lead | null>(null);
  const [etapaAberta, setEtapaAberta] = useState(false);
  const podeMudarEtapa = pode(perfil, "lead.etapa") && !somenteLeitura;
  const aoMudarEtapa = useCallback(
    (lead: Lead) => {
      setLeadDaEtapa(lead);
      setEtapaAberta(true);
    },
    [],
  );

  const lidos = useMemo(() => lerFiltros(search), [search]);
  // O vendedor só vê a própria carteira: o filtro por responsável não existe para ele.
  const filtros: Filtros = administrador ? lidos : { ...lidos, responsavel: "todos" };
  const mudar = (parcial: Partial<Filtros>) =>
    navegar(`/leads${escreverFiltros({ ...filtros, ...parcial })}`, { replace: true });

  // No celular sem filtro a lista é de uma etapa só; com filtro (e no quadro do computador) vêm
  // todas as etapas, agrupadas aqui, e as contagens das abas saem da lista filtrada.
  const filtrando = temFiltro(filtros);
  const comEtapa = consultaComEtapa(filtros, grande);
  const parametros = parametrosDaConsulta(filtros, comEtapa);
  const lista = useListLeads(parametros, {
    // Ao filtrar, a lista anterior fica na tela até a nova chegar (sem piscar o "Carregando").
    query: { queryKey: getListLeadsQueryKey(parametros), placeholderData: keepPreviousData },
  });
  const resumo = useGetLeadsResumo();
  const membros = useListMembros({ query: { queryKey: getListMembrosQueryKey(), enabled: administrador } });

  const agora = useMemo(() => new Date(), [lista.dataUpdatedAt]);
  const diasLeadParado = configuracoes.diasLeadParado;
  const contagensFiltradas = useMemo(
    () => (filtrando && !lista.isPlaceholderData && lista.data ? contarPorEtapa(lista.data) : undefined),
    [filtrando, lista.isPlaceholderData, lista.data],
  );

  // O atalho "Sem responsável" pode cair numa aba vazia: assim que a lista filtrada chega, vai
  // para a primeira etapa que tem resultado (só depois do atalho; a aba escolhida à mão fica).
  const [irAoResultado, setIrAoResultado] = useState(false);
  useEffect(() => {
    if (!irAoResultado || !contagensFiltradas) return;
    setIrAoResultado(false);
    const destino = etapaComResultado(filtros.etapa, contagensFiltradas);
    if (destino !== filtros.etapa) mudar({ etapa: destino });
    // `mudar` e `filtros` são os deste render; só a chegada das contagens dispara.
  }, [irAoResultado, contagensFiltradas]);

  const responsaveis = (membros.data ?? [])
    .filter((m) => m.ativo && (m.perfil === "administrador" || m.perfil === "vendedor"))
    .map((m) => ({ id: m.id, nome: m.nome ?? m.email }));

  const limparFiltros = () => mudar({ busca: "", responsavel: "todos", origem: "" });
  const novoLead = grande ? (
    somenteLeitura ? (
      <Botao icone={<Plus size={18} aria-hidden="true" />} disabled title={DICA_SOMENTE_LEITURA}>
        Novo lead
      </Botao>
    ) : (
      <BotaoLink para="/leads/novo" icone={<Plus size={18} aria-hidden="true" />}>
        Novo lead
      </BotaoLink>
    )
  ) : undefined;

  const total = resumo.data
    ? Object.values(resumo.data.porEtapa).reduce((soma, n) => soma + n, 0)
    : null;
  const subtitulo = total === null ? undefined : total === 1 ? "1 lead no funil" : `${total} leads no funil`;

  const vazio = (nomeDaEtapa: string | null) =>
    filtrando ? (
      <EstadoVazio
        titulo="Nenhum lead com esses filtros"
        texto="Tente outro nome ou telefone, ou tire algum filtro."
        acao={
          <Botao variante="secundario" onClick={limparFiltros}>
            Limpar filtros
          </Botao>
        }
      />
    ) : (
      <EstadoVazio
        titulo={nomeDaEtapa ? `Nenhum lead em ${nomeDaEtapa}` : "Nenhum lead ainda"}
        texto={
          nomeDaEtapa
            ? "Quando um lead chegar a esta etapa, ele aparece aqui."
            : "Cadastre o primeiro lead ou espere os que chegam pelo site e pelo WhatsApp."
        }
        acao={
          somenteLeitura ? undefined : (
            <BotaoLink para="/leads/novo" icone={<Plus size={18} aria-hidden="true" />}>
              Novo lead
            </BotaoLink>
          )
        }
      />
    );

  let conteudo;
  if (lista.isLoading) conteudo = <Carregando rotulo="Carregando leads…" />;
  else if (lista.isError) conteudo = <ErroDeTela erro={lista.error} tentarDeNovo={() => void lista.refetch()} />;
  else {
    const leads = lista.data ?? [];
    const contexto = { agora, diasLeadParado, administrador, aoMudarEtapa: podeMudarEtapa ? aoMudarEtapa : undefined };
    if (grande) {
      conteudo =
        leads.length === 0 ? (
          vazio(null)
        ) : (
          <Quadro
            leads={leads}
            chaveDosFiltros={`${filtros.busca}|${filtros.responsavel}|${filtros.origem}`}
            {...contexto}
          />
        );
    } else {
      const nomeDaEtapa = dadosDaEtapa(filtros.etapa).rotulo;
      const chave = `${filtros.etapa}|${filtros.busca}|${filtros.responsavel}|${filtros.origem}`;
      // A aba mostra sempre só a etapa dela (com filtro a lista veio de todas; sem filtro, ao trocar
      // de aba, a lista da etapa anterior fica até a nova chegar).
      const daAba = leadsDaAba(leads, filtros.etapa);
      conteudo = (
        <div id="painel-leads" role="tabpanel" aria-labelledby={`aba-${filtros.etapa}`} className="app-pilha" style={{ gap: 12 }}>
          {filtrando && daAba.length > 0 && (
            <p className="leads-contagem" aria-live="polite">
              {daAba.length === 1 ? "1 lead encontrado" : `${daAba.length} leads encontrados`} em {nomeDaEtapa}
            </p>
          )}
          {lista.isPlaceholderData && daAba.length === 0 ? (
            <Carregando rotulo="Carregando leads…" />
          ) : (
            <ListaDeCartoes key={chave} leads={daAba} vazio={vazio(nomeDaEtapa)} {...contexto} />
          )}
        </div>
      );
    }
  }

  return (
    <Pagina titulo={titulo} subtitulo={subtitulo} acoes={novoLead} larga={grande}>
      {resumo.data && (
        <Resumo
          resumo={resumo.data}
          administrador={administrador}
          aoVerSemResponsavel={() => {
            setIrAoResultado(true);
            mudar({ responsavel: "sem" });
          }}
        />
      )}
      {resumo.isError && !resumo.data && (
        <Aviso tom="ambar">
          <span>Não deu para carregar os números do funil agora. A lista abaixo continua valendo.</span>{" "}
          <Botao variante="discreto" onClick={() => void resumo.refetch()}>
            Tentar de novo
          </Botao>
        </Aviso>
      )}
      <BarraDeFiltros
        filtros={filtros}
        aoMudar={mudar}
        administrador={administrador}
        membros={responsaveis}
        origens={configuracoes.origensLead}
      />
      {!grande && (
        <AbasDeEtapa
          atual={filtros.etapa}
          contagens={filtrando ? contagensFiltradas : resumo.data?.porEtapa}
          aoEscolher={(etapa) => mudar({ etapa })}
          fixa={!somenteLeitura}
        />
      )}
      {conteudo}
      {leadDaEtapa && podeMudarEtapa && (
        <FolhaDeEtapa lead={leadDaEtapa} aberta={etapaAberta} aoFechar={() => setEtapaAberta(false)} />
      )}
      {!grande && (
        <BotaoFlutuante
          rotulo="Novo lead"
          para="/leads/novo"
          desabilitado={somenteLeitura}
          dica={DICA_SOMENTE_LEITURA}
        />
      )}
    </Pagina>
  );
}
