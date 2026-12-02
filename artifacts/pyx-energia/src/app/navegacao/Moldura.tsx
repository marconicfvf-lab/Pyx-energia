import { useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { Etiqueta } from "../componentes/Etiqueta";
import { NomeDaMarca } from "../componentes/NomeDaMarca";
import { useAvisosAbertos } from "../telas/avisos/useAvisosAbertos";
import { useSessao } from "../sessao/Sessao";
import { BarraInferior } from "./BarraInferior";
import { itemDaRota, itensPara } from "./itens";
import { Mais } from "./Mais";
import { MenuLateral } from "./MenuLateral";

/**
 * O quadro de toda tela: até 1023 px, cabeçalho compacto e barra inferior fixa; a partir de
 * 1024 px, menu lateral. Com a assinatura vencida, um aviso fixo de somente leitura.
 */
export function Moldura({ children }: { children: ReactNode }) {
  const { perfil, usuario, empresa, somenteLeitura } = useSessao();
  const avisosAbertos = useAvisosAbertos();
  const selos = { avisos: avisosAbertos };
  const [local] = useLocation();
  const [maisAberto, setMaisAberto] = useState(false);
  // De onde abriu: pela barra mostra as telas de "Mais"; pelo menu lateral, só a conta.
  const [origem, setOrigem] = useState<"barra" | "menu">("barra");
  const abrirMais = (de: "barra" | "menu") => {
    setOrigem(de);
    setMaisAberto(true);
  };
  const ativo = itemDaRota(local);
  const itens = itensPara(perfil, usuario.superAdmin);
  const todos = [...itens.principais, ...itens.mais];

  // A barra aparece sempre no celular, mesmo sem telas principais (perfil gerador ou cliente,
  // super administrador incluído): só com "Mais", que leva a sair, trocar de empresa e à
  // Plataforma. Sem ela, abaixo de 1024 px não haveria como sair nem navegar.
  return (
    <div className="app-moldura" data-com-barra="">
      <a href="#conteudo" className="app-pular">
        Pular para o conteúdo
      </a>
      <MenuLateral itens={todos} ativo={ativo} selos={selos} aoTrocarEmpresa={() => abrirMais("menu")} />
      <div className="app-coluna">
        <header className="app-cabecalho">
          <NomeDaMarca nome={empresa.marca.nomeExibicao} />
          {somenteLeitura && <Etiqueta tom="ambar">Somente leitura</Etiqueta>}
        </header>
        {somenteLeitura && (
          <p className="app-aviso-leitura" role="status">
            <strong>Assinatura vencida.</strong> Você pode consultar tudo, mas não gravar. Fale com o administrador da
            empresa.
          </p>
        )}
        <main id="conteudo" className="app-conteudo" tabIndex={-1}>
          {children}
        </main>
      </div>
      <BarraInferior
        itens={itens.principais}
        ativo={ativo}
        maisAtivo={itens.mais.some((i) => i.id === ativo)}
        aoAbrirMais={() => abrirMais("barra")}
      />
      <Mais
        aberta={maisAberto}
        aoMudar={setMaisAberto}
        itens={origem === "barra" ? itens.mais : []}
        ativo={ativo}
        selos={selos}
      />
    </div>
  );
}
