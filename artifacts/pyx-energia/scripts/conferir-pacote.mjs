// Guarda do pacote do site público: o arquivo principal e os pré-carregados que
// dist/public/index.html baixa não podem conter rotas do cliente gerado usadas
// só pelo app de gestão, e o arquivo principal não pode passar do limite. E nenhum
// arquivo JS do build de produção (de nenhuma página, nem do app) pode trazer a
// entrada de desenvolvimento (login falso de src/app/autenticacao/desenvolvimento.tsx).
// Uso: pnpm --filter @workspace/pyx-energia run conferir-pacote (depois do build).
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const publico = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "public");

// Medida de partida do plano (496.064 B) + 5.000 B de folga.
const LIMITE_PRINCIPAL = 501_064;
const ROTAS_SO_DO_APP = [
  "leads/resumo",
  "/converter",
  "/responsavel",
  "/auditoria",
  "/plataforma/",
  "/geradores",
  "/membros",
];
// Marcas da entrada de desenvolvimento: a chave do usuário guardado, o prefixo do token falso
// ("dev:<usuario>"), a classe da tela e um usuário da lista. Nenhuma pode ir para produção.
const MARCAS_DE_DESENVOLVIMENTO = ["pyx.devUsuario", "dev:", "app-dev-entrada", "dev_duas_empresas"];
// Rota do formulário público: prova de que o arquivo certo foi lido.
const ROTA_PUBLICA = "/api/leads";

const indice = join(publico, "index.html");
if (!existsSync(indice)) {
  console.error("Falta dist/public/index.html: rode o build antes de conferir o pacote.");
  process.exit(1);
}
const html = readFileSync(indice, "utf8");

// Só <script src> e <link rel="modulepreload">; ignora fontes, ícones e CSS.
const caminhos = [];
for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/g)) {
  const ehScript = tag.startsWith("<script");
  const ehPreload = /rel=["']modulepreload["']/.test(tag);
  const alvo = tag.match(/\b(?:src|href)=["']([^"']+)["']/)?.[1];
  if (!alvo || !(ehScript || ehPreload) || /^https?:/.test(alvo)) continue;
  caminhos.push({ alvo, principal: ehScript });
}
if (!caminhos.some((c) => c.principal)) {
  console.error("dist/public/index.html não carrega nenhum script: o build está incompleto.");
  process.exit(1);
}

let falhou = false;
let soma = 0;
for (const { alvo, principal } of caminhos) {
  const buf = readFileSync(join(publico, alvo.replace(/^\/+/, "")));
  const texto = buf.toString("utf8");
  soma += buf.length;
  console.log(`${principal ? "principal   " : "pré-carregado"} ${alvo}  ${buf.length} B`);
  for (const rota of ROTAS_SO_DO_APP) {
    if (texto.includes(rota)) {
      console.error(`  FALHA: ${alvo} contém "${rota}", rota só do app de gestão.`);
      falhou = true;
    }
  }
  if (principal) {
    if (!texto.includes(ROTA_PUBLICA)) {
      console.error(`  FALHA: o arquivo principal não contém "${ROTA_PUBLICA}" (formulário público).`);
      falhou = true;
    }
    if (buf.length > LIMITE_PRINCIPAL) {
      console.error(`  FALHA: o arquivo principal tem ${buf.length} B, acima do limite de ${LIMITE_PRINCIPAL} B.`);
      falhou = true;
    }
  }
}
console.log(`Soma dos scripts da página inicial: ${soma} B (limite do principal: ${LIMITE_PRINCIPAL} B)`);

// Todos os .js do build (página inicial, app de gestão, Clerk e o que mais houver).
function arquivosJs(pasta) {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) return arquivosJs(caminho);
    return item.name.endsWith(".js") || item.name.endsWith(".mjs") ? [caminho] : [];
  });
}
const todos = arquivosJs(publico);
for (const arquivo of todos) {
  const texto = readFileSync(arquivo, "utf8");
  for (const marca of MARCAS_DE_DESENVOLVIMENTO) {
    if (texto.includes(marca)) {
      console.error(`  FALHA: ${arquivo.slice(publico.length)} contém "${marca}", da entrada de desenvolvimento.`);
      falhou = true;
    }
  }
}
console.log(`Entrada de desenvolvimento procurada em ${todos.length} arquivo(s) JS do build.`);
if (falhou) {
  console.error("Pacote do site reprovado: ganchos do app vazaram para a página inicial ou a entrada de desenvolvimento entrou no build.");
  process.exit(1);
}
console.log("Pacote do site aprovado.");
