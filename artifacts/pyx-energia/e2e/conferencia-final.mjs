// Conferência final das telas do app em largura de celular (Tarefa 10 da 1C).
// Uso (a partir de artifacts/pyx-energia, com a API e o front de desenvolvimento no ar):
//   node e2e/conferencia-final.mjs            # todos os perfis
//   node e2e/conferencia-final.mjs dev_admin  # só um perfil
// Para cada rota de cada perfil: abre a tela, confere que a página não tem rolagem horizontal
// (scrollWidth <= clientWidth), mede a altura de todo botão principal visível (mínimo 44 px) e grava
// a captura da página inteira em e2e/capturas/final-<perfil>-<rota>-390.png. No fim imprime a tabela
// e grava e2e/capturas/final-resultado.json. Sai com código 1 se alguma página rolar na horizontal
// ou tiver botão principal abaixo de 44 px.
// Usa o Playwright instalado no ambiente; ele não é dependência do projeto.
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LARGURA = 390;
const ALTURA = 844;
const MINIMO_DO_BOTAO = 44;

// Os ids vêm dos dados de exemplo (`semear`): lead 1 é do vendedor 1, lead 3 é do vendedor 2.
const ROTAS_DA_EMPRESA_PADRAO = [
  "/painel",
  "/painel/leads",
  "/painel/leads/novo",
  "/painel/leads/1",
  "/painel/leads/3",
  "/painel/clientes",
  "/painel/clientes/1",
  "/painel/conversas",
  "/painel/conversas/1",
  "/painel/campanhas",
  "/painel/geradores",
  "/painel/geradores/1",
  "/painel/equipe",
  "/painel/empresa",
  "/painel/avisos",
  "/painel/auditoria",
  "/painel/endereco-que-nao-existe",
];

const ROTAS_DA_DEMONSTRACAO = [
  "/painel/leads",
  "/painel/leads/novo",
  "/painel/leads/25",
  "/painel/clientes",
  "/painel/clientes/6",
  "/painel/conversas",
  "/painel/campanhas",
  "/painel/geradores",
  "/painel/geradores/4",
  "/painel/equipe",
  "/painel/empresa",
  "/painel/avisos",
  "/painel/auditoria",
];

const PERFIS = [
  { nome: "dev_admin", rotulo: "administrador", rotas: ROTAS_DA_EMPRESA_PADRAO, mais: true },
  { nome: "dev_vendedor1", rotulo: "vendedor", rotas: ROTAS_DA_EMPRESA_PADRAO, mais: true },
  { nome: "dev_duas_empresas", rotulo: "administrador (Demonstração)", rotas: ROTAS_DA_DEMONSTRACAO, empresaId: 2 },
  { nome: "dev_super", rotulo: "super administrador", rotas: ["/painel/plataforma"], mais: true },
  { nome: "dev_sem_vinculo", rotulo: "sem vínculo", rotas: ["/painel/leads"] },
];

async function carregarPlaywright() {
  try {
    return await import("playwright");
  } catch {
    return createRequire(import.meta.url)("playwright");
  }
}

const base = (process.env.E2E_BASE_URL || "http://localhost:5173").replace(/\/+$/, "");
const pasta = path.join(path.dirname(fileURLToPath(import.meta.url)), "capturas");
const filtro = process.argv[2];

const slugDaRota = (rota) => rota.replace(/^\/+|\/+$/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "inicio";
const menor = (lista) => (lista.length ? Math.min(...lista.map((b) => b.altura)) : null);

/** Roda no navegador: rolagem horizontal da página e altura dos botões visíveis. */
function medir() {
  const raiz = document.documentElement;
  const visiveis = (seletor) =>
    [...document.querySelectorAll(seletor)]
      .map((el) => ({ el, caixa: el.getBoundingClientRect(), estilo: getComputedStyle(el) }))
      .filter(({ caixa, estilo }) => caixa.width > 0 && caixa.height > 0 && estilo.visibility !== "hidden" && estilo.display !== "none");
  const descricao = ({ el, caixa }) => ({
    texto: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 40),
    altura: Math.round(caixa.height * 10) / 10,
  });
  return {
    scrollWidth: raiz.scrollWidth,
    clientWidth: raiz.clientWidth,
    primarios: visiveis('.app-botao[data-variante="primario"]').map(descricao),
    botoes: visiveis(".app-botao").map(descricao),
    titulo: document.querySelector("h1")?.textContent?.trim() ?? "",
    manifesto: document.querySelector('link[rel="manifest"]')?.getAttribute("href") ?? null,
    corDoTema: document.querySelector('meta[name="theme-color"]')?.getAttribute("content") ?? null,
  };
}

async function registrar(pagina, perfil, rota, erros) {
  const medida = await pagina.evaluate(medir);
  const arquivo = path.join(pasta, `final-${perfil.nome}-${slugDaRota(rota)}-${LARGURA}.png`);
  await pagina.screenshot({ path: arquivo, fullPage: true });
  return {
    perfil: perfil.rotulo,
    usuario: perfil.nome,
    rota,
    caminhoFinal: new URL(pagina.url()).pathname,
    titulo: medida.titulo,
    semRolagem: medida.scrollWidth <= medida.clientWidth,
    scrollWidth: medida.scrollWidth,
    clientWidth: medida.clientWidth,
    primarios: medida.primarios.length,
    menorPrimario: menor(medida.primarios),
    menorBotao: menor(medida.botoes),
    botoesPequenos: medida.botoes.filter((b) => b.altura < MINIMO_DO_BOTAO),
    manifesto: medida.manifesto,
    corDoTema: medida.corDoTema,
    erros: [...erros],
    captura: arquivo,
  };
}

const playwright = await carregarPlaywright();
const { chromium } = playwright.chromium ? playwright : playwright.default;
const navegador = await chromium.launch();
const resultados = [];
await mkdir(pasta, { recursive: true });

try {
  for (const perfil of PERFIS) {
    if (filtro && filtro !== perfil.nome) continue;
    const contexto = await navegador.newContext({ viewport: { width: LARGURA, height: ALTURA }, deviceScaleFactor: 2 });
    const pagina = await contexto.newPage();
    const erros = [];
    pagina.on("pageerror", (erro) => erros.push(`pageerror: ${erro.message}`));
    pagina.on("response", (res) => {
      if (res.status() >= 500) erros.push(`${res.status()} ${new URL(res.url()).pathname}`);
    });

    // A primeira visita entra como o perfil (login de desenvolvimento); a empresa ativa vem depois.
    await pagina.goto(`${base}/painel?usuario=${perfil.nome}`, { waitUntil: "networkidle" });
    if (perfil.empresaId) {
      await pagina.evaluate((id) => localStorage.setItem("pyx.empresaId", String(id)), perfil.empresaId);
    }

    for (const rota of perfil.rotas) {
      erros.length = 0;
      await pagina.goto(`${base}${rota}`, { waitUntil: "networkidle" });
      await pagina.waitForTimeout(500);
      resultados.push(await registrar(pagina, perfil, rota, erros));
    }

    // A folha "Mais" (barra inferior): troca de empresa, telas extras e sair.
    if (perfil.mais) {
      await pagina.goto(`${base}${perfil.rotas[1] ?? perfil.rotas[0]}`, { waitUntil: "networkidle" });
      const mais = pagina.getByRole("button", { name: "Mais", exact: true });
      if (await mais.count()) {
        await mais.first().click();
        await pagina.waitForTimeout(500);
        resultados.push(await registrar(pagina, perfil, "folha-mais", []));
      }
    }
    await contexto.close();
  }
} finally {
  await navegador.close();
}

await writeFile(path.join(pasta, "final-resultado.json"), JSON.stringify(resultados, null, 2));

console.log("| perfil | rota | vai para | rolagem ok | primários | menor primário (px) | menor botão (px) | manifesto | erros |");
console.log("|---|---|---|---|---|---|---|---|---|");
for (const r of resultados) {
  const rolagem = r.semRolagem ? "sim" : `NÃO (${r.scrollWidth}>${r.clientWidth})`;
  console.log(
    `| ${r.perfil} | ${r.rota} | ${r.caminhoFinal === r.rota ? "=" : r.caminhoFinal} | ${rolagem} | ${r.primarios} | ${r.menorPrimario ?? "—"} | ${r.menorBotao ?? "—"} | ${r.manifesto ?? "—"} | ${r.erros.length ? r.erros.join("; ") : "—"} |`,
  );
}

const reprovadas = resultados.filter((r) => !r.semRolagem || (r.menorPrimario !== null && r.menorPrimario < MINIMO_DO_BOTAO));
if (reprovadas.length > 0) {
  console.error(`\n${reprovadas.length} página(s) reprovada(s): rolagem horizontal ou botão principal abaixo de ${MINIMO_DO_BOTAO} px.`);
  process.exit(1);
}
console.log(`\n${resultados.length} páginas conferidas: nenhuma rola na horizontal e nenhum botão principal tem menos de ${MINIMO_DO_BOTAO} px.`);
