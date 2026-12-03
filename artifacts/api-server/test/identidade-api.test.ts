import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarEmpresa, iniciarApp, vincularUsuario, type AppDeTeste } from "./apoio";

type Linha = Record<string, any>;

let app: AppDeTeste;
let empresaA: number;
let empresaB: number;
let membroAdminA: number;
let membroVendedorA: number;
let membroAdminB: number;
let usuarioAdminA: number;

const emailDe = (clerkUserId: string) => `${clerkUserId.toLowerCase().replace(/[^a-z0-9]/g, "")}@exemplo.test`;

async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await app.banco.sql.query(sql, valores)).rows;
}

async function empresaComPlano(slug: string, limiteUsuarios: number | null): Promise<number> {
  const empresa = await criarEmpresa(app.banco, slug);
  const [plano] = await consultar(
    "insert into planos (nome, limite_usuarios) values ($1, $2) returning id",
    [`Plano ${slug}`, limiteUsuarios],
  );
  await consultar("update empresas set plano_id = $1 where id = $2", [plano.id, empresa]);
  return empresa;
}

beforeAll(async () => {
  app = await iniciarApp();
  empresaA = await criarEmpresa(app.banco, "empresa-a");
  empresaB = await criarEmpresa(app.banco, "empresa-b");
  ({ usuarioId: usuarioAdminA, membroId: membroAdminA } = await vincularUsuario(app.banco, "admin_a", empresaA, "administrador"));
  ({ membroId: membroVendedorA } = await vincularUsuario(app.banco, "vendedor_a", empresaA, "vendedor"));
  ({ membroId: membroAdminB } = await vincularUsuario(app.banco, "admin_b", empresaB, "administrador"));
  await vincularUsuario(app.banco, "membro_ab", empresaA, "vendedor");
  await vincularUsuario(app.banco, "membro_ab", empresaB, "administrador");
});

afterAll(async () => {
  await app.encerrar();
});

describe("GET /eu", () => {
  it("GET /eu devolve vínculos e a empresa ativa com marca e configurações", async () => {
    const res = await app.comoUsuario("admin_a").get("/api/eu");

    expect(res.status).toBe(200);
    expect(res.body.usuario).toEqual({ id: usuarioAdminA, email: emailDe("admin_a"), nome: null, superAdmin: false });
    expect(res.body.vinculos).toEqual([
      { empresaId: empresaA, empresaNome: "Empresa empresa-a", perfil: "administrador", situacao: "ativa", assinaturaVencida: false },
    ]);
    expect(res.body.empresaAtiva).toEqual({
      id: empresaA,
      nome: "Empresa empresa-a",
      slug: "empresa-a",
      marca: { nomeExibicao: "Empresa de Teste", corPrimaria: "#111111", corFundo: "#FFFFFF", corDestaque: "#2563EB", feitoComPyx: true },
      configuracoes: { estadosAtendidos: [], diasLeadParado: 3, origensLead: ["site"], motivosPerda: ["Outro"], validadeConviteDias: 7 },
      perfil: "administrador",
      somenteLeitura: false,
    });
    expect(JSON.stringify(res.body)).not.toContain("empresa-b");
  });

  it("GET /eu de usuário sem vínculo devolve vinculos [] e empresaAtiva null, com 200", async () => {
    const res = await app.comoUsuario("sem_vinculo").get("/api/eu");

    expect(res.status).toBe(200);
    expect(res.body.vinculos).toEqual([]);
    expect(res.body.empresaAtiva).toBeNull();
    expect(res.body.usuario.email).toBe(emailDe("sem_vinculo"));
  });

  it("GET /eu exige login e só mostra configurações ao administrador", async () => {
    const anonimo = await app.anonimo.get("/api/eu");
    const vendedor = await app.comoUsuario("vendedor_a").get("/api/eu");

    expect(anonimo.status).toBe(401);
    expect(vendedor.status).toBe(200);
    expect(vendedor.body.empresaAtiva.perfil).toBe("vendedor");
    expect(vendedor.body.empresaAtiva.slug).toBe("empresa-a");
    expect(vendedor.body.empresaAtiva.marca.nomeExibicao).toBe("Empresa de Teste");
    expect(vendedor.body.empresaAtiva.configuracoes).toEqual({ origensLead: ["site"], diasLeadParado: 3 });
  });

  it("GET /eu com várias empresas: sem cabeçalho ou com cabeçalho ruim, empresaAtiva é null e os vínculos continuam", async () => {
    const membro = app.comoUsuario("membro_ab");

    const semCabecalho = await membro.get("/api/eu");
    const comB = await membro.get("/api/eu").set("X-Empresa-Id", String(empresaB));
    const alheia = await app.comoUsuario("admin_a").get("/api/eu").set("X-Empresa-Id", String(empresaB));
    const lixo = await membro.get("/api/eu").set("X-Empresa-Id", "abc");

    expect(semCabecalho.status).toBe(200);
    expect(semCabecalho.body.empresaAtiva).toBeNull();
    expect(semCabecalho.body.vinculos.map((v: Linha) => v.empresaId)).toEqual([empresaA, empresaB]);
    expect(comB.body.empresaAtiva.id).toBe(empresaB);
    expect(comB.body.empresaAtiva.slug).toBe("empresa-b");
    expect(comB.body.empresaAtiva.perfil).toBe("administrador");
    expect(alheia.status).toBe(200);
    expect(alheia.body.empresaAtiva).toBeNull();
    expect(alheia.body.vinculos).toHaveLength(1);
    expect(JSON.stringify(alheia.body)).not.toContain("empresa-b");
    expect(lixo.status).toBe(200);
    expect(lixo.body.empresaAtiva).toBeNull();
  });

  it("GET /eu de empresa suspensa devolve empresaAtiva null com o vínculo marcado como suspenso", async () => {
    const suspensa = await criarEmpresa(app.banco, "empresa-suspensa-eu", { situacao: "suspensa" });
    await vincularUsuario(app.banco, "admin_suspensa_eu", suspensa, "administrador");

    const res = await app.comoUsuario("admin_suspensa_eu").get("/api/eu");

    expect(res.status).toBe(200);
    expect(res.body.empresaAtiva).toBeNull();
    expect(res.body.vinculos[0]).toMatchObject({ empresaId: suspensa, situacao: "suspensa" });
  });
});

describe("convites e membros", () => {
  it("administrador convida, a pessoa entra e aparece em GET /membros", async () => {
    const admin = app.comoUsuario("admin_a");

    const criado = await admin.post("/api/convites").send({ email: "Novo@Exemplo.test", perfil: "vendedor" });

    expect(criado.status).toBe(201);
    expect(criado.body).toMatchObject({ email: "novo@exemplo.test", perfil: "vendedor", link: null });
    expect(Object.keys(criado.body).sort()).toEqual(["email", "expiraEm", "id", "link", "perfil"]);
    const lista = await admin.get("/api/convites");
    expect(lista.status).toBe(200);
    const convite = (lista.body as Linha[]).find((c) => c.id === criado.body.id);
    expect(Object.keys(convite!).sort()).toEqual(["criadoEm", "email", "expiraEm", "id", "perfil"]);
    expect(JSON.stringify(lista.body)).not.toMatch(/token/i);
    const [gravado] = await consultar("select token from convites where id = $1", [criado.body.id]);
    expect(JSON.stringify([criado.body, lista.body])).not.toContain(gravado.token);

    const entrada = await app.comoUsuario("novo").get("/api/eu");
    expect(entrada.body.empresaAtiva).toMatchObject({ id: empresaA, perfil: "vendedor" });

    const membros = await admin.get("/api/membros");
    expect(membros.status).toBe(200);
    const novo = (membros.body as Linha[]).find((m) => m.email === "novo@exemplo.test");
    expect(novo).toMatchObject({ perfil: "vendedor", ativo: true });
    expect(Object.keys(novo!).sort()).toEqual(["ativo", "criadoEm", "email", "id", "nome", "perfil", "usuarioId"]);
    expect((await admin.get("/api/convites")).body).toEqual([]);
    const [usuarioB] = await consultar("select id from usuarios where clerk_user_id = 'admin_b'");
    expect((membros.body as Linha[]).map((m) => m.usuarioId)).not.toContain(usuarioB.id);
  });

  it("convite recusa e-mail, perfil ou campos inválidos com 400 corpo_invalido", async () => {
    const admin = app.comoUsuario("admin_a");
    const maus = [
      {},
      { email: "sem-arroba", perfil: "vendedor" },
      { email: "a@exemplo.test", perfil: "dono" },
      { email: "a@exemplo.test", perfil: "vendedor", empresaId: empresaB },
      { email: 5, perfil: "vendedor" },
    ];
    for (const corpo of maus) {
      const res = await admin.post("/api/convites").send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({ corpo, status: 400, erro: "corpo_invalido" });
    }
    expect(await consultar("select 1 from convites where empresa_id = $1 and email = 'a@exemplo.test'", [empresaA])).toHaveLength(0);
  });

  it("convidar quem já é membro responde 409 ja_e_membro", async () => {
    const res = await app.comoUsuario("admin_a").post("/api/convites").send({ email: emailDe("vendedor_a"), perfil: "administrador" });

    expect(res.status).toBe(409);
    expect(res.body.erro).toBe("ja_e_membro");
  });

  it("convite além do limite de usuários do plano responde 409 limite_do_plano", async () => {
    const limitada = await empresaComPlano("empresa-limitada", 1);
    await vincularUsuario(app.banco, "admin_limitada", limitada, "administrador");

    const res = await app.comoUsuario("admin_limitada").post("/api/convites").send({ email: "extra@exemplo.test", perfil: "vendedor" });

    expect(res.status).toBe(409);
    expect(res.body.erro).toBe("limite_do_plano");
    expect(await consultar("select 1 from convites where empresa_id = $1", [limitada])).toHaveLength(0);
  });

  it("revogar convite: 204, some da lista; repetir ou revogar o de outra empresa dá 404 nao_encontrado", async () => {
    const admin = app.comoUsuario("admin_a");
    const adminB = app.comoUsuario("admin_b");
    const doA = await admin.post("/api/convites").send({ email: "revogar@exemplo.test", perfil: "vendedor" });
    const doB = await adminB.post("/api/convites").send({ email: "outro@exemplo.test", perfil: "vendedor" });

    const alheio = await admin.delete(`/api/convites/${doB.body.id}`);
    const revogado = await admin.delete(`/api/convites/${doA.body.id}`);
    const repetido = await admin.delete(`/api/convites/${doA.body.id}`);
    const lixo = await admin.delete("/api/convites/abc");

    expect(alheio.status).toBe(404);
    expect(alheio.body.erro).toBe("nao_encontrado");
    expect(revogado.status).toBe(204);
    expect(repetido.status).toBe(404);
    expect(lixo.status).toBe(404);
    expect((await admin.get("/api/convites")).body).toEqual([]);
    expect((await adminB.get("/api/convites")).body.map((c: Linha) => c.id)).toEqual([doB.body.id]);
    const [aindaValido] = await consultar("select revogado_em from convites where id = $1", [doB.body.id]);
    expect(aindaValido.revogado_em).toBeNull();
  });

  it("vendedor não lista membros nem convida", async () => {
    const vendedor = app.comoUsuario("vendedor_a");
    const chamadas = [
      vendedor.get("/api/membros"),
      vendedor.patch(`/api/membros/${membroAdminA}`).send({ ativo: false }),
      vendedor.get("/api/convites"),
      vendedor.post("/api/convites").send({ email: "x@exemplo.test", perfil: "vendedor" }),
      vendedor.delete("/api/convites/1"),
      vendedor.patch("/api/empresa").send({}),
    ];
    for (const res of await Promise.all(chamadas)) {
      expect(res.status).toBe(403);
      expect(res.body.erro).toBe("perfil_sem_permissao");
    }
    const [membro] = await consultar("select ativo from membros where id = $1", [membroAdminA]);
    expect(membro.ativo).toBe(true);
  });

  it("anônimo recebe 401 e quem não tem vínculo 403 sem_acesso nas rotas da equipe e da empresa", async () => {
    const rotas: Array<["get" | "post" | "patch" | "delete", string]> = [
      ["get", "/api/membros"],
      ["patch", "/api/membros/1"],
      ["get", "/api/convites"],
      ["post", "/api/convites"],
      ["delete", "/api/convites/1"],
      ["patch", "/api/empresa"],
    ];
    for (const [metodo, rota] of rotas) {
      const anonimo = await app.anonimo[metodo](rota).send({});
      const semVinculo = await app.comoUsuario("sem_vinculo")[metodo](rota).send({});
      expect({ rota, status: anonimo.status }).toEqual({ rota, status: 401 });
      expect({ rota, status: semVinculo.status, erro: semVinculo.body.erro }).toEqual({ rota, status: 403, erro: "sem_acesso" });
    }
  });

  it("administrador de B não vê membros nem convites de A e não altera o membro de A", async () => {
    const adminB = app.comoUsuario("admin_b");

    const membros = await adminB.get("/api/membros");
    const alteracao = await adminB.patch(`/api/membros/${membroVendedorA}`).send({ perfil: "administrador" });

    expect((membros.body as Linha[]).map((m) => m.id)).toContain(membroAdminB);
    expect((membros.body as Linha[]).map((m) => m.id)).not.toContain(membroAdminA);
    expect(alteracao.status).toBe(404);
    expect(alteracao.body.erro).toBe("nao_encontrado");
    const [vendedor] = await consultar("select perfil from membros where id = $1", [membroVendedorA]);
    expect(vendedor.perfil).toBe("vendedor");
  });

  it("empresa suspensa e assinatura vencida bloqueiam as rotas da equipe como as de dados", async () => {
    const suspensa = await criarEmpresa(app.banco, "empresa-suspensa-eq", { situacao: "suspensa" });
    const vencida = await criarEmpresa(app.banco, "empresa-vencida-eq", { assinaturaVenceEm: new Date(Date.now() - 86_400_000) });
    await vincularUsuario(app.banco, "admin_suspensa_eq", suspensa, "administrador");
    await vincularUsuario(app.banco, "admin_vencida_eq", vencida, "administrador");

    const daSuspensa = await app.comoUsuario("admin_suspensa_eq").get("/api/membros");
    const lista = await app.comoUsuario("admin_vencida_eq").get("/api/membros");
    const convite = await app.comoUsuario("admin_vencida_eq").post("/api/convites").send({ email: "v@exemplo.test", perfil: "vendedor" });
    const ajuste = await app.comoUsuario("admin_vencida_eq").patch("/api/empresa").send({ marca: {} });

    expect(daSuspensa.status).toBe(403);
    expect(daSuspensa.body.erro).toBe("empresa_suspensa");
    expect(lista.status).toBe(200);
    expect(convite.status).toBe(403);
    expect(convite.body.erro).toBe("assinatura_vencida");
    expect(ajuste.status).toBe(403);
    expect(ajuste.body.erro).toBe("assinatura_vencida");
  });
});

describe("rotas de identidade sem tratador", () => {
  it("método ou caminho sem tratador sob /membros, /convites e /empresa responde 404 e autentica uma vez só", async () => {
    const { default: request } = await import("supertest");
    const { criarApp } = await import("../src/app");
    const { clerkFalso } = await import("./apoio");
    let chamadas = 0;
    const agente = request(
      criarApp({
        autenticar: () => {
          chamadas++;
          return "admin_a";
        },
        clerk: clerkFalso(),
      }),
    );
    const casos: Array<["get" | "post" | "put" | "delete", string]> = [
      ["delete", `/api/membros/${membroVendedorA}`],
      ["post", "/api/membros"],
      ["get", "/api/membros/abc/xyz"],
      ["put", "/api/convites/1"],
      ["get", "/api/convites/1/extra"],
      ["delete", "/api/empresa"],
      ["get", "/api/empresa/outra"],
    ];
    for (const [metodo, rota] of casos) {
      chamadas = 0;
      const res = await agente[metodo](rota).set("X-Empresa-Id", String(empresaA)).send({});
      expect({ rota: `${metodo} ${rota}`, status: res.status, erro: res.body.erro, chamadas }).toEqual({
        rota: `${metodo} ${rota}`,
        status: 404,
        erro: "nao_encontrado",
        chamadas: 1,
      });
    }
    const [membro] = await consultar("select ativo from membros where id = $1", [membroVendedorA]);
    expect(membro.ativo).toBe(true);
  });
});

describe("PATCH /membros/:id", () => {
  async function empresaCom(slug: string, perfis: Array<[string, "administrador" | "vendedor"]>, limite: number | null = null) {
    const empresa = await empresaComPlano(slug, limite);
    const membros: Record<string, number> = {};
    for (const [clerk, perfil] of perfis) {
      membros[clerk] = (await vincularUsuario(app.banco, clerk, empresa, perfil)).membroId;
    }
    return { empresa, membros };
  }

  it("não desativa nem rebaixa o último administrador ativo", async () => {
    const { empresa, membros } = await empresaCom("empresa-ultimo", [["unico_adm", "administrador"], ["vend_ultimo", "vendedor"]]);
    const admin = app.comoUsuario("unico_adm");

    const desativar = await admin.patch(`/api/membros/${membros.unico_adm}`).send({ ativo: false });
    const rebaixar = await admin.patch(`/api/membros/${membros.unico_adm}`).send({ perfil: "vendedor" });
    const ambos = await admin.patch(`/api/membros/${membros.unico_adm}`).send({ perfil: "vendedor", ativo: false });

    for (const res of [desativar, rebaixar, ambos]) {
      expect(res.status).toBe(409);
      expect(res.body.erro).toBe("ultimo_administrador");
    }
    const [admBanco] = await consultar("select perfil, ativo from membros where id = $1", [membros.unico_adm]);
    expect(admBanco).toEqual({ perfil: "administrador", ativo: true });

    const promover = await admin.patch(`/api/membros/${membros.vend_ultimo}`).send({ perfil: "administrador" });
    expect(promover.status).toBe(200);
    expect(promover.body).toMatchObject({ id: membros.vend_ultimo, perfil: "administrador", ativo: true });
    const rebaixarAgora = await admin.patch(`/api/membros/${membros.unico_adm}`).send({ perfil: "vendedor" });
    expect(rebaixarAgora.status).toBe(200);
    const [{ n }] = await consultar("select count(*)::int as n from membros where empresa_id = $1 and perfil = 'administrador' and ativo", [empresa]);
    expect(n).toBe(1);
    const restante = await app.comoUsuario("vend_ultimo").patch(`/api/membros/${membros.vend_ultimo}`).send({ ativo: false });
    expect(restante.status).toBe(409);
    expect(restante.body.erro).toBe("ultimo_administrador");
  });

  it("dois administradores que se rebaixam ao mesmo tempo nunca deixam a empresa sem administrador", async () => {
    const { empresa, membros } = await empresaCom("empresa-corrida", [["corrida_x", "administrador"], ["corrida_y", "administrador"]]);
    const x = app.comoUsuario("corrida_x");
    const y = app.comoUsuario("corrida_y");

    for (let rodada = 0; rodada < 6; rodada++) {
      await consultar("update membros set perfil = 'administrador', ativo = true where empresa_id = $1", [empresa]);
      const [daX, daY] = await Promise.all([
        x.patch(`/api/membros/${membros.corrida_y}`).send({ perfil: "vendedor" }),
        y.patch(`/api/membros/${membros.corrida_x}`).send({ ativo: false }),
      ]);
      const [{ n }] = await consultar("select count(*)::int as n from membros where empresa_id = $1 and perfil = 'administrador' and ativo", [empresa]);
      expect(n).toBe(1);
      expect([daX.status, daY.status].filter((s) => s === 200)).toHaveLength(1);
      expect([409, 403]).toContain([daX.status, daY.status].find((s) => s !== 200));
    }
  });

  it("desativar tira o acesso da pessoa e ativo: true devolve o vínculo", async () => {
    const { membros } = await empresaCom("empresa-reativar", [["adm_reativar", "administrador"], ["vend_reativar", "vendedor"]]);
    const admin = app.comoUsuario("adm_reativar");

    const desativado = await admin.patch(`/api/membros/${membros.vend_reativar}`).send({ ativo: false });
    const semAcesso = await app.comoUsuario("vend_reativar").get("/api/eu");
    const reativado = await admin.patch(`/api/membros/${membros.vend_reativar}`).send({ ativo: true });
    const comAcesso = await app.comoUsuario("vend_reativar").get("/api/eu");

    expect(desativado.status).toBe(200);
    expect(desativado.body.ativo).toBe(false);
    expect(semAcesso.body.vinculos).toEqual([]);
    expect(reativado.body.ativo).toBe(true);
    expect(comAcesso.body.empresaAtiva).not.toBeNull();
  });

  it("desativar um membro revoga os convites pendentes que ele criou, auditando cada um", async () => {
    const { empresa, membros } = await empresaCom("empresa-convites-orfaos", [
      ["adm_fica", "administrador"],
      ["adm_sai", "administrador"],
    ]);
    const sai = app.comoUsuario("adm_sai");
    const fica = app.comoUsuario("adm_fica");
    const um = await sai.post("/api/convites").send({ email: "orfao1@exemplo.test", perfil: "vendedor" });
    const dois = await sai.post("/api/convites").send({ email: "orfao2@exemplo.test", perfil: "vendedor" });
    const doOutro = await fica.post("/api/convites").send({ email: "mantido@exemplo.test", perfil: "vendedor" });
    expect([um.status, dois.status, doOutro.status]).toEqual([201, 201, 201]);
    const [expirado] = await consultar(
      `insert into convites (empresa_id, email, perfil, token, criado_por_membro_id, expira_em)
       values ($1, 'expirado@exemplo.test', 'vendedor', 'tok-expirado-orfao', $2, now() - interval '1 day') returning id`,
      [empresa, membros.adm_sai],
    );

    const res = await fica.patch(`/api/membros/${membros.adm_sai}`).send({ ativo: false });

    expect(res.status).toBe(200);
    const convites = await consultar(
      "select id, email, revogado_em is not null as revogado from convites where empresa_id = $1 order by id",
      [empresa],
    );
    expect(convites.map((c) => [c.email, c.revogado])).toEqual([
      ["orfao1@exemplo.test", true],
      ["orfao2@exemplo.test", true],
      ["mantido@exemplo.test", false],
      ["expirado@exemplo.test", false],
    ]);
    const auditoria = await consultar(
      "select entidade_id, membro_id, perfil from auditoria where acao = 'convite.revogado' and empresa_id = $1 order by id",
      [empresa],
    );
    const revogados = convites.filter((c) => c.revogado).map((c) => String(c.id));
    expect(auditoria).toEqual(
      revogados.map((id) => ({ entidade_id: id, membro_id: membros.adm_fica, perfil: "administrador" })),
    );
    expect(revogados).not.toContain(String(expirado.id));

    const pendentes = await fica.get("/api/convites");
    expect((pendentes.body as Array<{ email: string }>).map((c) => c.email)).toEqual(["mantido@exemplo.test"]);
  });

  it("mudar só o perfil não revoga os convites do membro", async () => {
    const { empresa, membros } = await empresaCom("empresa-convites-perfil", [
      ["adm_perfil_a", "administrador"],
      ["adm_perfil_b", "administrador"],
    ]);
    const convite = await app.comoUsuario("adm_perfil_b").post("/api/convites").send({ email: "fica@exemplo.test", perfil: "vendedor" });
    expect(convite.status).toBe(201);
    const res = await app.comoUsuario("adm_perfil_a").patch(`/api/membros/${membros.adm_perfil_b}`).send({ perfil: "vendedor" });
    expect(res.status).toBe(200);
    const [linha] = await consultar("select revogado_em from convites where empresa_id = $1", [empresa]);
    expect(linha.revogado_em).toBeNull();
  });

  it("reativar um membro não fura o limite de usuários do plano", async () => {
    const { empresa, membros } = await empresaCom(
      "empresa-limite-reativar",
      [["adm_limite", "administrador"], ["vend_limite", "vendedor"]],
      2,
    );
    const admin = app.comoUsuario("adm_limite");
    await admin.patch(`/api/membros/${membros.vend_limite}`).send({ ativo: false });
    const convite = await admin.post("/api/convites").send({ email: "ocupa@exemplo.test", perfil: "vendedor" });
    expect(convite.status).toBe(201);

    const reativar = await admin.patch(`/api/membros/${membros.vend_limite}`).send({ ativo: true });

    expect(reativar.status).toBe(409);
    expect(reativar.body.erro).toBe("limite_do_plano");
    const [{ n }] = await consultar("select count(*)::int as n from membros where empresa_id = $1 and ativo", [empresa]);
    expect(n).toBe(1);
  });

  it("corpo inválido responde 400 corpo_invalido e não altera nada", async () => {
    const admin = app.comoUsuario("admin_a");
    const maus = [{}, { perfil: "dono" }, { ativo: "sim" }, { usuarioId: 1 }, { perfil: "vendedor", empresaId: empresaB }];
    for (const corpo of maus) {
      const res = await admin.patch(`/api/membros/${membroVendedorA}`).send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({ corpo, status: 400, erro: "corpo_invalido" });
    }
    const inexistente = await admin.patch("/api/membros/999999").send({ ativo: true });
    const lixo = await admin.patch("/api/membros/abc").send({ ativo: true });
    expect(inexistente.status).toBe(404);
    expect(lixo.status).toBe(404);
    const [membro] = await consultar("select perfil, usuario_id, empresa_id from membros where id = $1", [membroVendedorA]);
    expect(membro).toMatchObject({ perfil: "vendedor", empresa_id: empresaA });
  });
});

describe("PATCH /empresa", () => {
  const marcaValida = { nomeExibicao: "Nova Marca", corPrimaria: "#0A0B0C", corFundo: "#ffffff", corDestaque: "#FF8800", feitoComPyx: false };
  const configuracoesValidas = {
    estadosAtendidos: ["PE", "CE"],
    diasLeadParado: 5,
    origensLead: ["site", "indicação"],
    motivosPerda: ["Preço"],
    validadeConviteDias: 10,
  };

  it("PATCH /empresa recusa cor inválida e estado que não é UF", async () => {
    const admin = app.comoUsuario("admin_a");
    const maus: Array<Record<string, unknown>> = [
      { marca: { ...marcaValida, corPrimaria: "azul" } },
      { marca: { ...marcaValida, corFundo: "#FFF" } },
      { marca: { ...marcaValida, corDestaque: "#GGGGGG" } },
      { marca: { ...marcaValida, extra: 1 } },
      { marca: { nomeExibicao: "Só o nome" } },
      { configuracoes: { ...configuracoesValidas, estadosAtendidos: ["XX"] } },
      { configuracoes: { ...configuracoesValidas, estadosAtendidos: ["pe"] } },
      { configuracoes: { ...configuracoesValidas, estadosAtendidos: ["PEE"] } },
      { configuracoes: { ...configuracoesValidas, diasLeadParado: 0 } },
      { configuracoes: { ...configuracoesValidas, diasLeadParado: 1.5 } },
      { configuracoes: { ...configuracoesValidas, validadeConviteDias: -1 } },
      { configuracoes: { ...configuracoesValidas, origensLead: [""] } },
      { configuracoes: { ...configuracoesValidas, desconhecida: true } },
      {},
    ];
    for (const corpo of maus) {
      const res = await admin.patch("/api/empresa").send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({ corpo, status: 400, erro: "corpo_invalido" });
    }
    const [empresa] = await consultar("select marca, configuracoes from empresas where id = $1", [empresaA]);
    expect(empresa.marca.nomeExibicao).toBe("Empresa de Teste");
    expect(empresa.configuracoes.diasLeadParado).toBe(3);
  });

  it("PATCH /empresa não altera plano nem situação mesmo se o corpo trouxer esses campos", async () => {
    const admin = app.comoUsuario("admin_a");
    const [antes] = await consultar("select plano_id, situacao, nome, slug, assinatura_vence_em from empresas where id = $1", [empresaA]);
    const [outroPlano] = await consultar("insert into planos (nome) values ('Plano intruso') returning id");

    const tentativas = [
      { planoId: outroPlano.id },
      { situacao: "suspensa" },
      { marca: marcaValida, planoId: outroPlano.id, situacao: "suspensa", nome: "Invadida", slug: "invadida", assinaturaVenceEm: null },
    ];
    for (const corpo of tentativas) {
      const res = await admin.patch("/api/empresa").send(corpo);
      expect(res.status).toBe(400);
      expect(res.body.erro).toBe("corpo_invalido");
    }

    const [depois] = await consultar("select plano_id, situacao, nome, slug, assinatura_vence_em from empresas where id = $1", [empresaA]);
    expect(depois).toEqual(antes);
    const [empresa] = await consultar("select marca from empresas where id = $1", [empresaA]);
    expect(empresa.marca.nomeExibicao).toBe("Empresa de Teste");
  });

  it("administrador altera marca e configurações da própria empresa e só dela", async () => {
    const admin = app.comoUsuario("admin_a");
    const [antesB] = await consultar("select marca, configuracoes from empresas where id = $1", [empresaB]);

    const res = await admin.patch("/api/empresa").send({ marca: marcaValida, configuracoes: configuracoesValidas });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ marca: marcaValida, configuracoes: configuracoesValidas });
    const eu = await admin.get("/api/eu");
    expect(eu.body.empresaAtiva.marca).toEqual(marcaValida);
    expect(eu.body.empresaAtiva.configuracoes).toEqual(configuracoesValidas);
    const [depoisB] = await consultar("select marca, configuracoes from empresas where id = $1", [empresaB]);
    expect(depoisB).toEqual(antesB);

    const soMarca = await admin.patch("/api/empresa").send({ marca: { ...marcaValida, nomeExibicao: "Outra" } });
    expect(soMarca.status).toBe(200);
    expect(soMarca.body.configuracoes).toEqual(configuracoesValidas);
  });
});

describe("auditoria das rotas de identidade", () => {
  it("cada alteração deixa um registro de auditoria com o autor", async () => {
    const { empresa, membros } = await (async () => {
      const empresa = await criarEmpresa(app.banco, "empresa-auditada");
      const adm = await vincularUsuario(app.banco, "adm_auditado", empresa, "administrador");
      const vend = await vincularUsuario(app.banco, "vend_auditado", empresa, "vendedor");
      return { empresa, membros: { adm, vend } };
    })();
    const admin = app.comoUsuario("adm_auditado");

    const convite = await admin.post("/api/convites").send({ email: "auditado@exemplo.test", perfil: "gerador" });
    await admin.delete(`/api/convites/${convite.body.id}`);
    await admin.patch(`/api/membros/${membros.vend.membroId}`).send({ perfil: "gerador" });
    await admin.patch("/api/empresa").send({ marca: { nomeExibicao: "Auditada", corPrimaria: "#000000", corFundo: "#FFFFFF", corDestaque: "#123456", feitoComPyx: true } });

    const registros = await consultar(
      "select acao, entidade, entidade_id, perfil, usuario_id, membro_id, antes, depois from auditoria where empresa_id = $1 and acao in ('convite.criado', 'convite.revogado', 'membro.alterado', 'empresa.alterada') order by id",
      [empresa],
    );
    expect(registros.map((r) => r.acao)).toEqual(["convite.criado", "convite.revogado", "membro.alterado", "empresa.alterada"]);
    for (const registro of registros) {
      expect(registro.perfil).toBe("administrador");
      expect(registro.usuario_id).toBe(membros.adm.usuarioId);
      expect(registro.membro_id).toBe(membros.adm.membroId);
    }
    expect(registros[2]).toMatchObject({
      entidade: "membro",
      entidade_id: String(membros.vend.membroId),
      antes: { perfil: "vendedor" },
      depois: { perfil: "gerador" },
    });
    expect(registros[3]).toMatchObject({ entidade: "empresa", entidade_id: String(empresa) });
    expect(JSON.stringify(registros)).not.toContain("auditado@exemplo.test");
  });

  it("nenhuma ação, entidade ou identificador auditado carrega e-mail, nome ou token", async () => {
    const linhas = await consultar("select acao, entidade, entidade_id from auditoria");
    expect(linhas.length).toBeGreaterThan(0);
    for (const linha of linhas) {
      expect(`${linha.acao} ${linha.entidade} ${linha.entidade_id ?? ""}`).toMatch(/^[a-z_.]+ [a-z_]+ ?\d*$/);
    }
  });
});
