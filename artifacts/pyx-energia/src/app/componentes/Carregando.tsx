/** Indicador de carregamento acessível. `cheio` ocupa a tela (enquanto a sessão abre). */
export function Carregando({ rotulo = "Carregando…", cheio = false }: { rotulo?: string; cheio?: boolean }) {
  return (
    <div className={cheio ? "app-carregando app-carregando-cheio" : "app-carregando"} role="status" aria-live="polite">
      <span className="app-giro" aria-hidden="true" />
      <span className="app-carregando-texto">{rotulo}</span>
    </div>
  );
}
