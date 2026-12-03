import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Link } from "wouter";

export type Variante = "primario" | "secundario" | "perigo" | "discreto";

interface Aparencia {
  variante?: Variante;
  /** Ocupa a largura toda (bom para a ação principal de um formulário no celular). */
  cheio?: boolean;
  icone?: ReactNode;
}

function classes(cheio: boolean | undefined, extra?: string): string {
  return ["app-botao", cheio ? "app-botao-cheio" : "", extra ?? ""].filter(Boolean).join(" ");
}

export interface BotaoProps extends ButtonHTMLAttributes<HTMLButtonElement>, Aparencia {
  /** Mostra "Aguarde…" e desabilita enquanto a ação roda. */
  ocupado?: boolean;
}

/** Botão com altura mínima de 44 px. `type="button"` por padrão (passe `type="submit"` no formulário). */
export const Botao = forwardRef<HTMLButtonElement, BotaoProps>(function Botao(
  { variante = "primario", cheio, icone, ocupado, disabled, className, children, type = "button", ...resto },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      data-variante={variante}
      className={classes(cheio, className)}
      disabled={disabled || ocupado}
      aria-busy={ocupado || undefined}
      {...resto}
    >
      {icone}
      <span>{ocupado ? "Aguarde…" : children}</span>
    </button>
  );
});

/** Link com cara de botão, para navegar dentro do app (caminho relativo a /painel). */
export function BotaoLink({
  para,
  variante = "primario",
  cheio,
  icone,
  children,
}: Aparencia & { para: string; children: ReactNode }) {
  return (
    <Link href={para} data-variante={variante} className={classes(cheio)}>
      {icone}
      <span>{children}</span>
    </Link>
  );
}
