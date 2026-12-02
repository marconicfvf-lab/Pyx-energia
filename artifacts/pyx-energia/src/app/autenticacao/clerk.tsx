// Entrada pelo Clerk (produção). Veio do antigo `src/auth-shell.tsx`: a chave publicável e o
// proxy são lidos do mesmo jeito; as telas passaram para /painel/entrar e /painel/criar-conta.
// A API lê a sessão pelo cookie do Clerk (mesmo domínio), então não há token a repassar.
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { ClerkProvider, SignIn, SignUp, useClerk, useUser } from "@clerk/react";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { shadcn } from "@clerk/themes";
import { useQueryClient } from "@tanstack/react-query";
import { navigate } from "wouter/use-browser-location";
import { MARCA_PADRAO } from "../tema/tema";
import { ContextoDeAutenticacao, type ImplementacaoDeAutenticacao } from "./index";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const painel = `${basePath}/painel`;
const entrar = `${painel}/entrar`;
const criarConta = `${painel}/criar-conta`;

const clerkPubKey = publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "none" as const,
  },
  variables: {
    colorPrimary: MARCA_PADRAO.corPrimaria,
    colorForeground: MARCA_PADRAO.corPrimaria,
    colorMutedForeground: "#46544E",
    colorDanger: "#A3261A",
    colorBackground: "#FFFDF6",
    colorInput: "#FFFFFF",
    colorInputForeground: MARCA_PADRAO.corPrimaria,
    colorNeutral: "#D9D4C3",
    fontFamily: "Inter, sans-serif",
    borderRadius: "0.5rem",
  },
  elements: {
    rootBox: "w-full",
    cardBox: "w-full max-w-full overflow-hidden !shadow-none !border-0 !bg-transparent",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none !p-0",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
  },
};

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const client = useQueryClient();
  const previousUser = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (previousUser.current !== undefined && previousUser.current !== userId) {
        client.clear();
        // A empresa escolhida era da pessoa anterior (celular compartilhado).
        try {
          localStorage.removeItem("pyx.empresaId");
        } catch {
          // sem localStorage: nada guardado
        }
      }
      previousUser.current = userId;
    });
    return unsubscribe;
  }, [addListener, client]);
  return null;
}

/** Entrar, sem o link público de "criar conta" (só se entra por convite). */
function FormularioDeEntrar() {
  return (
    <SignIn
      routing="path"
      path={entrar}
      signUpUrl={criarConta}
      fallbackRedirectUrl={painel}
      appearance={{ elements: { footerAction: "!hidden" } }}
    />
  );
}

/** Criar conta: o destino do link do convite. */
function FormularioDeCriarConta() {
  return <SignUp routing="path" path={criarConta} signInUrl={entrar} fallbackRedirectUrl={painel} />;
}

function ImplementacaoClerk({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, user } = useUser();
  const { signOut } = useClerk();

  const valor = useMemo<ImplementacaoDeAutenticacao>(
    () => ({
      estado: !isLoaded ? "carregando" : isSignedIn ? "autenticado" : "anonimo",
      nome: user?.fullName || user?.primaryEmailAddress?.emailAddress || null,
      // Sair (e o 401 no meio do uso) volta para a tela de entrar do app, nunca para a home do site.
      sair: () => signOut({ redirectUrl: entrar }),
      FormularioDeEntrar,
      FormularioDeCriarConta,
    }),
    [isLoaded, isSignedIn, user, signOut],
  );

  return <ContextoDeAutenticacao.Provider value={valor}>{children}</ContextoDeAutenticacao.Provider>;
}

export function ProvedorClerk({ children }: { children: ReactNode }) {
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={entrar}
      signUpUrl={criarConta}
      afterSignOutUrl={entrar}
      localization={{
        signIn: { start: { title: "Bem-vindo de volta", subtitle: "Entre para acessar o painel" } },
        signUp: { start: { title: "Crie sua conta", subtitle: "Use o e-mail em que você recebeu o convite" } },
      }}
      // Os caminhos do Clerk já vêm com a base; `navigate` do wouter trabalha com o caminho inteiro.
      routerPush={(to) => navigate(to)}
      routerReplace={(to) => navigate(to, { replace: true })}
    >
      <ClerkQueryClientCacheInvalidator />
      <ImplementacaoClerk>{children}</ImplementacaoClerk>
    </ClerkProvider>
  );
}
