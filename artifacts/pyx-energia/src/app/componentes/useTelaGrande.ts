import { useEffect, useState } from "react";

const TELA_GRANDE = "(min-width: 1024px)";

/** `true` a partir de 1024 px (computador): o ponto em que o app troca a barra inferior pelo menu lateral. */
export function useTelaGrande(): boolean {
  const [grande, setGrande] = useState(() => window.matchMedia(TELA_GRANDE).matches);
  useEffect(() => {
    const consulta = window.matchMedia(TELA_GRANDE);
    const mudar = () => setGrande(consulta.matches);
    consulta.addEventListener("change", mudar);
    return () => consulta.removeEventListener("change", mudar);
  }, []);
  return grande;
}
