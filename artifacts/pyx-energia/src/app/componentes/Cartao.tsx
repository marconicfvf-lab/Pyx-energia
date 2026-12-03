import type { ReactNode } from "react";
import { Link } from "wouter";

interface CartaoProps {
  /** Título curto do cartão (h2). */
  titulo?: ReactNode;
  /** Ações à direita do título. */
  acoes?: ReactNode;
  /** Com `para`, o cartão inteiro é um link (caminho relativo a /painel). */
  para?: string;
  children?: ReactNode;
}

/** Superfície de conteúdo: fundo claro, borda fina, raio de 12 px. */
export function Cartao({ titulo, acoes, para, children }: CartaoProps) {
  const conteudo = (
    <>
      {(titulo || acoes) && (
        <div className="app-cartao-topo">
          {titulo && <h2 className="app-cartao-titulo">{titulo}</h2>}
          {acoes && <div className="app-cartao-acoes">{acoes}</div>}
        </div>
      )}
      {children}
    </>
  );
  if (para) {
    return (
      <Link href={para} className="app-cartao app-cartao-link">
        {conteudo}
      </Link>
    );
  }
  return <section className="app-cartao">{conteudo}</section>;
}
