import { useEffect, type ReactNode } from "react";
import { Aviso } from "../componentes/Aviso";
import { NomeDaMarca } from "../componentes/NomeDaMarca";
import { BotaoSair } from "../sessao/estados";
import { MARCA_PADRAO } from "../tema/tema";

/**
 * Moldura mínima do super administrador sem empresa ativa (empresa suspensa ou nenhum vínculo): o
 * cabeçalho com a marca da plataforma e o "Sair", e só a tela da Plataforma. Não há menu nem barra:
 * as demais telas dependem de uma empresa.
 */
export function MolduraDaPlataforma({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.title = `Plataforma | ${MARCA_PADRAO.nomeExibicao}`;
  }, []);
  return (
    <div className="app-moldura">
      <div className="app-coluna">
        {/* Em tela grande o shell esconde o cabeçalho (há menu lateral); aqui não há menu. */}
        <header className="app-cabecalho" style={{ display: "flex" }}>
          <NomeDaMarca nome={MARCA_PADRAO.nomeExibicao} />
          <BotaoSair />
        </header>
        <main id="conteudo" className="app-conteudo" tabIndex={-1}>
          <Aviso titulo="Só a Plataforma está disponível.">
            Você não tem uma empresa ativa nesta conta (a empresa está suspensa ou você ainda não tem vínculo). Reative a
            empresa abaixo e o painel normal volta sozinho.
          </Aviso>
          <div style={{ height: 16 }} />
          {children}
        </main>
      </div>
    </div>
  );
}
