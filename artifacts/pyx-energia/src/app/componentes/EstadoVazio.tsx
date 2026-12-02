import type { ReactNode } from "react";

interface EstadoVazioProps {
  titulo: string;
  texto?: ReactNode;
  /** Ícone decorativo (lucide), sem rótulo próprio. */
  icone?: ReactNode;
  /** Botões ou links. */
  acao?: ReactNode;
}

/** Lista vazia, tela sem permissão, página não encontrada: mensagem curta e o próximo passo. */
export function EstadoVazio({ titulo, texto, icone, acao }: EstadoVazioProps) {
  return (
    <div className="app-vazio">
      {icone && (
        <div className="app-vazio-icone" aria-hidden="true">
          {icone}
        </div>
      )}
      <h2 className="app-vazio-titulo">{titulo}</h2>
      {texto && <p className="app-vazio-texto">{texto}</p>}
      {acao && <div className="app-vazio-acao">{acao}</div>}
    </div>
  );
}
