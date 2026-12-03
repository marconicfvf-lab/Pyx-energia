// A sessão do app: quem é a pessoa (GET /eu), em que empresa está, com que perfil, e os estados
// de acesso. Também ouve os erros de todas as consultas: um `sem_acesso`, `empresa_suspensa` ou
// `empresa_invalida` no meio do uso muda o estado (e as telas, desmontadas, param de consultar);
// um 401 leva à tela de entrar uma vez só.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  clearStoredEmpresaId,
  EMPRESA_STORAGE_KEY,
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
import {
  empresaDeOutraAba,
  entradaDaSessao,
  estadoDoEu,
  estadoPorCodigo,
  forcadoAposEuNovo,
  type EntradaDaSessao,
  type Forcado,
} from "./estadoDoEu";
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
  /** Com a empresa bloqueada, o super administrador ainda alcança a plataforma (veja `entradaDaSessao`). */
  entrada: EntradaDaSessao;
  vinculos: Vinculo[];
  empresaAtual: number | null;
  trocarEmpresa(id: number): void;
  tentarDeNovo(): void;
}

const CONFIGURACOES_VAZIAS: Sessao["configuracoes"] = { origensLead: [], diasLeadParado: 7 };

// A chave mora em @workspace/api-client-react, que é quem põe o cabeçalho X-Empresa-Id.
function lerEmpresaGuardada(): number | null {
  try {
    const valor = localStorage.getItem(EMPRESA_STORAGE_KEY);
    return valor && /^[1-9]\d*$/.test(valor) ? Number(valor) : null;
  } catch {
    return null;
  }
}

function guardarEmpresa(id: number | null): void {
  if (id === null) {
    clearStoredEmpresaId();
    return;
  }
  try {
    localStorage.setItem(EMPRESA_STORAGE_KEY, String(id));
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

const ContextoDoControle = createContext<ControleDaSessao | null>(null);
const ContextoDaSessao = createContext<Sessao | null>(null);

/** Quem está na tela, para a Plataforma: vale na sessão pronta e no modo "só a plataforma" (sem empresa). */
export interface QuemSou {
  superAdmin: boolean;
  /** A empresa em que a sessão está; nulo quando não há empresa (modo só a plataforma). */
  empresaId: number | null;
}
const ContextoSoPlataforma = createContext<QuemSou | null>(null);

export function ProvedorSoPlataforma({ children }: { children: ReactNode }) {
  const valor = useMemo<QuemSou>(() => ({ superAdmin: true, empresaId: null }), []);
  return <ContextoSoPlataforma.Provider value={valor}>{children}</ContextoSoPlataforma.Provider>;
}

/** Funciona dentro da sessão pronta e dentro do modo só a plataforma. Fora dos dois, ninguém é super administrador. */
export function useQuemSou(): QuemSou {
  const solo = useContext(ContextoSoPlataforma);
  const sessao = useContext(ContextoDaSessao);
  if (solo) return solo;
  if (sessao) return { superAdmin: sessao.usuario.superAdmin, empresaId: sessao.empresa.id };
  return { superAdmin: false, empresaId: null };
}

export function ProvedorDeSessao({ children }: { children: ReactNode }) {
  const cliente = useQueryClient();
  const { sair } = useAutenticacao();
  const [guardada, setGuardada] = useState<number | null>(lerEmpresaGuardada);
  const [caminho] = useLocation();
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

  // Super administrador que reativou a empresa na plataforma: o /eu novo diz que está tudo bem, então o
  // bloqueio guardado de um erro anterior (sem acesso, suspensa) não vale mais; sem isso a tela de
  // suspensão ficaria até recarregar. Só roda quando chega um /eu novo, nunca por causa do próprio
  // bloqueio: não há laço. A decisão é de `forcadoAposEuNovo`, calculada dentro do efeito.
  useEffect(() => {
    const pronta = derivado?.tipo === "pronta";
    const superAdmin = Boolean(eu.data?.usuario.superAdmin);
    setForcado((atual) => forcadoAposEuNovo(atual, { superAdmin, pronta }));
    // Só o /eu novo dispara; `derivado` é o deste mesmo render.
  }, [eu.dataUpdatedAt, eu.data?.usuario.superAdmin]);

  const entrada = useMemo(() => entradaDaSessao(eu.data, guardada, caminho, forcado), [eu.data, guardada, caminho, forcado]);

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

  // Outra aba trocou de empresa (ou saiu): os pedidos desta aba já vão com a empresa nova, então a
  // tela passa a mostrar a mesma, com o mesmo recomeço da troca (cache limpo, /eu relido).
  const guardadaAgora = useRef(guardada);
  useEffect(() => {
    guardadaAgora.current = guardada;
  }, [guardada]);
  useEffect(() => {
    const aoMudarArmazenamento = (evento: StorageEvent) => {
      const nova = empresaDeOutraAba(evento, EMPRESA_STORAGE_KEY, guardadaAgora.current);
      if (nova === undefined) return;
      guardadaAgora.current = nova;
      setGuardada(nova);
      setForcado(null);
      setFalhaAoRecarregar(false);
      recarregadoPara.current = null;
      recomecar(cliente);
    };
    window.addEventListener("storage", aoMudarArmazenamento);
    return () => window.removeEventListener("storage", aoMudarArmazenamento);
  }, [cliente]);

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
    () => ({ estado, entrada, vinculos: eu.data?.vinculos ?? [], empresaAtual: guardada, trocarEmpresa, tentarDeNovo }),
    [estado, entrada, eu.data, guardada, trocarEmpresa, tentarDeNovo],
  );

  return <ContextoDoControle.Provider value={controle}>{children}</ContextoDoControle.Provider>;
}

export function useControleDaSessao(): ControleDaSessao {
  const valor = useContext(ContextoDoControle);
  if (!valor) throw new Error("useControleDaSessao fora de <ProvedorDeSessao>");
  return valor;
}

/**
 * Só renderiza os filhos com a sessão pronta, já com as cores da empresa; senão, a tela do estado. Com a
 * empresa suspensa ou sem vínculo, o super administrador em `/plataforma` vê `soPlataforma` (a Plataforma
 * numa moldura mínima, sem empresa).
 */
export function SessaoPronta({ children, soPlataforma }: { children: ReactNode; soPlataforma?: ReactNode }) {
  const { estado, entrada } = useControleDaSessao();
  if (entrada === "so_plataforma" && soPlataforma) {
    return <ProvedorSoPlataforma>{soPlataforma}</ProvedorSoPlataforma>;
  }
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
