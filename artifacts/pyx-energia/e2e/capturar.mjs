// Uso: node e2e/capturar.mjs <usuario> <rota> [largura]
// Abre <E2E_BASE_URL><rota>?usuario=<usuario> (o login de desenvolvimento), espera a rede parar
// e grava uma captura da página inteira em e2e/capturas/<usuario>-<rota>-<largura>.png.
// Usa o Playwright instalado no ambiente; ele não é dependência do projeto.
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LARGURA_PADRAO = 390;
const ALTURA = 844;

function usar() {
  console.error("Uso: node e2e/capturar.mjs <usuario> <rota> [largura]");
  console.error("Exemplo: node e2e/capturar.mjs dev_admin /painel/leads 390");
  process.exit(2);
}

async function carregarPlaywright() {
  try {
    return await import("playwright");
  } catch {
    // O pacote global é achado por require (NODE_PATH), não pelo import de módulos ES.
    return createRequire(import.meta.url)("playwright");
  }
}

const [usuario, rota, larguraTexto] = process.argv.slice(2);
if (!usuario || !rota) usar();
const largura = larguraTexto === undefined ? LARGURA_PADRAO : Number(larguraTexto);
if (!Number.isInteger(largura) || largura <= 0) usar();

const base = (process.env.E2E_BASE_URL || "http://localhost:5173").replace(/\/+$/, "");
const caminho = rota.startsWith("/") ? rota : `/${rota}`;
const url = `${base}${caminho}${caminho.includes("?") ? "&" : "?"}usuario=${encodeURIComponent(usuario)}`;

const slugDaRota = caminho.replace(/^\/+|\/+$/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "inicio";
const pasta = path.join(path.dirname(fileURLToPath(import.meta.url)), "capturas");
const arquivo = path.join(pasta, `${usuario}-${slugDaRota}-${largura}.png`);

const playwright = await carregarPlaywright();
const { chromium } = playwright.chromium ? playwright : playwright.default;
const navegador = await chromium.launch();
try {
  const contexto = await navegador.newContext({
    viewport: { width: largura, height: ALTURA },
    deviceScaleFactor: 2,
  });
  const pagina = await contexto.newPage();
  await pagina.goto(url, { waitUntil: "networkidle" });
  await mkdir(pasta, { recursive: true });
  await pagina.screenshot({ path: arquivo, fullPage: true });
  console.log(arquivo);
} finally {
  await navegador.close();
}
