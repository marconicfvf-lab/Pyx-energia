// Quem está usando o app. Duas implementações: Clerk (produção) e a entrada de desenvolvimento
// (só com o servidor do Vite e VITE_DEV_USUARIO; fica fora do build de produção).
import { createContext, createElement, useContext, useEffect, useState, type ComponentType, type FC, type ReactNode } from "react";
import { MARCA_PADRAO } from "../tema/tema";
import { Carregando } from "../componentes/Carregando";
import { TelaCheia } from "../componentes/TelaCheia";

export interface Autenticacao {
  estado: "carregando" | "anonimo" | "autenticado";
  nome: string | null;
  sair(): Promise<void>;
}

/** O que cada implementação entrega: o estado e os formulários das telas de entrar e criar conta. */
export interface ImplementacaoDeAutenticacao extends Autenticacao {
  FormularioDeEntrar: ComponentType;
  FormularioDeCriarConta: ComponentType;
}

export const ContextoDeAutenticacao = createContext<ImplementacaoDeAutenticacao | null>(null);

export function useAutenticacao(): Autenticacao {
  return useImplementacaoDeAutenticacao();
}

export function useImplementacaoDeAutenticacao(): ImplementacaoDeAutenticacao {
  const valor = useContext(ContextoDeAutenticacao);
  if (!valor) throw new Error("useAutenticacao fora de <ProvedorDeAutenticacao>");
  return valor;
}

const SESSAO_EXPIRADA = "pyx.sessaoExpirada";

/** Marca que a API respondeu 401 no meio do uso, para a tela de entrar explicar o porquê. */
export function marcarSessaoExpirada(): void {
  try {
    sessionStorage.setItem(SESSAO_EXPIRADA, "1");
  } catch {
    // sem sessionStorage (modo privado antigo): só não mostra o aviso
  }
}

/**
 * Lê a marca de sessão expirada sem apagar: o Clerk pode recarregar a tela de entrar ao
 * redirecionar depois do signOut, e o aviso precisa continuar lá.
 */
export function lerSessaoExpirada(): boolean {
  try {
    return sessionStorage.getItem(SESSAO_EXPIRADA) === "1";
  } catch {
    return false;
  }
}

/** Apaga a marca quando a pessoa entra de novo. */
export function esquecerSessaoExpirada(): void {
  try {
    sessionStorage.removeItem(SESSAO_EXPIRADA);
  } catch {
    // sem sessionStorage: nada guardado
  }
}

type Provedor = FC<{ children: ReactNode }>;
type Escolha = { Provedor: Provedor } | "sem_configuracao" | "falhou";

/** Em produção a chave do Clerk sai do domínio (como antes); em desenvolvimento, da variável. */
function clerkConfigurado(): boolean {
  return import.meta.env.PROD || Boolean(import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
}

async function escolherImplementacao(): Promise<Escolha> {
  // `import.meta.env.DEV` é `false` no build de produção: o ramo some e o arquivo nem vira chunk.
  if (import.meta.env.DEV) {
    if (import.meta.env.VITE_DEV_USUARIO) {
      const { ProvedorDeDesenvolvimento } = await import("./desenvolvimento");
      return { Provedor: ProvedorDeDesenvolvimento };
    }
  }
  if (clerkConfigurado()) {
    const { ProvedorClerk } = await import("./clerk");
    return { Provedor: ProvedorClerk };
  }
  return "sem_configuracao";
}

export const ProvedorDeAutenticacao: FC<{ children: ReactNode }> = ({ children }) => {
  const [escolha, setEscolha] = useState<Escolha | null>(null);

  useEffect(() => {
    let vivo = true;
    escolherImplementacao().then(
      (e) => vivo && setEscolha(e),
      () => vivo && setEscolha("falhou"),
    );
    return () => {
      vivo = false;
    };
  }, []);

  if (escolha === null) return createElement(Carregando, { cheio: true });
  if (escolha === "sem_configuracao") {
    return createElement(TelaCheia, {
      marca: MARCA_PADRAO.nomeExibicao,
      titulo: "Entrada não configurada",
      texto: "O login do painel não está configurado neste ambiente. Fale com quem cuida do sistema.",
    });
  }
  if (escolha === "falhou") {
    return createElement(TelaCheia, {
      marca: MARCA_PADRAO.nomeExibicao,
      titulo: "Não foi possível abrir o painel",
      texto: "Confira a sua conexão e recarregue a página.",
    });
  }
  return createElement(escolha.Provedor, null, children);
};
