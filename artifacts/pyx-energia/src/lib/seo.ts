import { useEffect } from "react";

export const SITE_ORIGIN = "https://pyxenergia.com";

export type SeoPage = {
  path: string;
  file: string;
  title: string;
  description: string;
  ogTitle: string;
  ogDescription: string;
  /** Trechos que o HTML pré-renderizado precisa conter (h1 e texto principal). */
  markers: readonly string[];
  robots?: string;
};

export function canonicalUrl(path: string): string {
  return path === "/" ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${path}`;
}

export const pages = {
  home: {
    path: "/",
    file: "index.html",
    title: "PYX Energia | Até 35% de desconto na energia compensada",
    description:
      "Energia solar por assinatura no Nordeste. Desconto de até 35% sobre a energia compensada, conforme análise da fatura e condições da proposta, sem obras e sem investimento inicial. Simule sua economia.",
    ogTitle: "PYX Energia | Até 35% de desconto na energia compensada",
    ogDescription:
      "Marketplace de energia solar por assinatura para casas e empresas. Sem placas solares, sem obras e sem burocracia.",
    markers: ["Até 35%", "de desconto na energia compensada", "Absolutamente nenhuma"],
  },
  assinatura: {
    path: "/energia-solar-por-assinatura",
    file: "energia-solar-por-assinatura/index.html",
    title: "Energia solar por assinatura | PYX Energia",
    description:
      "Como funciona a energia solar por assinatura da PYX: marketplace de baixa tensão no Nordeste, desconto de até 35% conforme análise da fatura e condições da proposta, sem obras e sem investimento.",
    ogTitle: "Energia solar por assinatura | PYX Energia",
    ogDescription:
      "Marketplace de energia solar por assinatura para baixa tensão. Desconto de até 35% conforme análise da fatura e condições da proposta, sem obras e sem investimento inicial.",
    markers: ["Energia solar por assinatura, sem obras", "Neoenergia Pernambuco", "20%"],
  },
  recife: {
    path: "/recife",
    file: "recife/index.html",
    title: "Energia solar por assinatura em Recife | PYX Energia",
    description:
      "Energia solar por assinatura em Recife (PE), na área da Neoenergia Pernambuco. Desconto de até 35% sobre a energia compensada, conforme análise da fatura e condições da proposta, sem obras e sem investimento.",
    ogTitle: "Energia solar por assinatura em Recife | PYX Energia",
    ogDescription:
      "Assinatura de energia solar em Recife, com a Neoenergia Pernambuco. Desconto de até 35% conforme análise da fatura e condições da proposta, sem obras e sem investimento.",
    markers: ["Energia solar por assinatura em Recife", "Neoenergia Pernambuco"],
  },
  fortaleza: {
    path: "/fortaleza",
    file: "fortaleza/index.html",
    title: "Energia solar por assinatura em Fortaleza | PYX Energia",
    description:
      "Energia solar por assinatura em Fortaleza (CE), na área da Enel Ceará. Desconto de até 35% sobre a energia compensada, conforme análise da fatura e condições da proposta, sem obras e sem investimento.",
    ogTitle: "Energia solar por assinatura em Fortaleza | PYX Energia",
    ogDescription:
      "Assinatura de energia solar em Fortaleza, com a Enel Ceará. Desconto de até 35% conforme análise da fatura e condições da proposta, sem obras e sem investimento.",
    markers: ["Energia solar por assinatura em Fortaleza", "Enel Ceará"],
  },
  empresas: {
    path: "/empresas",
    file: "empresas/index.html",
    title: "PYX Empresas | Economia na conta de luz para empresas",
    description:
      "Para redes de farmácias, clínicas, supermercados e mercadinhos com contas em baixa tensão. Sem obra, sem investimento e sem trocar de distribuidora.",
    ogTitle: "PYX Empresas | Economia na conta de luz para empresas",
    ogDescription:
      "Para redes de farmácias, clínicas, supermercados e mercadinhos com contas em baixa tensão. Sem obra, sem investimento e sem trocar de distribuidora.",
    markers: ["Conta de luz acima de", "Sua empresa pode economizar"],
  },
  parceiros: {
    path: "/parceiros",
    file: "parceiros/index.html",
    title: "Programa de Parceiros | PYX Energia",
    description:
      "Indique energia solar por assinatura e ganhe todo mês: crédito de 1% para clientes, comissão para agentes e desconto na luz como benefício para empresas e entidades.",
    ogTitle: "Programa de Parceiros | PYX Energia",
    ogDescription:
      "Indique, venda ou ofereça energia mais barata aos seus e ganhe todo mês com a PYX. Sem taxa, sem meta e sem exclusividade.",
    markers: ["Programa de Parceiros PYX", "ganhe todo mês", "Agente PYX", "PYX Benefícios"],
  },
  privacidade: {
    path: "/privacidade",
    file: "privacidade/index.html",
    title: "Política de Privacidade | PYX Energia",
    description:
      "Como a PYX Energia trata os dados pessoais de quem visita o site, usa o simulador de economia ou pede uma proposta, em conformidade com a LGPD.",
    ogTitle: "Política de Privacidade | PYX Energia",
    ogDescription:
      "Como a PYX Energia trata os dados pessoais de quem visita o site, usa o simulador de economia ou pede uma proposta, em conformidade com a LGPD.",
    markers: ["Política de Privacidade", "Lei Geral de Proteção de Dados"],
  },
  notFound: {
    path: "/404",
    file: "404.html",
    title: "Página não encontrada | PYX Energia",
    description: "A página que você procura não existe ou foi movida.",
    ogTitle: "Página não encontrada | PYX Energia",
    ogDescription: "A página que você procura não existe ou foi movida.",
    markers: ["Página não encontrada"],
    robots: "noindex, nofollow",
  },
} as const satisfies Record<string, SeoPage>;

export type PageKey = keyof typeof pages;

function setMeta(attr: "name" | "property", key: string, content: string): void {
  let el = document.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

/** Mantém título, descrição e canonical alinhados à rota quando o JS assume a página. */
export function usePageMeta(page: SeoPage): void {
  useEffect(() => {
    document.title = page.title;
    setMeta("name", "description", page.description);
    setMeta("property", "og:title", page.ogTitle);
    setMeta("property", "og:description", page.ogDescription);
    setMeta("property", "twitter:title", page.ogTitle);
    setMeta("property", "twitter:description", page.ogDescription);
    const url = canonicalUrl(page.path === "/404" ? "/" : page.path);
    if (!page.robots) {
      setMeta("property", "og:url", url);
      setMeta("property", "twitter:url", url);
      let link = document.querySelector('link[rel="canonical"]');
      if (!link) {
        link = document.createElement("link");
        link.setAttribute("rel", "canonical");
        document.head.appendChild(link);
      }
      link.setAttribute("href", url);
    }
    if (page.robots) setMeta("name", "robots", page.robots);
  }, [page]);
}
