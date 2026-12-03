// Conferência final das telas do app em largura de celular (Tarefa 10 da 1C).
// Uso (a partir de artifacts/pyx-energia, com a API e o front de desenvolvimento no ar):
//   node e2e/conferencia-final.mjs            # todos os perfis
//   node e2e/conferencia-final.mjs dev_admin  # só um perfil
// Para cada rota de cada perfil: abre a tela, confere que a página não tem rolagem horizontal
// (scrollWidth <= clientWidth), mede a altura de todo botão principal visível (mínimo 44 px) e grava
// a captura da página inteira em e2e/capturas/final-<perfil>-<rota>-390.png. No fim imprime a tabela
// e grava e2e/capturas/final-resultado.json. Sai com código 1 se: alguma página rolar na horizontal ou
// tiver botão principal abaixo de 44 px; o caminho final não for o esperado (por exemplo, caiu na tela
// de entrar); a tela não terminar de carregar (sem título); uma página que deve ter botão principal
// vier sem nenhum; houver erro de página ou resposta 5xx; ou nenhuma página for conferida (perfil
// desconhecido no filtro, por exemplo).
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

// Para onde cada rota leva quando não é ela mesma.
const DESTINO = { "/painel": "/painel/leads" };

// Rotas em que tem de haver pelo menos um botão principal (formulários, ficha, empresa, avisos…).
const PERFIS = [
  {
    nome: "dev_admin",
    rotulo: "administrador",
    rotas: ROTAS_DA_EMPRESA_PADRAO,
    mais: true,
    comPrimario: ["/painel/leads/novo", "/painel/leads/1", "/painel/leads/3", "/painel/conversas/1", "/painel/empresa", "/painel/avisos"],
  },
  {
    nome: "dev_vendedor1",
    rotulo: "vendedor",
    rotas: ROTAS_DA_EMPRESA_PADRAO,
    mais: true,
    comPrimario: ["/painel/leads/novo", "/painel/leads/1"],
  },
  {
    nome: "dev_duas_empresas",
    rotulo: "administrador (Demonstração)",
    rotas: ROTAS_DA_DEMONSTRACAO,
    empresaId: 2,
    comPrimario: ["/painel/leads/novo", "/painel/empresa"],
  },
  { nome: "dev_super", rotulo: "super administrador", rotas: ["/painel/plataforma"], mais: true, comPrimario: ["/painel/plataforma"] },
  { nome: "dev_sem_vinculo", rotulo: "sem vínculo", rotas: ["/painel/leads"], comPrimario: ["/painel/leads"] },
];

/** Espera a tela terminar: sem indicador de carregamento e com um título (h1) na página. */
async function esperarATela(pagina, erros) {
  try {
    await pagina.waitForFunction(
      () => !document.querySelector(".app-carregando") && Boolean(document.querySelector("h1")?.textContent?.trim()),
      undefined,
      { timeout: 15_000 },
    );
  } catch {
    erros.push("a tela não terminou de carregar (sem h1 depois de 15 s)");
  }
}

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

async function registrar(pagina, perfil, rota, erros, esperado) {
  const medida = await pagina.evaluate(medir);
  const arquivo = path.join(pasta, `final-${perfil.nome}-${slugDaRota(rota)}-${LARGURA}.png`);
  await pagina.screenshot({ path: arquivo, fullPage: true });
  return {
    perfil: perfil.rotulo,
    usuario: perfil.nome,
    rota,
    caminhoFinal: new URL(pagina.url()).pathname,
    caminhoEsperado: esperado.caminho,
    deveTerPrimario: esperado.primario,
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
      await esperarATela(pagina, erros);
      const esperado = { caminho: DESTINO[rota] ?? rota, primario: (perfil.comPrimario ?? []).includes(rota) };
      resultados.push(await registrar(pagina, perfil, rota, erros, esperado));
    }

    // A folha "Mais" (barra inferior): troca de empresa, telas extras e sair.
    if (perfil.mais) {
      // Erro de página e resposta 5xx (coletados por `erros`) enquanto a tela carrega e a folha
      // abre contam para a linha "folha-mais", como nas demais páginas.
      erros.length = 0;
      await pagina.goto(`${base}${perfil.rotas[1] ?? perfil.rotas[0]}`, { waitUntil: "networkidle" });
      const rotaDaFolha = perfil.rotas[1] ?? perfil.rotas[0];
      const errosDaFolha = erros;
      const mais = pagina.getByRole("button", { name: "Mais", exact: true });
      if (await mais.count()) {
        await mais.first().click();
        await pagina.locator(".app-folha").waitFor({ state: "visible", timeout: 10_000 }).catch(() => {
          errosDaFolha.push("a folha Mais não abriu");
        });
        // A folha termina de subir (animação) antes da captura.
        await pagina.waitForFunction(() => document.querySelector(".app-folha")?.getAnimations().length === 0).catch(() => {});
      } else {
        errosDaFolha.push("sem o botão Mais na barra");
      }
      const esperado = { caminho: DESTINO[rotaDaFolha] ?? rotaDaFolha, primario: false };
      resultados.push(await registrar(pagina, perfil, "folha-mais", errosDaFolha, esperado));
    }
    await contexto.close();
  }
} finally {
  await navegador.close();
}

await writeFile(path.join(pasta, "final-resultado.json"), JSON.stringify(resultados, null, 2));

/** O que reprova a página (vazio = aprovada). */
function motivos(r) {
  const lista = [];
  if (!r.semRolagem) lista.push("rolagem horizontal");
  if (r.menorPrimario !== null && r.menorPrimario < MINIMO_DO_BOTAO) lista.push(`botão principal abaixo de ${MINIMO_DO_BOTAO} px`);
  if (r.caminhoFinal !== r.caminhoEsperado) lista.push(`foi para ${r.caminhoFinal}, esperado ${r.caminhoEsperado}`);
  if (r.deveTerPrimario && r.primarios === 0) lista.push("sem botão principal");
  if (!r.titulo) lista.push("sem título (h1)");
  if (r.erros.length) lista.push(...r.erros);
  return lista;
}

console.log("| perfil | rota | vai para | rolagem ok | primários | menor primário (px) | menor botão (px) | manifesto | resultado |");
console.log("|---|---|---|---|---|---|---|---|---|");
for (const r of resultados) {
  const rolagem = r.semRolagem ? "sim" : `NÃO (${r.scrollWidth}>${r.clientWidth})`;
  console.log(
    `| ${r.perfil} | ${r.rota} | ${r.caminhoFinal === r.rota ? "=" : r.caminhoFinal} | ${rolagem} | ${r.primarios} | ${r.menorPrimario ?? "—"} | ${r.menorBotao ?? "—"} | ${r.manifesto ?? "—"} | ${motivos(r).length ? `REPROVADA: ${motivos(r).join("; ")}` : "ok"} |`,
  );
}

if (resultados.length === 0) {
  console.error(`\nNenhuma página conferida${filtro ? ` (perfil "${filtro}" desconhecido?)` : ""}: a conferência não passa no vazio.`);
  process.exit(1);
}
const reprovadas = resultados.filter((r) => motivos(r).length > 0);
if (reprovadas.length > 0) {
  console.error(`\n${reprovadas.length} página(s) reprovada(s) (veja a última coluna).`);
  process.exit(1);
}
console.log(
  `\n${resultados.length} páginas conferidas: todas no caminho esperado, com título, sem erro de página nem 5xx, sem rolagem horizontal, com botão principal onde deve haver e nenhum abaixo de ${MINIMO_DO_BOTAO} px.`,
);
