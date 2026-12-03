import { useEffect, useState } from "react";
import { Redirect } from "wouter";
import { Carregando } from "../componentes/Carregando";
import { TelaCheia } from "../componentes/TelaCheia";
import { MARCA_PADRAO } from "../tema/tema";
import { lerSessaoExpirada, useImplementacaoDeAutenticacao } from "./index";

function useTitulo(titulo: string) {
  useEffect(() => {
    document.title = `${titulo} | ${MARCA_PADRAO.nomeExibicao}`;
  }, [titulo]);
}

/** /painel/entrar. Quem já entrou segue para o painel. */
export function Entrar() {
  const { estado, FormularioDeEntrar } = useImplementacaoDeAutenticacao();
  const [expirada] = useState(lerSessaoExpirada);
  useTitulo("Entrar");

  if (estado === "carregando") return <Carregando cheio />;
  if (estado === "autenticado") return <Redirect to="/" replace />;
  return (
    <TelaCheia
      marca={MARCA_PADRAO.nomeExibicao}
      titulo="Entrar no painel"
      texto={expirada ? "Sua sessão terminou. Entre de novo para continuar." : "Use o e-mail da sua conta."}
    >
      <div className="app-formulario-entrada">
        <FormularioDeEntrar />
      </div>
    </TelaCheia>
  );
}

/** /painel/criar-conta: só pelo link do convite (não há link público para cá). */
export function CriarConta() {
  const { estado, FormularioDeCriarConta } = useImplementacaoDeAutenticacao();
  useTitulo("Criar conta");

  if (estado === "carregando") return <Carregando cheio />;
  return (
    <TelaCheia
      marca={MARCA_PADRAO.nomeExibicao}
      titulo="Criar sua conta"
      texto="Você recebeu um convite. Crie a conta com o mesmo e-mail do convite."
    >
      <div className="app-formulario-entrada">
        <FormularioDeCriarConta />
      </div>
    </TelaCheia>
  );
}
