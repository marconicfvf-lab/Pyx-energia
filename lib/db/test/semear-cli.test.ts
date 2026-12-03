import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";

const PASTA_DO_PACOTE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsx = path.join(PASTA_DO_PACOTE, "node_modules/.bin/tsx");
const bancos: BancoDeTeste[] = [];

afterEach(async () => {
  await Promise.all(bancos.splice(0).map((b) => b.destruir()));
});

function semear(env: Record<string, string>) {
  return new Promise<{ codigo: number | null; tudo: string }>((resolve, reject) => {
    const filho = spawn(tsx, ["./scripts/semear.ts"], {
      cwd: PASTA_DO_PACOTE,
      env: { ...process.env, PERMITIR_DADOS_DE_EXEMPLO: "", ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let tudo = "";
    filho.stdout.on("data", (d) => (tudo += d));
    filho.stderr.on("data", (d) => (tudo += d));
    filho.on("error", reject);
    filho.on("close", (codigo) => resolve({ codigo, tudo }));
  });
}

// O fluxo "Banco" do GitHub roda este comando e o log é público.
describe("semear (linha de comando)", () => {
  it("recusa sem PERMITIR_DADOS_DE_EXEMPLO=1 com a mensagem de sempre", async () => {
    const b = await criarBancoDeTeste();
    bancos.push(b);
    const r = await semear({ DATABASE_URL: b.url });
    expect(r.codigo).toBe(1);
    expect(r.tudo).toMatch(/PERMITIR_DADOS_DE_EXEMPLO=1/);
  });

  it("uma conexão que falha não imprime usuário, senha nem endereço", async () => {
    const r = await semear({
      DATABASE_URL: "postgres://usuario_secreto:senha_secreta@127.0.0.1:1/banco_secreto",
      PERMITIR_DADOS_DE_EXEMPLO: "1",
    });
    expect(r.codigo).toBe(1);
    for (const segredo of ["usuario_secreto", "senha_secreta", "banco_secreto", "127.0.0.1"]) {
      expect(r.tudo).not.toContain(segredo);
    }
  });

  it("sem DATABASE_URL diz o que falta", async () => {
    const r = await semear({ DATABASE_URL: "" });
    expect(r.codigo).toBe(1);
    expect(r.tudo).toMatch(/DATABASE_URL/);
  });
});
