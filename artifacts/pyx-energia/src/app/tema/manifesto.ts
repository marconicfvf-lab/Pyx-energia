// Manifesto do app instalado no celular: o que o app aponta no <head> e o que devolve ao sair.
// Arquivo puro (sem DOM): testado com `node --test`.

/** O app e a API ficam na mesma origem; `base` só existe para quem hospedar a API em outro endereço. */
export function enderecoDoManifesto(slug: string, base = ""): string {
  return `${base.replace(/\/+$/, "")}/api/manifesto?empresa=${encodeURIComponent(slug)}`;
}

/**
 * O endereço a apontar no <link rel="manifest">: só com a empresa conhecida. Sem `slug` (tela de entrar,
 * estados de acesso, plataforma sem empresa) não se aponta nada, e o instalador não vê manifesto algum.
 */
export function manifestoDoApp(slug: string | null | undefined, base = ""): string | null {
  return slug ? enderecoDoManifesto(slug, base) : null;
}

export type Restauracao = { acao: "remover" } | { acao: "definir"; valor: string };

/**
 * O que fazer com o <link rel="manifest"> ao sair ou trocar de empresa. `anterior` é o `href` que havia
 * antes de o app mexer (null = não havia link): se não havia, o link criado pelo app sai; se havia, volta.
 */
export function restauracaoDoManifesto(anterior: string | null): Restauracao {
  return anterior === null ? { acao: "remover" } : { acao: "definir", valor: anterior };
}
