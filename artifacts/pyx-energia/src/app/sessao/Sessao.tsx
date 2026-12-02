// A sessão do app: quem é a pessoa (GET /eu), em que empresa está, com que perfil, e os estados
// de acesso. Também ouve os erros de todas as consultas: um `sem_acesso`, `empresa_suspensa` ou
// `empresa_invalida` no meio do uso muda o estado (e as telas, desmontadas, param de consultar);
// um 401 leva à tela de entrar uma vez só.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  getGetEuQueryKey,
  useGetEu,
  type Configuracoes,
  type EuVinculosItem,
  type Marca,
  type Perfil,
} from "@workspace/api-client-react";
import { esquecerSessaoExpirada, marcarSessaoExpirada, useAutenticacao } from "../autenticacao";
import { codigoDoErro, statusDoErro } from "../lib/erros";
import { Tema } from "../tema/Tema";
import { estadoDoEu, estadoPorCodigo } from "./estadoDoEu";
import { TelaDoEstado } from "./estados";

export type Vinculo = EuVinculosItem;

export interface Sessao {
  usuario: { nome: string | null; email: string; superAdmin: boolean };
  empresa: { id: number; nome: string; slug: string; marca: Marca };
  perfil: Perfil;
  /** Assinatura vencida: as telas abrem, mas os botões de gravar ficam desabilitados. */
  somenteLeitura: boolean;
  configuracoes: {
    origensLead: string[];
    diasLeadParado: number;
    motivosPerda?: string[];
    estadosAtendidos?: string[];
  };
  vinculos: Vinculo[];
  trocarEmpresa(id: number): void;
}

export type EstadoDaSessao =
  | { tipo: "carregando" }
  | { tipo: "sem_acesso" }
  | { tipo: "empresa_suspensa" }
  | { tipo: "escolher_empresa"; vinculos: Vinculo[] }
  | { tipo: "erro"; tentarDeNovo(): void }
  | { tipo: "pronta"; sessao: Sessao };

/** O que as telas de estado precisam além do estado: vínculos, trocar de empresa e tentar de novo. */
export interface ControleDaSessao {
  estado: EstadoDaSessao;
  vinculos: Vinculo[];
  empresaAtual: number | null;
  trocarEmpresa(id: number): void;
  tentarDeNovo(): void;
}

const CHAVE_EMPRESA = "pyx.empresaId";
const CONFIGURACOES_VAZIAS: Sessao["configuracoes"] = { origensLead: [], diasLeadParado: 7 };

function lerEmpresaGuardada(): number | null {
  try {
    const valor = localStorage.getItem(CHAVE_EMPRESA);
    return valor && /^[1-9]\d*$/.test(valor) ? Number(valor) : null;
  } catch {
    return null;
  }
}

function guardarEmpresa(id: number | null): void {
  try {
    if (id === null) localStorage.removeItem(CHAVE_EMPRESA);
    else localStorage.setItem(CHAVE_EMPRESA, String(id));
  } catch {
    // sem localStorage: a API recebe sem empresa e responde pelo vínculo único, se houver
  }
}

/** Tira do cache tudo o que é da empresa anterior e pede o /eu de novo. */
function recomecar(cliente: QueryClient): void {
  const chaveDoEu = getGetEuQueryKey();
  cliente.getMutationCache().clear();
  cliente.removeQueries({ predicate: (q) => q.queryKey[0] !== chaveDoEu[0] });
  void cliente.resetQueries({ queryKey: chaveDoEu });
}

type Forcado = "sem_acesso" | "empresa_suspensa" | "escolher_empresa";

const ContextoDoControle = createContext<ControleDaSessao | null>(null);
const ContextoDaSessao = createContext<Sessao | null>(null);

export function ProvedorDeSessao({ children }: { children: ReactNode }) {
  const cliente = useQueryClient();
  const { sair } = useAutenticacao();
  const [guardada, setGuardada] = useState<number | null>(lerEmpresaGuardada);
  const [forcado, setForcado] = useState<Forcado | null>(null);
  const [falhaAoRecarregar, setFalhaAoRecarregar] = useState(false);
  const recarregadoPara = useRef<number | null>(null);
  const saindo = useRef(false);

  // Volta a conferir o acesso sempre que o app volta para a frente (suspensão, vencimento).
  const eu = useGetEu({ query: { queryKey: getGetEuQueryKey(), refetchOnWindowFocus: true } });
  const { isFetching: buscandoEu, refetch: buscarEu } = eu;

  // Entrou de novo: o aviso de sessão expirada já cumpriu o papel.
  useEffect(() => {
    esquecerSessaoExpirada();
  }, []);

  // Erros de qualquer consulta ou gravação, durante o uso.
  useEffect(() => {
    const tratar = (erro: unknown) => {
      if (statusDoErro(erro) === 401) {
        if (saindo.current) return;
        saindo.current = true;
        marcarSessaoExpirada();
        cliente.clear();
        void sair();
        return;
      }
      const codigo = codigoDoErro(erro);
      if (codigo === "assinatura_vencida") {
        // A assinatura venceu agora: o /eu passa a dizer somente leitura.
        void cliente.invalidateQueries({ queryKey: getGetEuQueryKey() });
        return;
      }
      const novo = estadoPorCodigo(codigo);
      if (novo) setForcado((atual) => atual ?? novo);
    };
    const semConsultas = cliente.getQueryCache().subscribe((evento) => {
      if (evento.type === "updated" && evento.action.type === "error") tratar(evento.action.error);
    });
    const semGravacoes = cliente.getMutationCache().subscribe((evento) => {
      if (evento.type === "updated" && evento.action.type === "error") tratar(evento.action.error);
    });
    return () => {
      semConsultas();
      semGravacoes();
    };
  }, [cliente, sair]);

  const derivado = useMemo(() => (eu.data ? estadoDoEu(eu.data, guardada) : null), [eu.data, guardada]);

  // Grava a empresa decidida e, numa troca em andamento, pede o /eu de novo (uma vez por empresa).
  useEffect(() => {
    if (!derivado) return;
    if (derivado.guardar !== undefined) {
      guardarEmpresa(derivado.guardar);
      setGuardada(derivado.guardar);
      return;
    }
    if (derivado.tipo !== "recarregar") return;
    if (recarregadoPara.current === guardada) {
      // Já pediu de novo com esta empresa e o /eu continua vindo de outra: para, sem laço.
      if (!buscandoEu) setFalhaAoRecarregar(true);
      return;
    }
    recarregadoPara.current = guardada;
    void buscarEu();
  }, [derivado, guardada, buscandoEu, buscarEu]);

  const trocarEmpresa = useCallback(
    (id: number) => {
      guardarEmpresa(id);
      setGuardada(id);
      setForcado(null);
      setFalhaAoRecarregar(false);
      recarregadoPara.current = null;
      recomecar(cliente);
    },
    [cliente],
  );

  const tentarDeNovo = useCallback(() => {
    setForcado(null);
    setFalhaAoRecarregar(false);
    recarregadoPara.current = null;
    recomecar(cliente);
  }, [cliente]);

  const estado = useMemo<EstadoDaSessao>(() => {
    const vinculos = eu.data?.vinculos ?? [];
    if (forcado === "sem_acesso") return { tipo: "sem_acesso" };
    if (forcado === "empresa_suspensa") return { tipo: "empresa_suspensa" };
    if (forcado === "escolher_empresa") {
      return vinculos.length > 1 ? { tipo: "escolher_empresa", vinculos } : { tipo: "erro", tentarDeNovo };
    }
    if (falhaAoRecarregar) return { tipo: "erro", tentarDeNovo };
    if (!eu.data || !derivado) {
      return eu.isError ? { tipo: "erro", tentarDeNovo } : { tipo: "carregando" };
    }
    switch (derivado.tipo) {
      case "sem_acesso":
        return { tipo: "sem_acesso" };
      case "empresa_suspensa":
        return { tipo: "empresa_suspensa" };
      case "escolher_empresa":
        return { tipo: "escolher_empresa", vinculos };
      case "recarregar":
        return { tipo: "carregando" };
      case "pronta": {
        const ativa = eu.data.empresaAtiva!;
        const { usuario } = eu.data;
        return {
          tipo: "pronta",
          sessao: {
            usuario: { nome: usuario.nome, email: usuario.email, superAdmin: usuario.superAdmin },
            empresa: { id: ativa.id, nome: ativa.nome, slug: ativa.slug, marca: ativa.marca },
            perfil: ativa.perfil,
            somenteLeitura: ativa.somenteLeitura,
            configuracoes: (ativa.configuracoes as Configuracoes | undefined) ?? CONFIGURACOES_VAZIAS,
            vinculos,
            trocarEmpresa,
          },
        };
      }
    }
  }, [eu.data, eu.isError, derivado, forcado, falhaAoRecarregar, trocarEmpresa, tentarDeNovo]);

  const controle = useMemo<ControleDaSessao>(
    () => ({ estado, vinculos: eu.data?.vinculos ?? [], empresaAtual: guardada, trocarEmpresa, tentarDeNovo }),
    [estado, eu.data, guardada, trocarEmpresa, tentarDeNovo],
  );

  return <ContextoDoControle.Provider value={controle}>{children}</ContextoDoControle.Provider>;
}

export function useControleDaSessao(): ControleDaSessao {
  const valor = useContext(ContextoDoControle);
  if (!valor) throw new Error("useControleDaSessao fora de <ProvedorDeSessao>");
  return valor;
}

/** Só renderiza os filhos com a sessão pronta, já com as cores da empresa; senão, a tela do estado. */
export function SessaoPronta({ children }: { children: ReactNode }) {
  const { estado } = useControleDaSessao();
  if (estado.tipo !== "pronta") return <TelaDoEstado estado={estado} />;
  return (
    <ContextoDaSessao.Provider value={estado.sessao}>
      <Tema marca={estado.sessao.empresa.marca}>{children}</Tema>
    </ContextoDaSessao.Provider>
  );
}

/** A sessão pronta. Só dentro de <SessaoPronta>. */
export function useSessao(): Sessao {
  const valor = useContext(ContextoDaSessao);
  if (!valor) throw new Error("useSessao fora de <SessaoPronta>");
  return valor;
}
