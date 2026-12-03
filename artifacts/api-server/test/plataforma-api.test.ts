import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONFIGURACOES_PADRAO, marcaPadrao } from "@workspace/db";
import { clerkFalso, criarEmpresa, iniciarApp, vincularUsuario, type AppDeTeste } from "./apoio";
import { gerarCpf } from "./documentos-de-teste";

type Linha = Record<string, any>;

let app: AppDeTeste;
let empresaA: number;
let empresaB: number;
let planoInterno: number;
let convitesAoClerk: Array<{ email: string; empresaGravada: boolean; conviteGravado: boolean }>;
let clerkQuebrado = false;
let superAgente: ReturnType<typeof request.agent>;
let usuarioSuper: number;

async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await app.banco.sql.query(sql, valores)).rows;
}

beforeAll(async () => {
  app = await iniciarApp({ variaveis: { SUPER_ADMIN_EMAILS: "superteste@exemplo.test", EMPRESA_PADRAO_SLUG: "pyx" } });
  empresaA = await criarEmpresa(app.banco, "empresa-a");
  empresaB = await criarEmpresa(app.banco, "empresa-b");
  await vincularUsuario(app.banco, "admin_a", empresaA, "administrador");
  await vincularUsuario(app.banco, "vendedor_a", empresaA, "vendedor");
  await vincularUsuario(app.banco, "admin_b", empresaB, "administrador");
  [{ id: planoInterno }] = await consultar("select id from planos where nome = 'Interno'");

  convitesAoClerk = [];
  const { criarApp } = await import("../src/app");
  const clerk = clerkFalso();
  superAgente = request.agent(
    criarApp({
      autenticar: () => "superteste",
      clerk: {
        buscarUsuario: clerk.buscarUsuario,
        async convidar(email) {
          const [empresa] = await consultar("select 1 from empresas where slug like 'spy-%'");
          const [convite] = await consultar("select 1 from convites where email = $1", [email]);
          convitesAoClerk.push({ email, empresaGravada: Boolean(empresa), conviteGravado: Boolean(convite) });
          if (clerkQuebrado) throw new Error("Clerk fora do ar");
          return { url: "https://exemplo.test/convite" };
        },
      },
    }),
  );
  const primeira = await superAgente.get("/api/plataforma/planos");
  expect(primeira.status).toBe(200);
  [{ id: usuarioSuper }] = await consultar("select id from usuarios where clerk_user_id = 'superteste'");
});

afterAll(async () => {
  await app.encerrar();
});

const ROTAS: Array<["get" | "post" | "patch" | "delete", string]> = [
  ["get", "/api/plataforma/empresas"],
  ["post", "/api/plataforma/empresas"],
  ["patch", "/api/plataforma/empresas/1"],
  ["get", "/api/plataforma/planos"],
  ["post", "/api/plataforma/planos"],
  ["patch", "/api/plataforma/planos/1"],
  ["post", "/api/plataforma/distribuidoras"],
  ["patch", "/api/plataforma/distribuidoras/1"],
];

describe("acesso às rotas de plataforma", () => {
  it("quem não é super administrador recebe 403 em todas as rotas de plataforma", async () => {
    const quem = ["admin_a", "vendedor_a", "sem_vinculo", "admin_b"];
    for (const [metodo, rota] of ROTAS) {
      const anonimo = await app.anonimo[metodo](rota).send({});
      expect({ rota, status: anonimo.status }).toEqual({ rota, status: 401 });
      for (const clerkUserId of quem) {
        for (const cabecalho of [undefined, String(empresaA)]) {
          const pedido = app.comoUsuario(clerkUserId)[metodo](rota);
          if (cabecalho) pedido.set("X-Empresa-Id", cabecalho);
          const res = await pedido.send({});
          expect({ rota, clerkUserId, status: res.status, erro: res.body.erro }).toEqual({
            rota,
            clerkUserId,
            status: 403,
            erro: "sem_acesso",
          });
        }
      }
    }
    expect(await consultar("select 1 from empresas where slug like 'spy-%' or nome = 'Intrusa'")).toHaveLength(0);
  });

  it("super administrador não lê /api/leads de empresa da qual não é membro", async () => {
    await consultar("insert into leads (empresa_id, name, phone) values ($1, 'Lead Sigiloso', '5581999990001')", [empresaA]);

    const semCabecalho = await superAgente.get("/api/leads");
    const comCabecalho = await superAgente.get("/api/leads").set("X-Empresa-Id", String(empresaA));
    const membros = await superAgente.get("/api/membros").set("X-Empresa-Id", String(empresaA));

    expect(semCabecalho.status).toBe(200);
    expect(JSON.stringify(semCabecalho.body)).not.toContain("Sigiloso");
    for (const res of [comCabecalho, membros]) {
      expect(res.status).toBe(403);
      expect(res.body.erro).toBe("sem_acesso");
      expect(JSON.stringify(res.body)).not.toContain("Sigiloso");
    }
  });

  it("rota de plataforma inexistente (como apagar plano) responde 404 sem cair em outra porta", async () => {
    const apagar = await superAgente.delete("/api/plataforma/planos/1");
    const outra = await superAgente.get("/api/plataforma/usuarios");
    const anonimo = await app.anonimo.delete("/api/plataforma/planos/1");

    expect(apagar.status).toBe(404);
    expect(outra.status).toBe(404);
    expect(anonimo.status).toBe(401);
    expect(await consultar("select 1 from planos where id = $1", [planoInterno])).toHaveLength(1);
  });
});

describe("empresas da plataforma", () => {
  const nova = (sobrescrever: Record<string, unknown> = {}) => ({
    nome: "Nova Energia",
    slug: "spy-nova-energia",
    planoId: planoInterno,
    administradorEmail: "dono@exemplo.test",
    ...sobrescrever,
  });

  it("super administrador cria empresa e o administrador convidado entra nela", async () => {
    const res = await superAgente.post("/api/plataforma/empresas").send(nova());

    expect(res.status).toBe(201);
    expect(res.body.empresa).toMatchObject({
      nome: "Nova Energia",
      slug: "spy-nova-energia",
      situacao: "ativa",
      plano: { id: planoInterno, nome: "Interno" },
      assinaturaVenceEm: null,
      uso: { usuarios: 0, leads: 0, clientes: 0 },
    });
    expect(res.body.convite).toMatchObject({ link: "https://exemplo.test/convite" });
    expect(JSON.stringify(res.body)).not.toMatch(/token/i);
    const [empresa] = await consultar("select * from empresas where id = $1", [res.body.empresa.id]);
    expect(empresa.configuracoes).toEqual(CONFIGURACOES_PADRAO);
    expect(empresa.marca).toEqual(marcaPadrao("Nova Energia"));
    const [convite] = await consultar("select * from convites where empresa_id = $1", [res.body.empresa.id]);
    expect(convite).toMatchObject({ email: "dono@exemplo.test", perfil: "administrador", criado_por_membro_id: null, aceito_em: null, revogado_em: null });
    const dias = (new Date(convite.expira_em).getTime() - Date.now()) / 86_400_000;
    expect(dias).toBeGreaterThan(6.9);
    expect(dias).toBeLessThanOrEqual(7);

    expect(convitesAoClerk.at(-1)).toEqual({ email: "dono@exemplo.test", empresaGravada: true, conviteGravado: true });

    const dono = await app.comoUsuario("dono").get("/api/eu");
    expect(dono.body.empresaAtiva).toMatchObject({ id: res.body.empresa.id, nome: "Nova Energia", perfil: "administrador" });
    const lista = await superAgente.get("/api/plataforma/empresas");
    expect((lista.body as Linha[]).find((e) => e.id === res.body.empresa.id)?.uso.usuarios).toBe(1);
  });

  it("a criação deixa auditoria do super administrador, sem e-mail nem nome", async () => {
    const [{ id }] = await consultar("select id from empresas where slug = 'spy-nova-energia'");

    const registros = await consultar(
      "select acao, entidade, entidade_id, perfil, usuario_id, membro_id, empresa_id, depois from auditoria where empresa_id = $1 and acao in ('empresa.criada', 'convite.criado') order by id",
      [id],
    );

    expect(registros.map((r) => r.acao)).toEqual(["empresa.criada", "convite.criado"]);
    for (const registro of registros) {
      expect(registro).toMatchObject({ perfil: "super_admin", usuario_id: usuarioSuper, membro_id: null, empresa_id: id });
    }
    expect(registros[0].entidade_id).toBe(String(id));
    expect(JSON.stringify(registros)).not.toContain("dono@exemplo.test");
    expect(JSON.stringify(registros)).not.toContain("Nova Energia");
  });

  it("Clerk fora do ar não desfaz a empresa nem o convite: link null", async () => {
    clerkQuebrado = true;
    try {
      const res = await superAgente.post("/api/plataforma/empresas").send(nova({ slug: "spy-clerk-fora", administradorEmail: "semclerk@exemplo.test" }));

      expect(res.status).toBe(201);
      expect(res.body.convite.link).toBeNull();
      expect(await consultar("select 1 from empresas where slug = 'spy-clerk-fora'")).toHaveLength(1);
      expect(await consultar("select 1 from convites where email = 'semclerk@exemplo.test' and revogado_em is null")).toHaveLength(1);
    } finally {
      clerkQuebrado = false;
    }
  });

  it("slug repetido: 409", async () => {
    const [{ n: empresasAntes }] = await consultar("select count(*)::int as n from empresas");
    const [{ n: convitesAntes }] = await consultar("select count(*)::int as n from convites");

    const repetido = await superAgente.post("/api/plataforma/empresas").send(nova({ slug: "empresa-a", administradorEmail: "repetido@exemplo.test" }));

    expect(repetido.status).toBe(409);
    expect(repetido.body.erro).toBe("slug_em_uso");
    const [{ n: empresasDepois }] = await consultar("select count(*)::int as n from empresas");
    const [{ n: convitesDepois }] = await consultar("select count(*)::int as n from convites");
    expect([empresasDepois, convitesDepois]).toEqual([empresasAntes, convitesAntes]);
  });

  it("criação recusa slug fora do formato, e-mail ruim, plano inexistente e campos extras", async () => {
    const maus = [
      nova({ slug: "Nova Energia" }),
      nova({ slug: "NOVA" }),
      nova({ slug: "-nova" }),
      nova({ slug: "nova-" }),
      nova({ slug: "no--va" }),
      nova({ slug: "nova_energia" }),
      nova({ slug: "" }),
      nova({ administradorEmail: "sem-arroba" }),
      nova({ planoId: 999999 }),
      nova({ planoId: 0 }),
      nova({ nome: " " }),
      nova({ nome: "A" }),
      nova({ situacao: "suspensa" }),
      nova({ configuracoes: CONFIGURACOES_PADRAO }),
      {},
    ];
    for (const corpo of maus) {
      const res = await superAgente.post("/api/plataforma/empresas").send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({ corpo, status: 400, erro: "corpo_invalido" });
    }
    expect(await consultar("select 1 from empresas where slug in ('nova-energia', 'nova', 'nova_energia') or nome = 'A'")).toHaveLength(0);
  });

  it("suspender a empresa bloqueia os membros dela e não afeta as outras", async () => {
    const suspensivel = await criarEmpresa(app.banco, "empresa-suspensivel");
    await vincularUsuario(app.banco, "admin_susp", suspensivel, "administrador");
    await vincularUsuario(app.banco, "vend_susp", suspensivel, "vendedor");

    const suspender = await superAgente.patch(`/api/plataforma/empresas/${suspensivel}`).send({ situacao: "suspensa" });

    expect(suspender.status).toBe(200);
    expect(suspender.body).toMatchObject({ id: suspensivel, situacao: "suspensa" });
    const bloqueado = await app.comoUsuario("admin_susp").get("/api/leads");
    const bloqueadoEquipe = await app.comoUsuario("admin_susp").get("/api/membros");
    const outras = await app.comoUsuario("admin_a").get("/api/leads");
    expect(bloqueado.status).toBe(403);
    expect(bloqueado.body.erro).toBe("empresa_suspensa");
    expect(bloqueadoEquipe.body.erro).toBe("empresa_suspensa");
    expect(outras.status).toBe(200);
    const [outra] = await consultar("select situacao from empresas where id = $1", [empresaB]);
    expect(outra.situacao).toBe("ativa");

    const reativar = await superAgente.patch(`/api/plataforma/empresas/${suspensivel}`).send({ situacao: "ativa" });
    expect(reativar.status).toBe(200);
    expect((await app.comoUsuario("admin_susp").get("/api/leads")).status).toBe(200);

    const registros = await consultar(
      "select perfil, usuario_id, membro_id, antes, depois from auditoria where empresa_id = $1 and acao = 'empresa.alterada' order by id",
      [suspensivel],
    );
    expect(registros).toHaveLength(2);
    expect(registros[0]).toMatchObject({ perfil: "super_admin", usuario_id: usuarioSuper, membro_id: null, antes: { situacao: "ativa" }, depois: { situacao: "suspensa" } });
  });

  it("troca de plano e vencimento: vencida só lê, e null devolve a escrita", async () => {
    const [plano] = await consultar("insert into planos (nome, limite_usuarios) values ('Plano de troca', 9) returning id");
    const vencivel = await criarEmpresa(app.banco, "empresa-vencivel");
    await vincularUsuario(app.banco, "admin_venc", vencivel, "administrador");

    const trocar = await superAgente
      .patch(`/api/plataforma/empresas/${vencivel}`)
      .send({ planoId: plano.id, assinaturaVenceEm: "2020-01-01T00:00:00.000Z" });

    expect(trocar.status).toBe(200);
    expect(trocar.body.plano).toEqual({ id: plano.id, nome: "Plano de troca" });
    expect(trocar.body.assinaturaVenceEm).toBe("2020-01-01T00:00:00.000Z");
    const gravacao = await app.comoUsuario("admin_venc").post("/api/convites").send({ email: "v@exemplo.test", perfil: "vendedor" });
    expect(gravacao.body.erro).toBe("assinatura_vencida");
    const renovar = await superAgente.patch(`/api/plataforma/empresas/${vencivel}`).send({ assinaturaVenceEm: null });
    expect(renovar.body.assinaturaVenceEm).toBeNull();
    expect((await app.comoUsuario("admin_venc").post("/api/convites").send({ email: "v@exemplo.test", perfil: "vendedor" })).status).toBe(201);
  });

  it("alteração recusa situação, plano, data e campos inválidos, e empresa inexistente dá 404", async () => {
    const [antes] = await consultar("select nome, slug, situacao, plano_id, assinatura_vence_em, marca from empresas where id = $1", [empresaB]);
    const maus = [
      {},
      { situacao: "apagada" },
      { planoId: 999999 },
      { planoId: 0 },
      { planoId: "1" },
      { assinaturaVenceEm: "ontem" },
      { assinaturaVenceEm: 5 },
      { nome: "Renomeada" },
      { slug: "outro" },
      { marca: {} },
      { situacao: "ativa", configuracoes: {} },
    ];
    for (const corpo of maus) {
      const res = await superAgente.patch(`/api/plataforma/empresas/${empresaB}`).send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({ corpo, status: 400, erro: "corpo_invalido" });
    }
    const [depois] = await consultar("select nome, slug, situacao, plano_id, assinatura_vence_em, marca from empresas where id = $1", [empresaB]);
    expect(depois).toEqual(antes);
    const inexistente = await superAgente.patch("/api/plataforma/empresas/999999").send({ situacao: "ativa" });
    const lixo = await superAgente.patch("/api/plataforma/empresas/abc").send({ situacao: "ativa" });
    expect(inexistente.status).toBe(404);
    expect(inexistente.body.erro).toBe("nao_encontrado");
    expect(lixo.status).toBe(404);
  });

  it("a lista de empresas traz contagens e nenhum dado de lead", async () => {
    const [lead] = await consultar(
      "select id from leads where empresa_id = $1 and name = 'Lead Sigiloso'",
      [empresaA],
    );
    expect(lead).toBeDefined();
    await consultar("insert into leads (empresa_id, name, phone, city) values ($1, 'Outro Sigiloso', '5581999990002', 'Cidade Secreta')", [empresaA]);

    const res = await superAgente.get("/api/plataforma/empresas");

    expect(res.status).toBe(200);
    const daA = (res.body as Linha[]).find((e) => e.id === empresaA);
    expect(daA).toEqual({
      id: empresaA,
      nome: "Empresa empresa-a",
      slug: "empresa-a",
      situacao: "ativa",
      plano: { id: planoInterno, nome: "Interno" },
      assinaturaVenceEm: null,
      uso: { usuarios: 2, leads: 2, clientes: 0 },
    });
    for (const empresa of res.body as Linha[]) {
      expect(Object.keys(empresa).sort()).toEqual(["assinaturaVenceEm", "id", "nome", "plano", "situacao", "slug", "uso"]);
    }
    const texto = JSON.stringify(res.body);
    for (const proibido of ["Sigiloso", "5581999990001", "Cidade Secreta", "@", "marca", "configuracoes", "token"]) {
      expect(texto).not.toContain(proibido);
    }
  });
});

describe("planos da plataforma", () => {
  it("lista, cria, altera e audita planos", async () => {
    const criado = await superAgente.post("/api/plataforma/planos").send({ nome: "Básico", limiteUsuarios: 5, limiteClientes: null });

    expect(criado.status).toBe(201);
    expect(criado.body).toMatchObject({ nome: "Básico", limiteUsuarios: 5, limiteClientes: null, limiteMensagensMes: null });
    const alterado = await superAgente.patch(`/api/plataforma/planos/${criado.body.id}`).send({ limiteUsuarios: null, limiteMensagensMes: 0, nome: "Básico Plus" });
    expect(alterado.status).toBe(200);
    expect(alterado.body).toMatchObject({ nome: "Básico Plus", limiteUsuarios: null, limiteMensagensMes: 0 });
    const lista = await superAgente.get("/api/plataforma/planos");
    expect((lista.body as Linha[]).map((p) => p.nome)).toEqual(expect.arrayContaining(["Interno", "Básico Plus"]));

    const registros = await consultar(
      "select acao, entidade, entidade_id, empresa_id, perfil, usuario_id, membro_id from auditoria where entidade = 'plano' and entidade_id = $1 order by id",
      [String(criado.body.id)],
    );
    expect(registros).toEqual([
      { acao: "plano.criado", entidade: "plano", entidade_id: String(criado.body.id), empresa_id: null, perfil: "super_admin", usuario_id: usuarioSuper, membro_id: null },
      { acao: "plano.alterado", entidade: "plano", entidade_id: String(criado.body.id), empresa_id: null, perfil: "super_admin", usuario_id: usuarioSuper, membro_id: null },
    ]);
  });

  it("nome repetido: 409 nome_em_uso; limites negativos, fracionários ou campos extras: 400", async () => {
    const repetido = await superAgente.post("/api/plataforma/planos").send({ nome: "Interno" });
    const [plano] = await consultar("select id from planos where nome = 'Básico Plus'");
    const renomear = await superAgente.patch(`/api/plataforma/planos/${plano.id}`).send({ nome: "Interno" });
    const maus = [{}, { nome: "A" }, { nome: "Ok", limiteUsuarios: -1 }, { nome: "Ok", limiteClientes: 1.5 }, { nome: "Ok", limiteMensagensMes: "10" }, { nome: "Ok", id: 7 }, { nome: "Ok", limiteUsuarios: 3_000_000_000 }];
    for (const corpo of maus) {
      const res = await superAgente.post("/api/plataforma/planos").send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({ corpo, status: 400, erro: "corpo_invalido" });
    }
    for (const corpo of [{}, { limiteUsuarios: -5 }, { limiteClientes: 0.5 }, { criadoEm: "2020-01-01T00:00:00Z" }]) {
      const res = await superAgente.patch(`/api/plataforma/planos/${plano.id}`).send(corpo);
      expect({ corpo, status: res.status }).toEqual({ corpo, status: 400 });
    }
    const inexistente = await superAgente.patch("/api/plataforma/planos/999999").send({ nome: "Qualquer" });

    expect(repetido.status).toBe(409);
    expect(repetido.body.erro).toBe("nome_em_uso");
    expect(renomear.status).toBe(409);
    expect(renomear.body.erro).toBe("nome_em_uso");
    expect(inexistente.status).toBe(404);
    expect(await consultar("select 1 from planos where nome in ('A', 'Ok')")).toHaveLength(0);
  });
});

describe("clientes no uso da empresa", () => {
  it("GET /plataforma/empresas conta os clientes que não estão inativos, sem expor nenhum dado deles", async () => {
    const [entidade] = await consultar("insert into entidades_faturadoras (empresa_id, nome, tipo) values ($1, 'Entidade Sigilosa', 'propria') returning id", [empresaA]);
    const situacoes = ["ativo", "em_adesao", "inativo"];
    for (const [i, situacao] of situacoes.entries()) {
      await consultar(
        "insert into clientes (empresa_id, tipo_pessoa, nome, cpf_cnpj, entidade_faturadora_id, situacao) values ($1, 'fisica', $2, $3, $4, $5)",
        [empresaA, `Cliente Sigiloso ${i}`, gerarCpf([2, 3, 4, 5, 6, 7, 8, 9, i]), entidade.id, situacao],
      );
    }

    const res = await superAgente.get("/api/plataforma/empresas");

    expect(res.status).toBe(200);
    expect((res.body as Linha[]).find((e) => e.id === empresaA)?.uso).toEqual({ usuarios: 2, leads: 2, clientes: 2 });
    expect((res.body as Linha[]).find((e) => e.id === empresaB)?.uso.clientes).toBe(0);
    expect(JSON.stringify(res.body)).not.toContain("Sigiloso");
  });
});

describe("entidade faturadora própria da empresa criada pela plataforma", () => {
  it("GET /entidades-faturadoras da empresa recém-criada traz a própria, com o nome da empresa", async () => {
    const criada = await superAgente
      .post("/api/plataforma/empresas")
      .send({ nome: "Energia Das Entidades", slug: "spy-entidades", planoId: planoInterno, administradorEmail: "donoentidades@exemplo.test" });
    expect(criada.status).toBe(201);
    expect(await app.comoUsuario("dono_entidades").get("/api/eu").then((r) => r.status)).toBe(200);

    const res = await app.comoUsuario("dono_entidades").get("/api/entidades-faturadoras");

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ nome: "Energia Das Entidades", tipo: "propria", cnpj: null });
    const linhas = await consultar("select empresa_id, tipo from entidades_faturadoras where empresa_id = $1", [criada.body.empresa.id]);
    expect(linhas).toEqual([{ empresa_id: criada.body.empresa.id, tipo: "propria" }]);
  });
});

describe("catálogo de distribuidoras da plataforma", () => {
  it("super administrador cria Cooperativa Exemplo/SC: 201, aparece para a empresa, e a auditoria é de super_admin", async () => {
    const res = await superAgente.post("/api/plataforma/distribuidoras").send({ nome: "Cooperativa Exemplo", uf: "SC" });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(Number), nome: "Cooperativa Exemplo", uf: "SC" });
    const lista = await app.comoUsuario("vendedor_a").get("/api/distribuidoras?uf=SC");
    expect((lista.body as Linha[]).map((d) => d.nome)).toContain("Cooperativa Exemplo");
    const registros = await consultar(
      "select perfil, usuario_id, membro_id, empresa_id, antes, depois from auditoria where acao = 'distribuidora.criar' and entidade_id = $1",
      [String(res.body.id)],
    );
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({ perfil: "super_admin", usuario_id: usuarioSuper, membro_id: null, empresa_id: null, antes: null });
    expect(registros[0].depois).toEqual({ id: res.body.id, nome: "informado", uf: "SC" });
    expect(JSON.stringify(registros)).not.toContain("Cooperativa Exemplo");
  });

  it("repetir o par nome e UF: 409 distribuidora_em_uso, na criação e na renomeação; o mesmo nome em outra UF é permitido", async () => {
    const repetida = await superAgente.post("/api/plataforma/distribuidoras").send({ nome: "Cooperativa Exemplo", uf: "SC" });
    const outraUf = await superAgente.post("/api/plataforma/distribuidoras").send({ nome: "Cooperativa Exemplo", uf: "PR" });
    const renomear = await superAgente.patch(`/api/plataforma/distribuidoras/${outraUf.body.id}`).send({ uf: "SC" });
    const existente = await superAgente.post("/api/plataforma/distribuidoras").send({ nome: "Celesc", uf: "SC" });

    expect(repetida.status).toBe(409);
    expect(repetida.body.erro).toBe("distribuidora_em_uso");
    expect(outraUf.status).toBe(201);
    expect(renomear.status).toBe(409);
    expect(renomear.body.erro).toBe("distribuidora_em_uso");
    expect(existente.status).toBe(409);
    const [{ n }] = await consultar("select count(*)::int as n from distribuidoras where nome = 'Cooperativa Exemplo'");
    expect(n).toBe(2);
    const [linha] = await consultar("select uf from distribuidoras where id = $1", [outraUf.body.id]);
    expect(linha.uf).toBe("PR");
  });

  it("renomear: 200 com a auditoria antes e depois; só o enviado muda; inexistente 404; corpo ruim 400", async () => {
    const [{ id }] = await consultar("select id from distribuidoras where nome = 'Cooperativa Exemplo' and uf = 'SC'");

    const renomeada = await superAgente.patch(`/api/plataforma/distribuidoras/${id}`).send({ nome: "Cooperativa Exemplo Renomeada" });
    const inexistente = await superAgente.patch("/api/plataforma/distribuidoras/2147483647").send({ nome: "Qualquer Nome" });
    const maus = [{}, { nome: "A" }, { uf: "XX" }, { nome: "Nome Ok", id: 3 }, { nome: 5 }];

    expect(renomeada.status).toBe(200);
    expect(renomeada.body).toEqual({ id, nome: "Cooperativa Exemplo Renomeada", uf: "SC" });
    const [registro] = await consultar("select perfil, antes, depois from auditoria where acao = 'distribuidora.alterar' and entidade_id = $1", [String(id)]);
    expect(registro).toMatchObject({ perfil: "super_admin", antes: { nome: "alterado" }, depois: { nome: "alterado" } });
    expect(inexistente.status).toBe(404);
    for (const corpo of maus) {
      const res = await superAgente.patch(`/api/plataforma/distribuidoras/${id}`).send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({ corpo, status: 400, erro: "corpo_invalido" });
    }
    for (const corpo of [{}, { nome: "A", uf: "SC" }, { nome: "Boa Distribuidora", uf: "XX" }, { nome: "Boa", uf: "SC", extra: 1 }]) {
      const res = await superAgente.post("/api/plataforma/distribuidoras").send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({ corpo, status: 400, erro: "corpo_invalido" });
    }
  });

  it("administrador comum e vendedor recebem 403 e nada muda no catálogo; não há exclusão", async () => {
    const [{ n: antes }] = await consultar("select count(*)::int as n from distribuidoras");

    const admin = await app.comoUsuario("admin_a").post("/api/plataforma/distribuidoras").send({ nome: "Intrusa", uf: "SC" });
    const vendedor = await app.comoUsuario("vendedor_a").patch("/api/plataforma/distribuidoras/1").send({ nome: "Invadida" });
    const apagar = await superAgente.delete("/api/plataforma/distribuidoras/1");

    for (const res of [admin, vendedor]) {
      expect(res.status).toBe(403);
      expect(res.body.erro).toBe("sem_acesso");
    }
    expect(apagar.status).toBe(404);
    const [{ n: depois }] = await consultar("select count(*)::int as n from distribuidoras");
    expect(depois).toBe(antes);
    expect(await consultar("select 1 from distribuidoras where nome in ('Intrusa', 'Invadida')")).toHaveLength(0);
  });
});
