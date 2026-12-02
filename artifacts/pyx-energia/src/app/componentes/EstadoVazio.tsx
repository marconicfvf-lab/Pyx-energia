import type { ReactNode } from "react";

interface EstadoVazioProps {
  titulo: string;
  texto?: ReactNode;
  /** Ícone decorativo (lucide), sem rótulo próprio. */
  icone?: ReactNode;
  /** Botões ou links. */
  acao?: ReactNode;
  /** `1` quando o estado é a tela inteira (sem permissão, não encontrada): o título vira o h1 dela. */
  nivel?: 1 | 2;
}

/** Lista vazia, tela sem permissão, página não encontrada: mensagem curta e o próximo passo. */
export function EstadoVazio({ titulo, texto, icone, acao, nivel = 2 }: EstadoVazioProps) {
  const Titulo = nivel === 1 ? "h1" : "h2";
  return (
    <div className="app-vazio">
      {icone && (
        <div className="app-vazio-icone" aria-hidden="true">
          {icone}
        </div>
      )}
      <Titulo className="app-vazio-titulo">{titulo}</Titulo>
      {texto && <p className="app-vazio-texto">{texto}</p>}
      {acao && <div className="app-vazio-acao">{acao}</div>}
    </div>
  );
}
