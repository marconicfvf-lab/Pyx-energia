import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Drawer } from "vaul";
import { useContainerDoApp } from "../tema/Tema";

const TELA_GRANDE = "(min-width: 1024px)";

function useTelaGrande(): boolean {
  const [grande, setGrande] = useState(() => window.matchMedia(TELA_GRANDE).matches);
  useEffect(() => {
    const consulta = window.matchMedia(TELA_GRANDE);
    const mudar = () => setGrande(consulta.matches);
    consulta.addEventListener("change", mudar);
    return () => consulta.removeEventListener("change", mudar);
  }, []);
  return grande;
}

interface FolhaProps {
  aberta: boolean;
  aoMudar: (aberta: boolean) => void;
  titulo: string;
  descricao?: ReactNode;
  /** Botões fixos no pé da folha (ex.: Cancelar e Salvar). */
  rodape?: ReactNode;
  children?: ReactNode;
}

/**
 * Folha para formulários e menus: sobe de baixo no celular e abre à direita no computador.
 * Usa o Drawer do vaul (o mesmo do `components/ui/drawer`), com o portal dentro do `.app`
 * para herdar as cores da marca.
 */
export function Folha({ aberta, aoMudar, titulo, descricao, rodape, children }: FolhaProps) {
  const container = useContainerDoApp();
  const grande = useTelaGrande();
  return (
    <Drawer.Root open={aberta} onOpenChange={aoMudar} direction={grande ? "right" : "bottom"} container={container}>
      <Drawer.Portal container={container}>
        <Drawer.Overlay className="app-folha-fundo" />
        <Drawer.Content className="app-folha" data-lado={grande ? "direita" : "baixo"} aria-describedby={undefined}>
          {!grande && <div className="app-folha-alca" aria-hidden="true" />}
          <div className="app-folha-topo">
            <div>
              <Drawer.Title className="app-folha-titulo">{titulo}</Drawer.Title>
              {descricao && <Drawer.Description className="app-folha-descricao">{descricao}</Drawer.Description>}
            </div>
            <Drawer.Close className="app-botao-icone" aria-label="Fechar">
              <X size={22} aria-hidden="true" />
            </Drawer.Close>
          </div>
          <div className="app-folha-corpo">{children}</div>
          {rodape && <div className="app-folha-rodape">{rodape}</div>}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
