import { useLocation, useSearch } from "wouter";
import { Pagina } from "../../componentes";
import { useQuemSou } from "../../sessao/Sessao";
import { ABAS, escreverPlataforma, lerPlataforma, type EstadoDaPlataforma, type IdDaAba } from "./abas";
import { Distribuidoras } from "./Distribuidoras";
import { Empresas } from "./Empresas";
import { Planos } from "./Planos";
import "../administracao.css";
import "./plataforma.css";

function Abas({ atual, aoEscolher }: { atual: IdDaAba; aoEscolher: (aba: IdDaAba) => void }) {
  return (
    <div className="plat-abas" role="tablist" aria-label="Áreas da plataforma">
      {ABAS.map((a, i) => (
        <button
          key={a.id}
          type="button"
          role="tab"
          id={`plat-aba-${a.id}`}
          aria-selected={a.id === atual}
          aria-controls="plat-painel"
          tabIndex={a.id === atual ? 0 : -1}
          className="plat-aba"
          onClick={() => aoEscolher(a.id)}
          onKeyDown={(ev) => {
            const passo = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
            if (passo === 0) return;
            const destino = ABAS[(i + passo + ABAS.length) % ABAS.length];
            ev.preventDefault();
            aoEscolher(destino.id);
            document.getElementById(`plat-aba-${destino.id}`)?.focus();
          }}
        >
          {a.rotulo}
        </button>
      ))}
    </div>
  );
}

function AreaDaPlataforma({ titulo }: { titulo: string }) {
  const semEmpresa = useQuemSou().empresaId === null;
  const [, navegar] = useLocation();
  const estado = lerPlataforma(useSearch());
  // A aba e o filtro ficam na URL: recarregar e o "voltar" do celular mantêm o lugar.
  const ir = (novo: EstadoDaPlataforma) => navegar(`/plataforma${escreverPlataforma(novo)}`, { replace: true });

  return (
    <Pagina titulo={titulo} subtitulo="Empresas, planos e distribuidoras de todo o sistema. Só o super administrador vê esta área.">
      <Abas atual={estado.aba} aoEscolher={(aba) => ir({ ...estado, aba })} />
      <div id="plat-painel" role="tabpanel" aria-labelledby={`plat-aba-${estado.aba}`} className="plat-painel">
        {estado.aba === "empresas" && <Empresas />}
        {estado.aba === "planos" && <Planos />}
        {estado.aba === "distribuidoras" && (
          <Distribuidoras semEmpresa={semEmpresa} uf={estado.uf} aoMudarUf={(uf) => ir({ ...estado, uf: lerPlataforma(`aba=distribuidoras&uf=${uf}`).uf })} />
        )}
      </div>
    </Pagina>
  );
}

/**
 * Plataforma (super administrador): empresas, planos e o catálogo de distribuidoras. Mostra dados de
 * todas as empresas, então não renderiza nada nem chama nenhuma consulta da plataforma sem
 * super administrador (o shell já bloqueia a rota; esta guarda é a segunda). Funciona também sem empresa
 * (modo "só a plataforma"): quem está na tela vem de `useQuemSou`, não da sessão de uma empresa.
 */
export default function Plataforma({ titulo }: { titulo: string }) {
  const { superAdmin } = useQuemSou();
  if (!superAdmin) return null;
  return <AreaDaPlataforma titulo={titulo} />;
}
