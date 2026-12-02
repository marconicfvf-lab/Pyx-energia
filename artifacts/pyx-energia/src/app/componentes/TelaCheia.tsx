import type { ReactNode } from "react";
import { NomeDaMarca } from "./NomeDaMarca";

interface TelaCheiaProps {
  /** Nome no topo (da empresa, quando já se sabe; senão o da plataforma). */
  marca: string;
  titulo: string;
  texto?: ReactNode;
  acoes?: ReactNode;
  children?: ReactNode;
}

/** Tela inteira fora da moldura: entrar, carregando, sem acesso, empresa suspensa, escolher empresa. */
export function TelaCheia({ marca, titulo, texto, acoes, children }: TelaCheiaProps) {
  return (
    <main className="app-tela-cheia">
      <div className="app-tela-cheia-marca">
        <NomeDaMarca nome={marca} />
      </div>
      <div className="app-tela-cheia-corpo">
        <h1 className="app-tela-cheia-titulo">{titulo}</h1>
        {texto && <div className="app-tela-cheia-texto">{texto}</div>}
        {children}
        {acoes && <div className="app-tela-cheia-acoes">{acoes}</div>}
      </div>
    </main>
  );
}
