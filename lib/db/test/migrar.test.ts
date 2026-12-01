import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { aplicarMigracoes, marcarBase, migracoesAplicadas } from "../src/migrar";
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";

const bancos: BancoDeTeste[] = [];
const pastas: string[] = [];

async function banco(opcoes?: { ate?: string }) {
  const b = await criarBancoDeTeste(opcoes);
  bancos.push(b);
  return b;
}

async function pastaCom(arquivos: Record<string, string>) {
  const pasta = await mkdtemp(path.join(tmpdir(), "pyx-migracoes-"));
  pastas.push(pasta);
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    await writeFile(path.join(pasta, nome), conteudo);
  }
  return pasta;
}

afterEach(async () => {
  await Promise.all(bancos.splice(0).map((b) => b.destruir()));
  await Promise.all(pastas.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});

describe("aplicarMigracoes", () => {
  it("aplica a base em um banco vazio e registra a tag", async () => {
    const b = await banco({ ate: "0000_base" });
    const t = await b.sql.query("select tag from migracoes_aplicadas order by tag");
    expect(t.rows.map((r) => r.tag)).toEqual(["0000_base"]);
    const tabelas = await b.sql.query(
      "select table_name from information_schema.tables where table_schema='public' order by 1",
    );
    expect(tabelas.rows.map((r) => r.table_name)).toEqual(
      expect.arrayContaining([
        "activities", "campaigns", "contacts", "conversations", "follow_up_tasks",
        "lead_documents", "leads", "messages", "opt_outs",
      ]),
    );
  });

  it("não reaplica o que já foi aplicado", async () => {
    const b = await banco();
    expect(await aplicarMigracoes(b.url)).toEqual([]);
    expect(await migracoesAplicadas(b.url)).toContain("0000_base");
  });

  it("para na tag pedida em --ate", async () => {
    const pasta = await pastaCom({
      "0000_a.sql": "create table a (id int);",
      "0001_b.sql": "create table b (id int);--> statement-breakpoint\ncreate table b2 (id int);",
      "0002_c.sql": "create table c (id int);",
    });
    const b = await banco({ ate: "0000_base" });
    await b.sql.query("delete from migracoes_aplicadas");
    const aplicadas = await aplicarMigracoes(b.url, { pasta, ate: "0001_b" });
    expect(aplicadas).toEqual(["0000_a", "0001_b"]);
    const tabelas = await b.sql.query(
      "select table_name from information_schema.tables where table_schema='public' and table_name in ('a','b','b2','c')",
    );
    expect(tabelas.rows.map((r) => r.table_name).sort()).toEqual(["a", "b", "b2"]);
    expect(await aplicarMigracoes(b.url, { pasta })).toEqual(["0002_c"]);
  });

  it("aborta antes de aplicar qualquer arquivo quando leads pertence a outro papel", async () => {
    const b = await banco({ ate: "0000_base" });
    await b.sql.query("alter table leads owner to postgres");
    await expect(aplicarMigracoes(b.url)).rejects.toThrow(
      /leads pertence ao papel "postgres".*pyx_dono_teste/,
    );
    expect(await migracoesAplicadas(b.url)).toEqual(["0000_base"]);
    const empresas = await b.sql.query("select to_regclass('public.empresas') as t");
    expect(empresas.rows[0].t).toBeNull();
  });

  it("desfaz o arquivo inteiro quando uma instrução falha", async () => {
    const pasta = await pastaCom({
      "0000_ruim.sql": "create table boa (id int);--> statement-breakpoint\nselect 1/0;",
    });
    const b = await banco({ ate: "0000_base" });
    await expect(aplicarMigracoes(b.url, { pasta })).rejects.toThrow(/0000_ruim/);
    const t = await b.sql.query("select tag from migracoes_aplicadas where tag='0000_ruim'");
    expect(t.rows).toEqual([]);
    const boa = await b.sql.query("select to_regclass('public.boa') as t");
    expect(boa.rows[0].t).toBeNull();
  });
});

describe("marcarBase", () => {
  it("registra 0000_base sem executar quando leads já existe", async () => {
    const b = await banco({ ate: "0000_base" });
    await b.sql.query("drop table migracoes_aplicadas");
    await marcarBase(b.url);
    expect(await migracoesAplicadas(b.url)).toEqual(["0000_base"]);
  });

  it("recusa banco sem a tabela leads", async () => {
    const b = await banco({ ate: "0000_base" });
    await b.sql.query("drop table migracoes_aplicadas");
    await b.sql.query("drop table leads cascade");
    await expect(marcarBase(b.url)).rejects.toThrow(/leads/);
    expect(await migracoesAplicadas(b.url)).toEqual([]);
  });

  it("recusa banco que já tem migrações registradas", async () => {
    const b = await banco({ ate: "0000_base" });
    await expect(marcarBase(b.url)).rejects.toThrow(/registradas/);
  });
});
