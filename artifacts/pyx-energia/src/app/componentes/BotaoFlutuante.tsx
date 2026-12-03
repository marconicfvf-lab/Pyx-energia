import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "wouter";

interface BotaoFlutuanteProps {
  /** Texto do botão (por exemplo "Novo lead"). */
  rotulo: string;
  /** Caminho relativo a /painel; sem ele, o botão chama `aoClicar`. */
  para?: string;
  aoClicar?: () => void;
  /** Desabilitado (por exemplo, assinatura vencida): vira botão apagado, sem navegar. */
  desabilitado?: boolean;
  /** Explicação do botão apagado (aparece como dica e é lida por leitor de tela). */
  dica?: string;
  icone?: ReactNode;
}

/**
 * A ação principal da tela no celular: pílula no canto de baixo, acima da barra inferior.
 * Some a partir de 1024 px (no computador a ação fica no topo da página, em `Pagina acoes`).
 */
export function BotaoFlutuante({ rotulo, para, aoClicar, desabilitado, dica, icone }: BotaoFlutuanteProps) {
  const conteudo = (
    <>
      {icone ?? <Plus size={22} aria-hidden="true" />}
      <span>{rotulo}</span>
    </>
  );
  if (para && !desabilitado) {
    return (
      <Link href={para} className="app-flutuante">
        {conteudo}
      </Link>
    );
  }
  return (
    <button type="button" className="app-flutuante" onClick={aoClicar} disabled={desabilitado} title={dica}>
      {conteudo}
      {desabilitado && dica && <span className="app-so-leitor">. {dica}</span>}
    </button>
  );
}
