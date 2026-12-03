import { LogOut } from "lucide-react";
import { Link } from "wouter";
import { useAutenticacao } from "../autenticacao";
import { Folha } from "../componentes/Folha";
import { ROTULO_DO_PERFIL } from "../lib/permissoes";
import { SeletorDeEmpresa } from "../sessao/SeletorDeEmpresa";
import { useSessao } from "../sessao/Sessao";
import { ICONES } from "./icones";
import { nomeAcessivelComSelo, textoDoSelo } from "../telas/avisos/avisos";
import type { IdDoItem, Item, Selos } from "./itens";

interface MaisProps {
  aberta: boolean;
  aoMudar: (aberta: boolean) => void;
  /** As telas de "Mais" (vazio quando aberta pelo menu lateral, que já lista tudo). */
  itens: Item[];
  ativo: IdDoItem | null;
  selos?: Selos;
}

/** Folha "Mais": as telas que não cabem na barra, trocar de empresa e sair. */
export function Mais({ aberta, aoMudar, itens, ativo, selos = {} }: MaisProps) {
  const { usuario, empresa, perfil, vinculos, trocarEmpresa } = useSessao();
  const { sair } = useAutenticacao();
  const fechar = () => aoMudar(false);

  return (
    <Folha
      aberta={aberta}
      aoMudar={aoMudar}
      titulo={itens.length > 0 ? "Mais" : "Sua conta"}
      descricao={`${usuario.nome ?? usuario.email} · ${ROTULO_DO_PERFIL[perfil]} em ${empresa.nome}`}
    >
      {itens.length > 0 && (
        <nav aria-label="Mais telas">
          <ul className="app-lista-mais">
            {itens.map((item) => {
              const Icone = ICONES[item.id];
              const selo = selos[item.id] ?? 0;
              return (
                <li key={item.id}>
                  <Link
                    href={item.caminho}
                    className="app-mais-item"
                    aria-current={item.id === ativo ? "page" : undefined}
                    aria-label={selo > 0 ? nomeAcessivelComSelo(item.rotulo, selo) : undefined}
                    onClick={fechar}
                  >
                    <Icone size={22} aria-hidden="true" />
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
      )}
      {vinculos.length > 1 && (
        <section className="app-folha-secao">
          <h3 className="app-subtitulo">Trocar de empresa</h3>
          <SeletorDeEmpresa
            vinculos={vinculos}
            atual={empresa.id}
            aoEscolher={(id) => {
              fechar();
              if (id !== empresa.id) trocarEmpresa(id);
            }}
          />
        </section>
      )}
      <button type="button" className="app-mais-item app-mais-sair" onClick={() => void sair()}>
        <LogOut size={22} aria-hidden="true" />
        Sair
      </button>
    </Folha>
  );
}
