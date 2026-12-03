import type { ReactNode } from "react";
import type { Tom } from "./Etiqueta";

interface AvisoProps {
  /** Âmbar: atenção (padrão). Vermelho: problema. Verde: deu certo. Neutro: informação. */
  tom?: Tom;
  /** Frase curta em negrito antes do texto. */
  titulo?: string;
  /** `alert` para o que acabou de falhar (lido na hora); `status` para o que fica na tela. */
  papel?: "alert" | "status";
  children: ReactNode;
}

/** Caixa de aviso em linha, com as cores semânticas fixas (o texto nunca depende da marca). */
export function Aviso({ tom = "ambar", titulo, papel = "status", children }: AvisoProps) {
  return (
    <div className="app-aviso" data-tom={tom} role={papel}>
      {titulo && <strong>{titulo} </strong>}
      {children}
    </div>
  );
}
