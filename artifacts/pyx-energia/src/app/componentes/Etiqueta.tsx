import type { ReactNode } from "react";

/** Tons fixos (iguais para toda empresa): verde ok, âmbar atenção, vermelho problema, neutro. */
export type Tom = "verde" | "ambar" | "vermelho" | "neutro";

export function Etiqueta({ tom = "neutro", children }: { tom?: Tom; children: ReactNode }) {
  return (
    <span className="app-etiqueta" data-tom={tom}>
      {children}
    </span>
  );
}
