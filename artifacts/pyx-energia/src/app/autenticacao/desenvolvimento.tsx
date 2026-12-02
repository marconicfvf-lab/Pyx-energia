// Entrada de desenvolvimento: só existe com o servidor do Vite e VITE_DEV_USUARIO ligada. Este
// arquivo só é alcançado por import() dentro de `if (import.meta.env.DEV)`, então não entra no
// build de produção. A API de desenvolvimento aceita `Authorization: Bearer dev:<usuario>`.
import { useCallback, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { setAuthTokenGetter } from "@workspace/api-client-react";
import { useLocation } from "wouter";
import { Botao } from "../componentes/Botao";
import { Campo } from "../componentes/Campo";
import { ContextoDeAutenticacao, type ImplementacaoDeAutenticacao } from "./index";

const CHAVE = "pyx.devUsuario";
const CHAVE_EMPRESA = "pyx.empresaId";

const USUARIOS: Array<{ usuario: string; descricao: string }> = [
  { usuario: "dev_admin", descricao: "administrador da PYX" },
  { usuario: "dev_vendedor1", descricao: "vendedor da PYX" },
  { usuario: "dev_vendedor2", descricao: "vendedor da PYX" },
  { usuario: "dev_gerador", descricao: "perfil gerador na PYX" },
  { usuario: "dev_super", descricao: "super administrador" },
  { usuario: "dev_sem_vinculo", descricao: "sem empresa" },
  { usuario: "dev_duas_empresas", descricao: "administrador de duas empresas" },
];

function lerGuardado(): string | null {
  try {
    return localStorage.getItem(CHAVE);
  } catch {
    return null;
  }
}

function guardar(usuario: string): void {
  try {
    localStorage.setItem(CHAVE, usuario);
    // A empresa escolhida era de outro usuário.
    localStorage.removeItem(CHAVE_EMPRESA);
  } catch {
    // sem localStorage: vale só até recarregar
  }
}

/**
 * `?usuario=` na URL troca o usuário (e sai do endereço); senão vale o guardado; senão o de
 * VITE_DEV_USUARIO. Guardado vazio quer dizer que a pessoa saiu.
 */
function usuarioInicial(): string | null {
  const url = new URL(window.location.href);
  const pedido = url.searchParams.get("usuario")?.trim();
  if (pedido) {
    if (pedido !== lerGuardado()) guardar(pedido);
    url.searchParams.delete("usuario");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    return pedido;
  }
  const guardado = lerGuardado();
  if (guardado !== null) return guardado || null;
  return String(import.meta.env.VITE_DEV_USUARIO);
}

function usarToken(usuario: string | null): void {
  setAuthTokenGetter(usuario ? () => `dev:${usuario}` : null);
}

export function ProvedorDeDesenvolvimento({ children }: { children: ReactNode }) {
  const cliente = useQueryClient();
  const [usuario, setUsuario] = useState<string | null>(() => {
    const inicial = usuarioInicial();
    // Antes do primeiro render dos filhos, para a primeira consulta já ir com o token.
    usarToken(inicial);
    return inicial;
  });

  const trocar = useCallback(
    (novo: string | null) => {
      guardar(novo ?? "");
      usarToken(novo);
      cliente.clear();
      setUsuario(novo);
    },
    [cliente],
  );

  const valor = useMemo<ImplementacaoDeAutenticacao>(
    () => ({
      estado: usuario ? "autenticado" : "anonimo",
      nome: usuario,
      sair: async () => trocar(null),
      FormularioDeEntrar: () => <FormularioDeDesenvolvimento aoEntrar={trocar} />,
      FormularioDeCriarConta: () => (
        <p className="app-tela-cheia-texto">Em desenvolvimento não há criação de conta: escolha um usuário na tela de entrar.</p>
      ),
    }),
    [usuario, trocar],
  );

  return <ContextoDeAutenticacao.Provider value={valor}>{children}</ContextoDeAutenticacao.Provider>;
}

function FormularioDeDesenvolvimento({ aoEntrar }: { aoEntrar: (usuario: string) => void }) {
  const [, navegar] = useLocation();
  const [outro, setOutro] = useState("");

  function entrar(usuario: string) {
    aoEntrar(usuario);
    navegar("/");
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (outro.trim()) entrar(outro.trim());
  }

  return (
    <div className="app-dev-entrada">
      <p className="app-tela-cheia-texto">
        Entrada de desenvolvimento: só existe no servidor local. Escolha um usuário de exemplo.
      </p>
      <ul className="app-lista-escolha">
        {USUARIOS.map((u) => (
          <li key={u.usuario}>
            <button type="button" className="app-escolha" onClick={() => entrar(u.usuario)}>
              <span className="app-escolha-nome">{u.usuario}</span>
              <span className="app-escolha-detalhe">{u.descricao}</span>
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={enviar} className="app-dev-outro">
        <Campo rotulo="Outro usuário" value={outro} onChange={(e) => setOutro(e.target.value)} autoComplete="off" />
        <Botao type="submit" variante="secundario">
          Entrar
        </Botao>
      </form>
    </div>
  );
}
