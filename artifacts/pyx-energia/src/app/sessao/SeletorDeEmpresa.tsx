import { ChevronRight } from "lucide-react";
import type { EuVinculosItem } from "@workspace/api-client-react";
import { Etiqueta } from "../componentes/Etiqueta";
import { ROTULO_DO_PERFIL } from "../lib/permissoes";

interface SeletorDeEmpresaProps {
  vinculos: readonly EuVinculosItem[];
  /** Empresa em uso agora (marcada como "Atual"). */
  atual: number | null;
  aoEscolher: (empresaId: number) => void;
}

/** Lista de empresas da pessoa, com perfil e situação; tocar troca de empresa. */
export function SeletorDeEmpresa({ vinculos, atual, aoEscolher }: SeletorDeEmpresaProps) {
  const ordenados = [...vinculos].sort((a, b) => a.empresaNome.localeCompare(b.empresaNome, "pt-BR"));
  return (
    <ul className="app-lista-escolha" aria-label="Empresas">
      {ordenados.map((v) => (
        <li key={v.empresaId}>
          <button
            type="button"
            className="app-escolha"
            aria-current={v.empresaId === atual ? "true" : undefined}
            onClick={() => aoEscolher(v.empresaId)}
          >
            <span className="app-escolha-textos">
              <span className="app-escolha-nome">{v.empresaNome}</span>
              <span className="app-escolha-detalhe">
                {ROTULO_DO_PERFIL[v.perfil]}
                {v.empresaId === atual && <Etiqueta tom="verde">Atual</Etiqueta>}
                {v.situacao === "suspensa" && <Etiqueta tom="vermelho">Suspensa</Etiqueta>}
                {v.situacao === "ativa" && v.assinaturaVencida && <Etiqueta tom="ambar">Somente leitura</Etiqueta>}
              </span>
            </span>
            <ChevronRight size={20} aria-hidden="true" className="app-escolha-seta" />
          </button>
        </li>
      ))}
    </ul>
  );
}
