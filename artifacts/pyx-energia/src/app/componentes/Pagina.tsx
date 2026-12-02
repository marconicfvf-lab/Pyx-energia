import type { ReactNode } from "react";

interface PaginaProps {
  /** h1 da tela (22 px no celular, 30 px no computador). */
  titulo: string;
  /** Uma linha de contexto abaixo do título. */
  subtitulo?: ReactNode;
  /** Botões da tela; no celular descem para baixo do título. */
  acoes?: ReactNode;
  children?: ReactNode;
}

/** Esqueleto de toda tela dentro da moldura: título, ações e conteúdo em coluna. */
export function Pagina({ titulo, subtitulo, acoes, children }: PaginaProps) {
  return (
    <div className="app-pagina">
      <header className="app-pagina-topo">
        <div className="app-pagina-titulos">
          <h1 className="app-pagina-titulo">{titulo}</h1>
          {subtitulo && <p className="app-pagina-subtitulo">{subtitulo}</p>}
        </div>
        {acoes && <div className="app-pagina-acoes">{acoes}</div>}
      </header>
      {children}
    </div>
  );
}
