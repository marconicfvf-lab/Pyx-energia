import { useMemo, type ReactNode } from "react";
import { Link, useParams } from "wouter";
import { ArrowLeft, MessageCircle } from "lucide-react";
import { getGetLeadQueryKey, useGetLead, type LeadDetail } from "@workspace/api-client-react";
import { BotaoLink, Carregando, Etiqueta, ErroDeTela, Pagina, useTelaGrande } from "../../componentes";
import { statusDoErro } from "../../lib/erros";
import { etapa as dadosDaEtapa } from "../../lib/etapas";
import { telefone } from "../../lib/formato";
import { pode } from "../../lib/permissoes";
import { useSessao } from "../../sessao/Sessao";
import { linhasDoCartao } from "../leads/cartao";
import { Conversa } from "./Conversa";
import { Converter } from "./Converter";
import { Dados } from "./Dados";
import { Documentos } from "./Documentos";
import { Etapa } from "./Etapa";
import { Excluir } from "./Excluir";
import { linkDoWhatsapp } from "./contato";
import { Historico } from "./Historico";
import { Responsavel } from "./Responsavel";
import { Tarefas } from "./Tarefas";
import "./lead.css";

function Voltar() {
  return (
    <Link href="/leads" className="lead-voltar">
      <ArrowLeft size={18} aria-hidden="true" />
      Leads
    </Link>
  );
}

function NaoEncontrado() {
  return (
    <Pagina titulo="Lead não encontrado">
      <p>Este lead não existe ou não está na sua carteira.</p>
      <div>
        <BotaoLink para="/leads">Voltar para os leads</BotaoLink>
      </div>
    </Pagina>
  );
}

function Whatsapp({ telefone: numero }: { telefone: string }) {
  const link = linkDoWhatsapp(numero);
  if (!link) return null;
  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      className="app-botao"
      data-variante="secundario"
    >
      <MessageCircle size={18} aria-hidden="true" />
      <span>WhatsApp</span>
      <span className="app-so-leitor"> (abre em outra aba)</span>
    </a>
  );
}

function Ficha({ lead }: { lead: LeadDetail }) {
  const { perfil, configuracoes } = useSessao();
  const grande = useTelaGrande();
  const administrador = pode(perfil, "lead.responsavel");
  const agora = useMemo(() => new Date(), [lead]);

  const etiquetas = linhasDoCartao(lead, agora, {
    diasLeadParado: configuracoes.diasLeadParado,
    administrador,
  }).etiquetas;

  // Ordem do celular (uma coluna); no computador as seções se repartem em duas colunas.
  const secoes: Record<string, ReactNode> = {
    etapa: <Etapa lead={lead} />,
    tarefas: <Tarefas lead={lead} />,
    dados: <Dados lead={lead} />,
    responsavel: administrador ? <Responsavel lead={lead} /> : null,
    historico: <Historico lead={lead} />,
    conversa: <Conversa lead={lead} />,
    documentos: <Documentos lead={lead} />,
    cliente: <Converter lead={lead} />,
    excluir: pode(perfil, "lead.excluir") ? <Excluir lead={lead} /> : null,
  };
  const celular = ["etapa", "tarefas", "dados", "responsavel", "historico", "conversa", "documentos", "cliente", "excluir"];
  const esquerda = ["etapa", "tarefas", "dados", "historico"];
  const direita = ["responsavel", "cliente", "conversa", "documentos", "excluir"];
  const montar = (chaves: string[]) => chaves.map((c) => secoes[c] && <div key={c}>{secoes[c]}</div>);

  return (
    <Pagina
      titulo={lead.name}
      subtitulo={<span className="lead-titulo-telefone">{telefone(lead.phone)}</span>}
      acoes={<Whatsapp telefone={lead.phone} />}
    >
      <div className="lead-pilha">
        <Voltar />
        <div className="lead-etiquetas" aria-label="Situação do lead">
          <Etiqueta tom={dadosDaEtapa(lead.etapa).tom}>{dadosDaEtapa(lead.etapa).rotulo}</Etiqueta>
          {etiquetas.map((e) => (
            <Etiqueta key={e.texto} tom={e.tom}>
              {e.texto}
            </Etiqueta>
          ))}
        </div>
        {grande ? (
          <div className="lead-colunas">
            <div className="lead-coluna">{montar(esquerda)}</div>
            <div className="lead-coluna">{montar(direita)}</div>
          </div>
        ) : (
          <div className="lead-pilha">{montar(celular)}</div>
        )}
      </div>
    </Pagina>
  );
}

/** A ficha do lead: onde o trabalho do dia a dia com ele acontece. */
export default function Lead({ titulo: _titulo }: { titulo: string }) {
  const parametros = useParams<{ id: string }>();
  const id = Number(parametros.id);
  const idValido = Number.isInteger(id) && id > 0;
  const consulta = useGetLead(idValido ? id : 0, {
    query: { queryKey: getGetLeadQueryKey(idValido ? id : 0), enabled: idValido },
  });

  if (!idValido) return <NaoEncontrado />;
  if (consulta.isLoading) return <Carregando rotulo="Abrindo o lead…" />;
  if (consulta.isError) {
    const status = statusDoErro(consulta.error);
    // 404: não existe ou não é da carteira de quem pergunta; 400: número de lead impossível.
    if (status === 404 || status === 400) return <NaoEncontrado />;
    return <ErroDeTela erro={consulta.error} tentarDeNovo={() => void consulta.refetch()} />;
  }
  if (!consulta.data) return <Carregando rotulo="Abrindo o lead…" />;
  // `key`: ao ir de um lead para outro, nenhuma folha ou formulário guarda o estado do anterior.
  return <Ficha key={consulta.data.id} lead={consulta.data} />;
}
