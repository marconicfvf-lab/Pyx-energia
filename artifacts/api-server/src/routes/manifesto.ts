import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { empresasTable, plataforma } from "@workspace/db";
import { responderErro } from "../middlewares/contexto";

const manifestoRouter: IRouter = Router();

// Mesmo formato do campo `slug` do cadastro de empresas; checado antes de consultar o banco.
const FORMATO_DO_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TAMANHO_MAXIMO_DO_SLUG = 63;
const COR_HEX = /^#[0-9A-Fa-f]{6}$/;

// Cores do produto, usadas quando a marca salva não traz uma delas.
const COR_PRIMARIA_PADRAO = "#0E2A22";
const COR_FUNDO_PADRAO = "#F6F4EC";

// Ícones que já existem em artifacts/pyx-energia/public, com caminho a partir da raiz do site.
const ICONES = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/apple-touch-icon.png", sizes: "180x180", type: "image/png", purpose: "any" },
];

function cor(valor: unknown, padrao: string): string {
  return typeof valor === "string" && COR_HEX.test(valor) ? valor : padrao;
}

/**
 * Manifesto do app instalado no celular: só o nome de exibição e as cores. Não são segredo: de
 * uma empresa ativa, aparecem para qualquer pessoa que instale o app (a tela de entrar mostra a
 * marca padrão do produto, não a da empresa). Nada mais é devolvido. Empresa inexistente, suspensa, identificador malformado e parâmetro ausente dão o mesmo 404,
 * para a rota não revelar quais empresas existem nem quais estão suspensas.
 */
manifestoRouter.get("/manifesto", async (req, res): Promise<void> => {
  const slug = req.query["empresa"];
  if (typeof slug !== "string" || slug.length > TAMANHO_MAXIMO_DO_SLUG || !FORMATO_DO_SLUG.test(slug)) {
    responderErro(res, 404, "nao_encontrado");
    return;
  }

  const [empresa] = await plataforma((tx) =>
    tx
      .select({ nome: empresasTable.nome, situacao: empresasTable.situacao, marca: empresasTable.marca })
      .from(empresasTable)
      .where(eq(empresasTable.slug, slug))
      .limit(1),
  );
  if (!empresa || empresa.situacao !== "ativa") {
    responderErro(res, 404, "nao_encontrado");
    return;
  }

  const marca: Partial<typeof empresa.marca> = empresa.marca ?? {};
  const nome =
    typeof marca.nomeExibicao === "string" && marca.nomeExibicao.trim() !== "" ? marca.nomeExibicao : empresa.nome;

  res
    .status(200)
    .type("application/manifest+json")
    // s-maxage: a CDN guarda também, e absorve o tráfego anônimo.
    .set("Cache-Control", "public, max-age=300, s-maxage=300")
    .send(
      JSON.stringify({
        name: nome,
        short_name: nome,
        start_url: "/painel",
        scope: "/painel",
        display: "standalone",
        background_color: cor(marca.corFundo, COR_FUNDO_PADRAO),
        theme_color: cor(marca.corPrimaria, COR_PRIMARIA_PADRAO),
        icons: ICONES,
      }),
    );
});

export default manifestoRouter;
