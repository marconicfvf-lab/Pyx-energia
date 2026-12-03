import { useEffect } from "react";
import { manifestoDoApp, restauracaoDoManifesto } from "./manifesto";

/**
 * Com a empresa conhecida, aponta o <link rel="manifest"> para o manifesto dela (nome e cores da marca,
 * para o app instalado no celular); ao sair ou trocar de empresa, devolve o que havia. Não desenha nada.
 */
export function ManifestoDoApp({ slug }: { slug: string | null | undefined }) {
  useEffect(() => {
    const endereco = manifestoDoApp(slug);
    if (endereco === null) return;

    const existente = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const link = existente ?? document.head.appendChild(Object.assign(document.createElement("link"), { rel: "manifest" }));
    const anterior = existente ? existente.getAttribute("href") : null;
    link.setAttribute("href", endereco);

    return () => {
      const volta = restauracaoDoManifesto(anterior);
      if (volta.acao === "remover") link.remove();
      else link.setAttribute("href", volta.valor);
    };
  }, [slug]);

  return null;
}
