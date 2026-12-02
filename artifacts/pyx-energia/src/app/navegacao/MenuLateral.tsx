import { ArrowLeftRight, LogOut } from "lucide-react";
import { Link } from "wouter";
import { useAutenticacao } from "../autenticacao";
import { NomeDaMarca } from "../componentes/NomeDaMarca";
import { ROTULO_DO_PERFIL } from "../lib/permissoes";
import { useSessao } from "../sessao/Sessao";
import { ICONES } from "./icones";
import { nomeAcessivelComSelo, textoDoSelo } from "../telas/avisos/avisos";
import type { IdDoItem, Item, Selos } from "./itens";

interface MenuLateralProps {
  itens: Item[];
  ativo: IdDoItem | null;
  selos?: Selos;
  aoTrocarEmpresa: () => void;
}

/** Computador (a partir de 1024 px): menu à esquerda, como na maquete. */
export function MenuLateral({ itens, ativo, selos = {}, aoTrocarEmpresa }: MenuLateralProps) {
  const { empresa, usuario, perfil, vinculos } = useSessao();
  const { sair } = useAutenticacao();
  return (
    <aside className="app-menu">
      <div className="app-menu-topo">
        <NomeDaMarca nome={empresa.marca.nomeExibicao} sobrePrimaria />
        <p className="app-menu-sub">
          {ROTULO_DO_PERFIL[perfil]} · {usuario.nome ?? usuario.email}
        </p>
      </div>
      <nav aria-label="Módulos" className="app-menu-nav">
        <ul>
          {itens.map((item) => {
            const Icone = ICONES[item.id];
            const selo = selos[item.id] ?? 0;
            return (
              <li key={item.id}>
                <Link
                  href={item.caminho}
                  className="app-menu-item"
                  aria-current={item.id === ativo ? "page" : undefined}
                  aria-label={selo > 0 ? nomeAcessivelComSelo(item.rotulo, selo) : undefined}
                >
                  <Icone size={20} aria-hidden="true" />
                  {item.rotulo}
                  {selo > 0 && (
                    <span className="app-selo" aria-hidden="true">
                      {textoDoSelo(selo)}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="app-menu-pe">
        {vinculos.length > 1 && (
          <button type="button" className="app-menu-item" onClick={aoTrocarEmpresa} aria-haspopup="dialog">
            <ArrowLeftRight size={20} aria-hidden="true" />
            Trocar de empresa
          </button>
        )}
        <button type="button" className="app-menu-item" onClick={() => void sair()}>
          <LogOut size={20} aria-hidden="true" />
          Sair
        </button>
      </div>
    </aside>
  );
}
