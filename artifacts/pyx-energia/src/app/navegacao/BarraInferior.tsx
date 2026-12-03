import { Menu } from "lucide-react";
import { Link } from "wouter";
import { ICONES } from "./icones";
import type { IdDoItem, Item } from "./itens";

interface BarraInferiorProps {
  itens: Item[];
  ativo: IdDoItem | null;
  /** A tela aberta é uma das de "Mais" (marca o botão Mais como atual). */
  maisAtivo: boolean;
  aoAbrirMais: () => void;
}

/** Celular e tablet (até 1023 px): barra fixa embaixo, respeitando a área segura do aparelho. */
export function BarraInferior({ itens, ativo, maisAtivo, aoAbrirMais }: BarraInferiorProps) {
  return (
    <nav className="app-barra" aria-label="Principal">
      <ul className="app-barra-lista">
        {itens.map((item) => {
          const Icone = ICONES[item.id];
          const atual = item.id === ativo;
          return (
            <li key={item.id}>
              <Link href={item.caminho} className="app-barra-item" aria-current={atual ? "page" : undefined}>
                <span className="app-barra-icone">
                  <Icone size={22} aria-hidden="true" />
                </span>
                <span className="app-barra-rotulo">{item.rotulo}</span>
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            className="app-barra-item"
            onClick={aoAbrirMais}
            aria-haspopup="dialog"
            data-atual={maisAtivo ? "" : undefined}
          >
            <span className="app-barra-icone">
              <Menu size={22} aria-hidden="true" />
            </span>
            <span className="app-barra-rotulo">Mais</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}
