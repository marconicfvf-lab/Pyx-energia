import { createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { Marca } from "@workspace/api-client-react";
import { variaveisDaMarca } from "./tema";

const ContainerDoApp = createContext<HTMLElement | null>(null);

/**
 * O contêiner `.app` com as cores da marca em variáveis CSS (nunca em :root: o site não muda).
 * Pode ser aninhado: antes de saber a empresa vale a marca padrão; depois, a da empresa.
 */
export function Tema({ marca, children }: { marca: Marca; children: ReactNode }) {
  const [elemento, setElemento] = useState<HTMLDivElement | null>(null);
  useCorDoNavegador(marca.corPrimaria);

  return (
    <div ref={setElemento} className="app" style={variaveisDaMarca(marca) as CSSProperties}>
      <ContainerDoApp.Provider value={elemento}>{children}</ContainerDoApp.Provider>
    </div>
  );
}

/** O `.app` mais próximo: alvo dos portais (folhas, diálogos), para herdarem as cores da marca. */
export function useContainerDoApp(): HTMLElement | null {
  return useContext(ContainerDoApp);
}

/** A barra do navegador no celular acompanha a cor primária da marca (a mesma `theme_color` do manifesto) enquanto o app está aberto. */
function useCorDoNavegador(cor: string) {
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) return;
    const anterior = meta.content;
    meta.content = cor;
    return () => {
      meta.content = anterior;
    };
  }, [cor]);
}
