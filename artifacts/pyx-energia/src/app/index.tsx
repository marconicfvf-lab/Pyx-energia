// Entrada do app (/painel), carregada só por lazy() a partir do App.tsx: nada daqui vai para o
// pacote do site. As rotas abaixo são relativas a /painel (o App.tsx monta esta árvore aninhada).
import { useEffect, type ComponentType, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Redirect, Route, Switch } from "wouter";
import { ProvedorDeAutenticacao, useAutenticacao } from "./autenticacao";
import { CriarConta, Entrar } from "./autenticacao/Entrar";
import { Carregando } from "./componentes/Carregando";
import { statusDoErro } from "./lib/erros";
import { itensPara, type IdDoItem } from "./navegacao/itens";
import { Moldura } from "./navegacao/Moldura";
import { MolduraDaPlataforma } from "./navegacao/MolduraDaPlataforma";
import { NaoEncontrada, SemPermissao, SemTelas } from "./sessao/estados";
import { ProvedorDeSessao, SessaoPronta, useSessao } from "./sessao/Sessao";
import Campanhas from "./telas/campanhas/Campanhas";
import Cliente from "./telas/clientes/Cliente";
import Clientes from "./telas/clientes/Clientes";
import Auditoria from "./telas/auditoria/Auditoria";
import Avisos from "./telas/avisos/Avisos";
import Conversas from "./telas/conversas/Conversas";
import Empresa from "./telas/empresa/Empresa";
import Equipe from "./telas/equipe/Equipe";
import Gerador from "./telas/geradores/Gerador";
import Geradores from "./telas/geradores/Geradores";
import Lead from "./telas/lead/Lead";
import Leads from "./telas/leads/Leads";
import NovoLead from "./telas/leads/NovoLead";
import Plataforma from "./telas/plataforma/Plataforma";
import { ManifestoDoApp } from "./tema/ManifestoDoApp";
import { Tema } from "./tema/Tema";
import { MARCA_PADRAO } from "./tema/tema";
import "./app.css";

// ---------------------------------------------------------------------------------------------
// Rotas de /painel. Cada tarefa troca a tela da sua rota: um import e uma linha aqui.
// `item` decide quem pode abrir (pelos itens de navegação do perfil); `titulo` vai para a aba.
// Ordem importa: rotas fixas (`/leads/novo`) antes das com parâmetro (`/leads/:id`).
// ---------------------------------------------------------------------------------------------
interface Rota {
  caminho: string;
  item: IdDoItem;
  titulo: string;
  Tela: ComponentType<{ titulo: string }>;
}

const ROTAS: Rota[] = [
  { caminho: "/leads", item: "leads", titulo: "Leads", Tela: Leads },
  { caminho: "/leads/novo", item: "leads", titulo: "Novo lead", Tela: NovoLead },
  { caminho: "/leads/:id", item: "leads", titulo: "Lead", Tela: Lead },
  { caminho: "/clientes", item: "clientes", titulo: "Clientes", Tela: Clientes },
  { caminho: "/clientes/:id", item: "clientes", titulo: "Cliente", Tela: Cliente },
  // Uma rota só para a lista e para a conversa: no computador a lista não é remontada ao trocar de conversa.
  { caminho: "/conversas/:id?", item: "conversas", titulo: "Conversas", Tela: Conversas },
  { caminho: "/campanhas", item: "campanhas", titulo: "Campanhas", Tela: Campanhas },
  { caminho: "/geradores", item: "geradores", titulo: "Geradores", Tela: Geradores },
  { caminho: "/geradores/:id", item: "geradores", titulo: "Gerador", Tela: Gerador },
  { caminho: "/equipe", item: "equipe", titulo: "Equipe", Tela: Equipe },
  { caminho: "/empresa", item: "empresa", titulo: "Empresa", Tela: Empresa },
  { caminho: "/avisos", item: "avisos", titulo: "Avisos", Tela: Avisos },
  { caminho: "/auditoria", item: "auditoria", titulo: "Auditoria", Tela: Auditoria },
  { caminho: "/plataforma", item: "plataforma", titulo: "Plataforma", Tela: Plataforma },
];

const FONTES =
  "https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;700&family=Inter:wght@400;600&display=swap";

/** As fontes do app entram só quando o app abre (o HTML do site não carrega Space Grotesk). */
function carregarFontes(): void {
  if (document.querySelector("link[data-fontes-do-app]")) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = FONTES;
  link.dataset.fontesDoApp = "";
  document.head.appendChild(link);
}
carregarFontes();

/** Cliente de consultas próprio do app: erro 4xx não se repete (é resposta, não falha de rede). */
const clienteDoApp = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (tentativas, erro) => {
        const status = statusDoErro(erro);
        return (status === null || status >= 500) && tentativas < 2;
      },
    },
  },
});

function useTituloDaAba(titulo: string) {
  const { empresa } = useSessao();
  useEffect(() => {
    document.title = `${titulo} | ${empresa.marca.nomeExibicao}`;
  }, [titulo, empresa.marca.nomeExibicao]);
}

function TelaDaRota({ rota, permitida }: { rota: Rota; permitida: boolean }) {
  useTituloDaAba(permitida ? rota.titulo : "Sem permissão");
  return permitida ? <rota.Tela titulo={rota.titulo} /> : <SemPermissao />;
}

function ComTitulo({ titulo, children }: { titulo: string; children: ReactNode }) {
  useTituloDaAba(titulo);
  return <>{children}</>;
}

function Rotas() {
  const { perfil, usuario } = useSessao();
  const { principais, mais } = itensPara(perfil, usuario.superAdmin);
  const permitidos = new Set([...principais, ...mais].map((i) => i.id));

  // Gerador e cliente: nenhuma tela de dados ainda, em qualquer endereço.
  if (permitidos.size === 0) {
    return (
      <ComTitulo titulo="Painel">
        <SemTelas />
      </ComTitulo>
    );
  }

  const inicio = (principais[0] ?? mais[0]).caminho;
  return (
    <Switch>
      <Route path="/">
        <Redirect to={inicio} replace />
      </Route>
      {ROTAS.map((rota) => (
        <Route key={rota.caminho} path={rota.caminho}>
          <TelaDaRota rota={rota} permitida={permitidos.has(rota.item)} />
        </Route>
      ))}
      <Route>
        <ComTitulo titulo="Página não encontrada">
          <NaoEncontrada />
        </ComTitulo>
      </Route>
    </Switch>
  );
}

/** Com a sessão pronta (só dentro de <SessaoPronta>), liga o manifesto da empresa ativa. */
function ManifestoComEmpresa() {
  return <ManifestoDoApp slug={useSessao().empresa.slug} />;
}

/** Tudo o que exige login: a sessão, os estados de acesso e, pronta, a moldura com as rotas. */
function Protegido() {
  const { estado } = useAutenticacao();
  if (estado === "carregando") return <Carregando cheio />;
  if (estado === "anonimo") return <Redirect to="/entrar" replace />;
  return (
    <ProvedorDeSessao>
      <SessaoPronta
        soPlataforma={
          <MolduraDaPlataforma>
            <Plataforma titulo="Plataforma" />
          </MolduraDaPlataforma>
        }
      >
        <ManifestoComEmpresa />
        <Moldura>
          <Rotas />
        </Moldura>
      </SessaoPronta>
    </ProvedorDeSessao>
  );
}

export default function AppPyx() {
  return (
    <QueryClientProvider client={clienteDoApp}>
      {/* Antes de saber a empresa, a marca da plataforma. */}
      <Tema marca={MARCA_PADRAO}>
        <ProvedorDeAutenticacao>
          <Switch>
            <Route path="/entrar/*?">
              <Entrar />
            </Route>
            <Route path="/criar-conta/*?">
              <CriarConta />
            </Route>
            <Route>
              <Protegido />
            </Route>
          </Switch>
        </ProvedorDeAutenticacao>
      </Tema>
    </QueryClientProvider>
  );
}
