import { useEffect, useRef, useState, type FormEvent } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { Botao, CampoSelecao, Folha, type Opcao } from "../../componentes";
import type { Filtros as FiltrosDaTela } from "./filtros";

const ATRASO_DA_BUSCA_MS = 350;

export interface MembroParaFiltro {
  id: number;
  nome: string;
}

interface BarraDeFiltrosProps {
  filtros: FiltrosDaTela;
  /** Muda uma parte dos filtros (a tela grava na URL). */
  aoMudar: (parcial: Partial<FiltrosDaTela>) => void;
  /** Só o administrador filtra por responsável. */
  administrador: boolean;
  /** Os responsáveis possíveis (administrador). */
  membros: MembroParaFiltro[];
  origens: string[];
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
    // `enviar` só usa refs e `aoMudar`; o que importa aqui é o texto.
  }, [texto]);

  const submeter = (e: FormEvent) => {
    e.preventDefault();
    enviar(texto);
  };

  return (
    <form className="leads-busca-campo" role="search" onSubmit={submeter}>
      <Search size={18} aria-hidden="true" />
      <input
        type="search"
        className="app-controle"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder="Nome ou telefone"
        aria-label="Buscar por nome ou telefone"
        enterKeyHint="search"
        autoComplete="off"
        maxLength={100}
      />
    </form>
  );
}

/** Busca sempre à vista; responsável e origem numa folha que sobe de baixo (celular) ou abre à direita. */
export function BarraDeFiltros({ filtros, aoMudar, administrador, membros, origens }: BarraDeFiltrosProps) {
  const [aberta, setAberta] = useState(false);
  const [responsavel, setResponsavel] = useState("todos");
  const [origem, setOrigem] = useState("");

  const comResponsavel = administrador && filtros.responsavel !== "todos";
  const comOrigem = filtros.origem !== "";
  const ativos = Number(comResponsavel) + Number(comOrigem);

  const abrir = () => {
    setResponsavel(String(filtros.responsavel));
    setOrigem(filtros.origem);
    setAberta(true);
  };

  const aplicar = () => {
    aoMudar({
      responsavel: !administrador || responsavel === "todos" ? "todos" : responsavel === "sem" ? "sem" : Number(responsavel),
      origem,
    });
    setAberta(false);
  };

  const limpar = () => {
    setResponsavel("todos");
    setOrigem("");
  };

  const opcoesDeResponsavel: Opcao[] = [
    { valor: "todos", rotulo: "Todos" },
    { valor: "sem", rotulo: "Sem responsável" },
    ...membros.map((m) => ({ valor: String(m.id), rotulo: m.nome })),
  ];
  // Origem vinda da URL que já não está na lista da empresa continua escolhível (e removível).
  const opcoesDeOrigem: Opcao[] = [...new Set([...origens, ...(filtros.origem ? [filtros.origem] : [])])].map((o) => ({
    valor: o,
    rotulo: o,
  }));

  const nomeDoResponsavel =
    filtros.responsavel === "sem"
      ? "Sem responsável"
      : `Responsável: ${membros.find((m) => m.id === filtros.responsavel)?.nome ?? "outra pessoa"}`;

  return (
    <div className="app-pilha" style={{ gap: 4 }}>
      <div className="leads-busca">
        <CampoDeBusca valor={filtros.busca} aoMudar={(busca) => aoMudar({ busca })} />
        <Botao
          variante="secundario"
          className="leads-filtros-botao"
          icone={<SlidersHorizontal size={18} aria-hidden="true" />}
          onClick={abrir}
          aria-label={ativos > 0 ? `Filtros, ${ativos} ativos` : "Filtros"}
        >
          Filtros
          {ativos > 0 && <span className="leads-filtros-contagem">{ativos}</span>}
        </Botao>
      </div>

      {ativos > 0 && (
        <div className="leads-chips">
          {comResponsavel && (
            <button type="button" className="leads-chip" onClick={() => aoMudar({ responsavel: "todos" })}>
              <span className="leads-chip-forma">
                {nomeDoResponsavel}
                <X size={16} aria-hidden="true" />
                <span className="app-so-leitor">Remover filtro</span>
              </span>
            </button>
          )}
          {comOrigem && (
            <button type="button" className="leads-chip" onClick={() => aoMudar({ origem: "" })}>
              <span className="leads-chip-forma">
                Origem: {filtros.origem}
                <X size={16} aria-hidden="true" />
                <span className="app-so-leitor">Remover filtro</span>
              </span>
            </button>
          )}
        </div>
      )}

      <Folha
        aberta={aberta}
        aoMudar={setAberta}
        titulo="Filtros"
        rodape={
          <>
            <Botao variante="secundario" onClick={limpar}>
              Limpar
            </Botao>
            <Botao onClick={aplicar}>Ver leads</Botao>
          </>
        }
      >
        {administrador && (
          <CampoSelecao
            rotulo="Responsável"
            opcoes={opcoesDeResponsavel}
            value={responsavel}
            onChange={(e) => setResponsavel(e.target.value)}
          />
        )}
        <CampoSelecao
          rotulo="Origem"
          vazio="Todas as origens"
          opcoes={opcoesDeOrigem}
          value={origem}
          onChange={(e) => setOrigem(e.target.value)}
        />
      </Folha>
    </div>
  );
}
