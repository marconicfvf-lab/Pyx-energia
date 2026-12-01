import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Acesso } from "@workspace/db";
import type { Dependencias, UsuarioClerk } from "../src/dependencias";
import { iniciarBanco, type BancoDeTeste } from "./apoio";

type Servico = typeof import("../src/services/identidade");
type Bd = typeof import("@workspace/db");
type Linha = Record<string, any>;

interface Ambiente {
  banco: BancoDeTeste;
  bd: Bd;
  svc: Servico;
  encerrar(): Promise<void>;
  recarregar(variaveis: Record<string, string>): Promise<void>;
}

async function carregar(variaveis: Record<string, string>): Promise<Ambiente> {
  const banco = await iniciarBanco(variaveis);
  vi.resetModules();
  let bd: Bd;
  let svc: Servico;
  try {
    bd = await import("@workspace/db");
    svc = await import("../src/services/identidade");
  } catch (erro) {
    await banco.destruir();
    vi.unstubAllGlobals();
    throw erro;
  }
  const amb: Ambiente = {
    banco,
    bd,
    svc,
    async encerrar() {
      await amb.bd.encerrarConexoes();
      await banco.destruir();
      vi.unstubAllGlobals();
    },
    async recarregar(novas) {
      await amb.bd.encerrarConexoes();
      Object.assign(process.env, novas);
      vi.resetModules();
      amb.bd = await import("@workspace/db");
      amb.svc = await import("../src/services/identidade");
    },
  };
  return amb;
}

function criarClerk() {
  const pessoas = new Map<string, UsuarioClerk>();
  const chamadas = { buscar: 0, convidar: [] as Array<{ email: string; urlDeRetorno: string }> };
  let falhar = false;
  let falharBusca = false;
  const deps: Dependencias = {
    autenticar: () => null,
    clerk: {
      async buscarUsuario(clerkUserId) {
        chamadas.buscar++;
        if (falharBusca) throw new Error("Clerk fora do ar");
        const pessoa = pessoas.get(clerkUserId);
        if (!pessoa) throw new Error("Usuário inexistente no Clerk falso");
        return { ...pessoa };
      },
      async convidar(email, urlDeRetorno) {
        if (falhar) throw new Error("Clerk fora do ar");
        chamadas.convidar.push({ email, urlDeRetorno });
        return { url: `https://contas.exemplo.test/aceitar/${chamadas.convidar.length}` };
      },
    },
  };
  return {
    deps,
    chamadas,
    pessoa(clerkUserId: string, email: string, emailVerificado = true, nome: string | null = null) {
      pessoas.set(clerkUserId, { email, emailVerificado, nome });
    },
    falharConvites(valor: boolean) {
      falhar = valor;
    },
    falharBuscas(valor: boolean) {
      falharBusca = valor;
    },
  };
}

let sequencia = 0;
const novoId = () => `user_${++sequencia}_${randomBytes(3).toString("hex")}`;
const novoEmail = (prefixo: string) => `${prefixo}${++sequencia}@exemplo.test`;

const MARCA = {
  nomeExibicao: "Empresa de Teste",
  corPrimaria: "#111111",
  corFundo: "#FFFFFF",
  corDestaque: "#2563EB",
  feitoComPyx: true,
};

function configuracoes(validadeConviteDias = 7) {
  return {
    estadosAtendidos: [],
    diasLeadParado: 3,
    origensLead: ["site"],
    motivosPerda: ["Outro"],
    validadeConviteDias,
  };
}

function ferramentas(amb: () => Ambiente) {
  const consultar = async (sql: string, valores: unknown[] = []): Promise<Linha[]> =>
    (await amb().banco.sql.query(sql, valores)).rows;

  const contar = async (sql: string, valores: unknown[] = []): Promise<number> =>
    Number((await consultar(sql, valores))[0].n);

  async function criarEmpresa(
    slug: string,
    opcoes: {
      limiteUsuarios?: number | null;
      situacao?: "ativa" | "suspensa";
      assinaturaVenceEm?: Date | null;
      validadeConviteDias?: number;
    } = {},
  ): Promise<number> {
    const [plano] = await consultar(
      "insert into planos (nome, limite_usuarios) values ($1, $2) returning id",
      [`Plano ${slug}`, opcoes.limiteUsuarios ?? null],
    );
    const [empresa] = await consultar(
      `insert into empresas (nome, slug, situacao, plano_id, assinatura_vence_em, marca, configuracoes)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [
        `Empresa ${slug}`,
        slug,
        opcoes.situacao ?? "ativa",
        plano.id,
        opcoes.assinaturaVenceEm ?? null,
        JSON.stringify(MARCA),
        JSON.stringify(configuracoes(opcoes.validadeConviteDias)),
      ],
    );
    return empresa.id;
  }

  async function criarMembroDireto(
    empresaId: number,
    perfil: string,
    ativo = true,
  ): Promise<{ usuarioId: number; membroId: number; email: string }> {
    const email = novoEmail("membro");
    const [usuario] = await consultar(
      "insert into usuarios (clerk_user_id, email) values ($1, $2) returning id",
      [novoId(), email],
    );
    const [membro] = await consultar(
      "insert into membros (empresa_id, usuario_id, perfil, ativo) values ($1, $2, $3, $4) returning id",
      [empresaId, usuario.id, perfil, ativo],
    );
    return { usuarioId: usuario.id, membroId: membro.id, email };
  }

  async function acessoDe(
    empresaId: number,
    perfil: "administrador" | "vendedor",
    somenteLeitura = false,
  ): Promise<Acesso> {
    const { usuarioId, membroId } = await criarMembroDireto(empresaId, perfil);
    return amb().bd.acessoUsuario({ empresaId, usuarioId, membroId, perfil, somenteLeitura });
  }

  async function conviteDireto(
    empresaId: number,
    email: string,
    perfil: string,
    opcoes: { expiraEm?: Date; aceitoEm?: Date | null; revogadoEm?: Date | null } = {},
  ): Promise<number> {
    const [convite] = await consultar(
      `insert into convites (empresa_id, email, perfil, token, expira_em, aceito_em, revogado_em)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [
        empresaId,
        email,
        perfil,
        randomBytes(16).toString("hex"),
        opcoes.expiraEm ?? new Date(Date.now() + 86_400_000),
        opcoes.aceitoEm ?? null,
        opcoes.revogadoEm ?? null,
      ],
    );
    return convite.id;
  }

  const auditorias = (acao: string, usuarioId?: number) =>
    usuarioId === undefined
      ? contar("select count(*) n from auditoria where acao = $1", [acao])
      : contar("select count(*) n from auditoria where acao = $1 and usuario_id = $2", [acao, usuarioId]);

  return { consultar, contar, criarEmpresa, criarMembroDireto, acessoDe, conviteDireto, auditorias };
}

describe("identidade", () => {
  let amb: Ambiente;
  const t = ferramentas(() => amb);
  const clerk = criarClerk();
  let pyxId: number;
  let empresaB: number;
  let adminB: Acesso;

  beforeAll(async () => {
    amb = await carregar({
      SUPER_ADMIN_EMAILS: " Dono@Exemplo.test, ,socio@exemplo.test ,rebaixavel@exemplo.test,",
      EMPRESA_PADRAO_SLUG: "pyx",
      APP_URL: "https://app.exemplo.test",
    });
    pyxId = (await t.consultar("select id from empresas where slug = 'pyx'"))[0].id;
    empresaB = await t.criarEmpresa("empresa-b");
    adminB = await t.acessoDe(empresaB, "administrador");
  });

  afterAll(async () => {
    await amb.encerrar();
  });

  it("SUPER_ADMIN_EMAILS é lido em minúsculas, sem espaços e sem entradas vazias", async () => {
    const { env } = await import("../src/lib/env");
    expect(env.superAdminEmails).toEqual(["dono@exemplo.test", "socio@exemplo.test", "rebaixavel@exemplo.test"]);
    expect(env.empresaPadraoSlug).toBe("pyx");
  });

  it("primeiro acesso de e-mail em SUPER_ADMIN_EMAILS vira super administrador e administrador da PYX", async () => {
    const id = novoId();
    clerk.pessoa(id, "  DONO@exemplo.TEST ", true, "Dono");
    const usuario = await amb.svc.resolverUsuario(id, clerk.deps);

    expect(usuario.email).toBe("dono@exemplo.test");
    expect(usuario.nome).toBe("Dono");
    expect(usuario.superAdmin).toBe(true);
    expect(usuario.vinculos).toEqual([
      {
        membroId: expect.any(Number),
        empresaId: pyxId,
        empresaNome: "PYX Energia",
        perfil: "administrador",
        situacao: "ativa",
        assinaturaVencida: false,
      },
    ]);
    expect(await t.auditorias("usuario.criado", usuario.id)).toBe(1);
    expect(await t.auditorias("membro.criado", usuario.id)).toBe(1);
    const [criado] = await t.consultar(
      "select * from auditoria where acao = 'usuario.criado' and usuario_id = $1",
      [usuario.id],
    );
    expect(criado.perfil).toBe("sistema");
    expect(criado.empresa_id).toBeNull();
    expect(criado.membro_id).toBeNull();
    expect(JSON.stringify(criado)).not.toContain("dono@exemplo.test");
  });

  it("empresaPadraoId devolve a empresa de EMPRESA_PADRAO_SLUG mesmo com várias empresas", async () => {
    expect(await amb.bd.plataforma((tx) => amb.svc.empresaPadraoId(tx))).toBe(pyxId);
  });

  it("e-mail em SUPER_ADMIN_EMAILS mas não verificado no Clerk não ganha nada", async () => {
    const id = novoId();
    clerk.pessoa(id, "dono@exemplo.test", false);
    const usuario = await amb.svc.resolverUsuario(id, clerk.deps);

    expect(usuario.superAdmin).toBe(false);
    expect(usuario.vinculos).toEqual([]);
    expect(await t.contar("select count(*) n from membros where usuario_id = $1", [usuario.id])).toBe(0);
  });

  it("pessoa sem convite fica sem vínculo e montarContexto devolve sem_acesso", async () => {
    const id = novoId();
    clerk.pessoa(id, novoEmail("sem-convite"));
    const usuario = await amb.svc.resolverUsuario(id, clerk.deps);

    expect(usuario.superAdmin).toBe(false);
    expect(usuario.vinculos).toEqual([]);
    expect(amb.svc.montarContexto(usuario, undefined)).toEqual({ ok: false, erro: "sem_acesso" });
    expect(amb.svc.montarContexto(usuario, String(pyxId))).toEqual({ ok: false, erro: "sem_acesso" });
  });

  it("convite pendente vira vínculo com o perfil do convite", async () => {
    const email = novoEmail("vendedora");
    const conviteId = await t.conviteDireto(empresaB, email, "vendedor");
    const id = novoId();
    clerk.pessoa(id, email);
    const usuario = await amb.svc.resolverUsuario(id, clerk.deps);

    expect(usuario.vinculos).toEqual([
      expect.objectContaining({ empresaId: empresaB, perfil: "vendedor", situacao: "ativa" }),
    ]);
    const [convite] = await t.consultar("select aceito_em from convites where id = $1", [conviteId]);
    expect(convite.aceito_em).not.toBeNull();
    expect(await t.auditorias("convite.aceito", usuario.id)).toBe(1);
    expect(await t.auditorias("membro.criado", usuario.id)).toBe(1);
    const [aceito] = await t.consultar(
      "select * from auditoria where acao = 'convite.aceito' and usuario_id = $1",
      [usuario.id],
    );
    expect(aceito).toMatchObject({ perfil: "sistema", empresa_id: empresaB, membro_id: null });
  });

  it("convite casa sem diferenciar maiúsculas", async () => {
    const sufixo = randomBytes(3).toString("hex");
    await amb.svc.criarConvite(adminB, { email: `Ana${sufixo}@Exemplo.test`, perfil: "gerador" }, clerk.deps);
    const id = novoId();
    clerk.pessoa(id, `ana${sufixo}@exemplo.test`);
    const ana = await amb.svc.resolverUsuario(id, clerk.deps);
    expect(ana.vinculos).toEqual([expect.objectContaining({ empresaId: empresaB, perfil: "gerador" })]);

    await amb.svc.criarConvite(adminB, { email: `bia${sufixo}@exemplo.test`, perfil: "cliente" }, clerk.deps);
    const outro = novoId();
    clerk.pessoa(outro, ` BIA${sufixo}@EXEMPLO.TEST`);
    const bia = await amb.svc.resolverUsuario(outro, clerk.deps);
    expect(bia.email).toBe(`bia${sufixo}@exemplo.test`);
    expect(bia.vinculos).toEqual([expect.objectContaining({ empresaId: empresaB, perfil: "cliente" })]);
  });

  it("convite vencido, revogado ou já aceito não cria vínculo", async () => {
    const email = novoEmail("atrasado");
    const vencido = await t.conviteDireto(empresaB, email, "vendedor", {
      expiraEm: new Date(Date.now() - 1000),
    });
    const revogado = await t.conviteDireto(empresaB, email, "vendedor", { revogadoEm: new Date() });
    const outraEmpresa = await t.criarEmpresa(`aceito-${sequencia}`);
    await t.conviteDireto(outraEmpresa, email, "administrador", { aceitoEm: new Date() });

    const id = novoId();
    clerk.pessoa(id, email);
    const usuario = await amb.svc.resolverUsuario(id, clerk.deps);

    expect(usuario.vinculos).toEqual([]);
    expect(await t.contar("select count(*) n from membros where usuario_id = $1", [usuario.id])).toBe(0);
    const linhas = await t.consultar("select aceito_em from convites where id = any($1)", [[vencido, revogado]]);
    expect(linhas.every((l) => l.aceito_em === null)).toBe(true);
    expect(await t.auditorias("convite.aceito", usuario.id)).toBe(0);
  });

  it("e-mail não verificado não aceita convite", async () => {
    const email = novoEmail("nao-verificado");
    const conviteId = await t.conviteDireto(empresaB, email, "vendedor");
    const id = novoId();
    clerk.pessoa(id, email, false);
    const usuario = await amb.svc.resolverUsuario(id, clerk.deps);

    expect(usuario.vinculos).toEqual([]);
    const [convite] = await t.consultar("select aceito_em from convites where id = $1", [conviteId]);
    expect(convite.aceito_em).toBeNull();

    clerk.pessoa(id, email, true);
    const depois = await amb.svc.resolverUsuario(id, clerk.deps);
    expect(depois.vinculos).toEqual([expect.objectContaining({ empresaId: empresaB, perfil: "vendedor" })]);
  });

  it("usuário já cadastrado recebe o vínculo de um novo convite de outra empresa", async () => {
    const email = novoEmail("duas-empresas");
    await t.conviteDireto(empresaB, email, "vendedor");
    const id = novoId();
    clerk.pessoa(id, email);
    const primeiro = await amb.svc.resolverUsuario(id, clerk.deps);
    expect(primeiro.vinculos).toHaveLength(1);

    const outra = await t.criarEmpresa(`segunda-${sequencia}`);
    await t.conviteDireto(outra, email, "administrador");
    const segundo = await amb.svc.resolverUsuario(id, clerk.deps);
    expect(segundo.vinculos.map((v) => [v.empresaId, v.perfil]).sort()).toEqual(
      [
        [empresaB, "vendedor"],
        [outra, "administrador"],
      ].sort(),
    );
  });

  it("dois primeiros acessos simultâneos criam um só usuário e um só vínculo", async () => {
    const email = novoEmail("pressa");
    await t.conviteDireto(empresaB, email, "vendedor");
    const id = novoId();
    clerk.pessoa(id, email);
    const resultados = await Promise.all(
      Array.from({ length: 5 }, () => amb.svc.resolverUsuario(id, clerk.deps)),
    );

    expect(new Set(resultados.map((r) => r.id)).size).toBe(1);
    const usuarioId = resultados[0].id;
    expect(await t.contar("select count(*) n from usuarios where clerk_user_id = $1", [id])).toBe(1);
    expect(await t.contar("select count(*) n from membros where usuario_id = $1", [usuarioId])).toBe(1);
    expect(await t.auditorias("usuario.criado", usuarioId)).toBe(1);
    expect(await t.auditorias("membro.criado", usuarioId)).toBe(1);
    expect(await t.auditorias("convite.aceito", usuarioId)).toBe(1);

    const dono = novoId();
    clerk.pessoa(dono, "socio@exemplo.test");
    const donos = await Promise.all(
      Array.from({ length: 5 }, () => amb.svc.resolverUsuario(dono, clerk.deps)),
    );
    const donoId = donos[0].id;
    expect(donos.every((d) => d.id === donoId && d.superAdmin)).toBe(true);
    expect(await t.contar("select count(*) n from usuarios where clerk_user_id = $1", [dono])).toBe(1);
    expect(await t.contar("select count(*) n from membros where usuario_id = $1", [donoId])).toBe(1);
    expect(await t.auditorias("usuario.criado", donoId)).toBe(1);
    expect(await t.auditorias("membro.criado", donoId)).toBe(1);
  });

  it("segundo acesso não repete nada nem duplica auditoria", async () => {
    const email = novoEmail("repetido");
    await t.conviteDireto(empresaB, email, "vendedor");
    const id = novoId();
    clerk.pessoa(id, email);
    const primeiro = await amb.svc.resolverUsuario(id, clerk.deps);
    const total = await t.contar("select count(*) n from auditoria");
    const buscas = clerk.chamadas.buscar;

    const segundo = await amb.svc.resolverUsuario(id, clerk.deps);
    expect(segundo).toEqual(primeiro);
    expect(await t.contar("select count(*) n from auditoria")).toBe(total);
    expect(clerk.chamadas.buscar).toBe(buscas);

    const dono = novoId();
    clerk.pessoa(dono, "dono@exemplo.test");
    const d1 = await amb.svc.resolverUsuario(dono, clerk.deps);
    const totalDono = await t.contar("select count(*) n from auditoria");
    const d2 = await amb.svc.resolverUsuario(dono, clerk.deps);
    expect(d2).toEqual(d1);
    expect(await t.contar("select count(*) n from auditoria")).toBe(totalDono);
  });

  describe("montarContexto", () => {
    const vinculo = (empresaId: number, membroId: number) => ({
      membroId,
      empresaId,
      empresaNome: `Empresa ${empresaId}`,
      perfil: "vendedor" as const,
      situacao: "ativa" as const,
      assinaturaVencida: false,
    });
    const usuario = (vinculos: ReturnType<typeof vinculo>[]) => ({
      id: 7,
      email: "x@exemplo.test",
      nome: null,
      superAdmin: false,
      vinculos,
    });

    it("montarContexto: cabeçalho ausente com um vínculo usa esse vínculo", () => {
      expect(amb.svc.montarContexto(usuario([vinculo(3, 30)]), undefined)).toEqual({
        ok: true,
        contexto: { empresaId: 3, usuarioId: 7, membroId: 30, perfil: "vendedor", somenteLeitura: false },
      });
    });

    it("montarContexto: cabeçalho ausente com dois vínculos devolve empresa_invalida", () => {
      expect(amb.svc.montarContexto(usuario([vinculo(3, 30), vinculo(4, 40)]), undefined)).toEqual({
        ok: false,
        erro: "empresa_invalida",
      });
      expect(amb.svc.montarContexto(usuario([vinculo(3, 30), vinculo(4, 40)]), "4")).toEqual({
        ok: true,
        contexto: { empresaId: 4, usuarioId: 7, membroId: 40, perfil: "vendedor", somenteLeitura: false },
      });
    });

    it("montarContexto: 'abc', '0', '-1', '1.5' devolvem empresa_invalida", () => {
      const u = usuario([vinculo(1, 10)]);
      for (const pedida of [
        "abc", "0", "-1", "1.5", "", " ", " 1", "1 ", "1\n", "0x1", "1,2", "1e0", "01", "99999999999999999999",
      ]) {
        expect(amb.svc.montarContexto(u, pedida), pedida).toEqual({ ok: false, erro: "empresa_invalida" });
      }
    });

    it("montarContexto: empresa de onde não é membro devolve sem_acesso", () => {
      expect(amb.svc.montarContexto(usuario([vinculo(3, 30)]), "5")).toEqual({ ok: false, erro: "sem_acesso" });
    });

    it("montarContexto: empresa suspensa devolve empresa_suspensa", async () => {
      const suspensa = await t.criarEmpresa(`suspensa-${sequencia}`, {
        situacao: "suspensa",
        assinaturaVenceEm: new Date(Date.now() - 86_400_000),
      });
      const email = novoEmail("suspensa");
      await t.conviteDireto(suspensa, email, "vendedor");
      const id = novoId();
      clerk.pessoa(id, email);
      const u = await amb.svc.resolverUsuario(id, clerk.deps);

      expect(u.vinculos).toEqual([
        expect.objectContaining({ empresaId: suspensa, situacao: "suspensa", assinaturaVencida: true }),
      ]);
      expect(amb.svc.montarContexto(u, undefined)).toEqual({ ok: false, erro: "empresa_suspensa" });
      expect(amb.svc.montarContexto(u, String(suspensa))).toEqual({ ok: false, erro: "empresa_suspensa" });
    });

    it("montarContexto: assinatura vencida devolve contexto somenteLeitura", async () => {
      const vencida = await t.criarEmpresa(`vencida-${sequencia}`, {
        assinaturaVenceEm: new Date(Date.now() - 60_000),
      });
      const emDia = await t.criarEmpresa(`em-dia-${sequencia}`, {
        assinaturaVenceEm: new Date(Date.now() + 86_400_000),
      });
      const email = novoEmail("vencida");
      await t.conviteDireto(vencida, email, "administrador");
      await t.conviteDireto(emDia, email, "vendedor");
      const id = novoId();
      clerk.pessoa(id, email);
      const u = await amb.svc.resolverUsuario(id, clerk.deps);

      const resultado = amb.svc.montarContexto(u, String(vencida));
      expect(resultado).toEqual({
        ok: true,
        contexto: expect.objectContaining({ empresaId: vencida, perfil: "administrador", somenteLeitura: true }),
      });
      expect(amb.svc.montarContexto(u, String(emDia))).toEqual({
        ok: true,
        contexto: expect.objectContaining({ empresaId: emDia, somenteLeitura: false }),
      });
    });
  });

  it("vínculo desativado deixa de dar acesso", async () => {
    const email = novoEmail("desativado");
    await t.conviteDireto(empresaB, email, "vendedor");
    const id = novoId();
    clerk.pessoa(id, email);
    const antes = await amb.svc.resolverUsuario(id, clerk.deps);
    expect(antes.vinculos).toHaveLength(1);

    await t.consultar("update membros set ativo = false where usuario_id = $1", [antes.id]);
    const depois = await amb.svc.resolverUsuario(id, clerk.deps);
    expect(depois.vinculos).toEqual([]);
    expect(amb.svc.montarContexto(depois, String(empresaB))).toEqual({ ok: false, erro: "sem_acesso" });
  });

  it("criarConvite grava o convite, usa a validade da empresa, chama o Clerk e audita", async () => {
    const empresa = await t.criarEmpresa(`validade-${sequencia}`, { validadeConviteDias: 3 });
    const admin = await t.acessoDe(empresa, "administrador");
    const email = novoEmail("Convidada");
    const antes = Date.now();
    const convite = await amb.svc.criarConvite(admin, { email: email.toUpperCase(), perfil: "vendedor" }, clerk.deps);

    expect(convite.link).toBe(`https://contas.exemplo.test/aceitar/${clerk.chamadas.convidar.length}`);
    expect(clerk.chamadas.convidar.at(-1)).toEqual({
      email: email.toLowerCase(),
      urlDeRetorno: "https://app.exemplo.test/sign-up",
    });
    expect(convite.token.length).toBeGreaterThanOrEqual(43);
    const tresDias = 3 * 86_400_000;
    expect(convite.expiraEm.getTime()).toBeGreaterThanOrEqual(antes + tresDias - 5_000);
    expect(convite.expiraEm.getTime()).toBeLessThanOrEqual(Date.now() + tresDias + 5_000);
    const [linha] = await t.consultar("select * from convites where id = $1", [convite.id]);
    expect(linha).toMatchObject({
      empresa_id: empresa,
      email: email.toLowerCase(),
      perfil: "vendedor",
      token: convite.token,
      criado_por_membro_id: admin.membroId,
      aceito_em: null,
      revogado_em: null,
    });
    const [auditoria] = await t.consultar(
      "select * from auditoria where acao = 'convite.criado' and entidade_id = $1",
      [String(convite.id)],
    );
    expect(auditoria).toMatchObject({ empresa_id: empresa, membro_id: admin.membroId, perfil: "administrador" });
    expect(JSON.stringify(auditoria)).not.toContain(email.toLowerCase());
    expect(JSON.stringify(auditoria)).not.toContain(convite.token);
  });

  it("criarConvite recusa e-mail inválido", async () => {
    for (const email of ["", "   ", "sem-arroba", "@exemplo.test", "a@"]) {
      await expect(
        amb.svc.criarConvite(adminB, { email, perfil: "vendedor" }, clerk.deps),
        email,
      ).rejects.toThrow("E-mail inválido");
    }
    await expect(
      amb.svc.criarConvite(adminB, { email: novoEmail("perfil"), perfil: "dono" as never }, clerk.deps),
    ).rejects.toThrow("Perfil inválido");
  });

  it("criarConvite respeita limite_usuarios contando membros ativos e convites pendentes", async () => {
    const empresa = await t.criarEmpresa(`limitada-${sequencia}`, { limiteUsuarios: 3 });
    const admin = await t.acessoDe(empresa, "administrador");
    await t.criarMembroDireto(empresa, "vendedor", false);
    await t.conviteDireto(empresa, novoEmail("vencido"), "vendedor", { expiraEm: new Date(Date.now() - 1000) });
    await t.conviteDireto(empresa, novoEmail("revogado"), "vendedor", { revogadoEm: new Date() });

    const x = novoEmail("x");
    const primeiro = await amb.svc.criarConvite(admin, { email: x, perfil: "vendedor" }, clerk.deps);
    await amb.svc.criarConvite(admin, { email: novoEmail("y"), perfil: "vendedor" }, clerk.deps);

    const pendentesAntes = await t.contar("select count(*) n from convites where empresa_id = $1", [empresa]);
    const erro = await amb.svc
      .criarConvite(admin, { email: novoEmail("z"), perfil: "vendedor" }, clerk.deps)
      .catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(amb.svc.LimiteDoPlano);
    expect((erro as InstanceType<Servico["LimiteDoPlano"]>).limite).toBe("usuarios");
    expect(await t.contar("select count(*) n from convites where empresa_id = $1", [empresa])).toBe(pendentesAntes);

    const substituto = await amb.svc.criarConvite(admin, { email: x, perfil: "gerador" }, clerk.deps);
    const deX = await t.consultar(
      "select id, perfil, revogado_em from convites where email = $1 order by id",
      [x],
    );
    expect(deX).toEqual([
      { id: primeiro.id, perfil: "vendedor", revogado_em: expect.any(Date) },
      { id: substituto.id, perfil: "gerador", revogado_em: null },
    ]);
  });

  it("criarConvite por vendedor é recusado pelo banco", async () => {
    const vendedor = await t.acessoDe(empresaB, "vendedor");
    const total = await t.contar("select count(*) n from convites");
    const convidadosAntes = clerk.chamadas.convidar.length;
    const erro = await amb.svc
      .criarConvite(vendedor, { email: novoEmail("intruso"), perfil: "administrador" }, clerk.deps)
      .catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(Error);
    expect((erro as { cause?: { code?: string } }).cause?.code).toBe("42501");
    expect(await t.contar("select count(*) n from convites")).toBe(total);
    expect(clerk.chamadas.convidar.length).toBe(convidadosAntes);
  });

  it("criarConvite devolve link nulo quando o Clerk falha, e o convite fica gravado", async () => {
    clerk.falharConvites(true);
    try {
      const convite = await amb.svc.criarConvite(
        adminB,
        { email: novoEmail("sem-link"), perfil: "vendedor" },
        clerk.deps,
      );
      expect(convite.link).toBeNull();
      expect(await t.contar("select count(*) n from convites where id = $1 and token = $2", [convite.id, convite.token])).toBe(1);
    } finally {
      clerk.falharConvites(false);
    }
  });

  it("revogarConvite encerra o convite, que deixa de criar vínculo", async () => {
    const email = novoEmail("revogada");
    const convite = await amb.svc.criarConvite(adminB, { email, perfil: "vendedor" }, clerk.deps);
    await amb.svc.revogarConvite(adminB, convite.id);

    const [linha] = await t.consultar("select revogado_em from convites where id = $1", [convite.id]);
    expect(linha.revogado_em).not.toBeNull();
    expect(
      await t.contar("select count(*) n from auditoria where acao = 'convite.revogado' and entidade_id = $1", [
        String(convite.id),
      ]),
    ).toBe(1);
    await expect(amb.svc.revogarConvite(adminB, convite.id)).rejects.toBeInstanceOf(amb.svc.ConviteNaoEncontrado);

    const id = novoId();
    clerk.pessoa(id, email);
    expect((await amb.svc.resolverUsuario(id, clerk.deps)).vinculos).toEqual([]);
  });

  it("revogarConvite não alcança convite de outra empresa nem aceita vendedor", async () => {
    const outra = await t.criarEmpresa(`alheia-${sequencia}`);
    const alheio = await t.conviteDireto(outra, novoEmail("alheio"), "vendedor");
    await expect(amb.svc.revogarConvite(adminB, alheio)).rejects.toBeInstanceOf(amb.svc.ConviteNaoEncontrado);

    const proprio = await t.conviteDireto(empresaB, novoEmail("proprio"), "vendedor");
    const vendedor = await t.acessoDe(empresaB, "vendedor");
    await expect(amb.svc.revogarConvite(vendedor, proprio)).rejects.toBeInstanceOf(amb.svc.ConviteNaoEncontrado);

    const linhas = await t.consultar("select revogado_em from convites where id = any($1)", [[alheio, proprio]]);
    expect(linhas.every((l) => l.revogado_em === null)).toBe(true);
  });
  it("administrador não consegue convidar e-mail que já é membro, ativo ou inativo", async () => {
    const ativo = await t.criarMembroDireto(empresaB, "vendedor");
    const inativo = await t.criarMembroDireto(empresaB, "administrador", false);
    const total = await t.contar("select count(*) n from convites");
    for (const email of [ativo.email, inativo.email.toUpperCase()]) {
      const erro = await amb.svc
        .criarConvite(adminB, { email, perfil: "administrador" }, clerk.deps)
        .catch((e: unknown) => e);
      expect(erro).toBeInstanceOf(amb.svc.JaEMembro);
      expect((erro as Error).message).not.toContain("@");
    }
    expect(await t.contar("select count(*) n from convites")).toBe(total);
    const [linha] = await t.consultar("select ativo, perfil from membros where id = $1", [inativo.membroId]);
    expect(linha).toEqual({ ativo: false, perfil: "administrador" });

    const outra = await t.criarEmpresa(`outra-membro-${sequencia}`);
    const adminOutra = await t.acessoDe(outra, "administrador");
    await expect(
      amb.svc.criarConvite(adminOutra, { email: ativo.email, perfil: "vendedor" }, clerk.deps),
    ).resolves.toMatchObject({ id: expect.any(Number) });
  });

  it("membro desativado não volta por convite pendente criado antes da desativação", async () => {
    const email = novoEmail("desligado");
    await t.conviteDireto(empresaB, email, "vendedor");
    const id = novoId();
    clerk.pessoa(id, email);
    const antes = await amb.svc.resolverUsuario(id, clerk.deps);
    const membroId = antes.vinculos[0].membroId;

    const plantado = await t.conviteDireto(empresaB, email, "administrador");
    await t.consultar("update membros set ativo = false where id = $1", [membroId]);
    const depois = await amb.svc.resolverUsuario(id, clerk.deps);

    expect(depois.vinculos).toEqual([]);
    const [membro] = await t.consultar("select ativo, perfil from membros where id = $1", [membroId]);
    expect(membro).toEqual({ ativo: false, perfil: "vendedor" });
    const [convite] = await t.consultar("select aceito_em from convites where id = $1", [plantado]);
    expect(convite.aceito_em).not.toBeNull();
    expect(await t.auditorias("membro.alterado", antes.id)).toBe(0);
    expect(await t.auditorias("convite.descartado", antes.id)).toBe(1);
    expect(await t.auditorias("convite.aceito", antes.id)).toBe(1);
    const total = await t.contar("select count(*) n from auditoria");
    await amb.svc.resolverUsuario(id, clerk.deps);
    expect(await t.contar("select count(*) n from auditoria")).toBe(total);
  });

  it("convite para quem já é membro ativo não muda o perfil", async () => {
    const email = novoEmail("ja-membro");
    await t.conviteDireto(empresaB, email, "cliente");
    const id = novoId();
    clerk.pessoa(id, email);
    const antes = await amb.svc.resolverUsuario(id, clerk.deps);

    const plantado = await t.conviteDireto(empresaB, email, "administrador");
    const depois = await amb.svc.resolverUsuario(id, clerk.deps);

    expect(depois.vinculos).toEqual(antes.vinculos);
    expect(depois.vinculos[0].perfil).toBe("cliente");
    const [convite] = await t.consultar("select aceito_em from convites where id = $1", [plantado]);
    expect(convite.aceito_em).not.toBeNull();
    expect(await t.auditorias("membro.alterado", antes.id)).toBe(0);
    expect(await t.auditorias("convite.descartado", antes.id)).toBe(1);
  });

  it("super administrador cujo e-mail no Clerk deixou de ser verificado perde o super administrador quando o Clerk é consultado", async () => {
    const id = novoId();
    clerk.pessoa(id, "rebaixavel@exemplo.test");
    const antes = await amb.svc.resolverUsuario(id, clerk.deps);
    expect(antes.superAdmin).toBe(true);

    clerk.pessoa(id, "rebaixavel@exemplo.test", false);
    await t.conviteDireto(empresaB, "rebaixavel@exemplo.test", "vendedor");
    const buscas = clerk.chamadas.buscar;
    const depois = await amb.svc.resolverUsuario(id, clerk.deps);

    expect(clerk.chamadas.buscar).toBe(buscas + 1);
    expect(depois.superAdmin).toBe(false);
    expect(depois.vinculos).toEqual([expect.objectContaining({ empresaId: pyxId, perfil: "administrador" })]);
    const alterados = await t.consultar(
      "select antes, depois from auditoria where acao = 'usuario.alterado' and usuario_id = $1",
      [antes.id],
    );
    expect(alterados).toEqual([{ antes: { superAdmin: true }, depois: { superAdmin: false } }]);
  });

  it("e-mail não verificado no Clerk não substitui o e-mail guardado", async () => {
    const email = novoEmail("guardado");
    await t.conviteDireto(empresaB, email, "vendedor");
    const id = novoId();
    clerk.pessoa(id, email);
    const antes = await amb.svc.resolverUsuario(id, clerk.deps);

    const outra = await t.criarEmpresa(`gatilho-${sequencia}`);
    await t.conviteDireto(outra, email, "vendedor");
    clerk.pessoa(id, novoEmail("trocado"), false);
    const depois = await amb.svc.resolverUsuario(id, clerk.deps);

    expect(depois.email).toBe(email);
    const [linha] = await t.consultar("select email from usuarios where id = $1", [antes.id]);
    expect(linha.email).toBe(email);
    expect(await t.auditorias("usuario.alterado", antes.id)).toBe(0);

    const novoBemFormado = novoId();
    clerk.pessoa(novoBemFormado, " Sem.Verificar@Exemplo.test ", false);
    expect((await amb.svc.resolverUsuario(novoBemFormado, clerk.deps)).email).toBe("sem.verificar@exemplo.test");
    const novoMalFormado = novoId();
    clerk.pessoa(novoMalFormado, "nao-e-email", false);
    expect((await amb.svc.resolverUsuario(novoMalFormado, clerk.deps)).email).toBe("");
  });

  it("e-mail vazio nunca casa com convite nem com a lista de super administradores", async () => {
    const vazio = await t.conviteDireto(empresaB, "", "administrador");
    for (const verificado of [true, false]) {
      const id = novoId();
      clerk.pessoa(id, "   ", verificado);
      const usuario = await amb.svc.resolverUsuario(id, clerk.deps);
      expect(usuario).toMatchObject({ email: "", superAdmin: false, vinculos: [] });
      const buscas = clerk.chamadas.buscar;
      expect((await amb.svc.resolverUsuario(id, clerk.deps)).vinculos).toEqual([]);
      expect(clerk.chamadas.buscar).toBe(buscas);
    }
    const [convite] = await t.consultar("select aceito_em from convites where id = $1", [vazio]);
    expect(convite.aceito_em).toBeNull();
    await t.consultar("update convites set revogado_em = now() where id = $1", [vazio]);
    await expect(
      amb.svc.criarConvite(adminB, { email: "  ", perfil: "vendedor" }, clerk.deps),
    ).rejects.toThrow("E-mail inválido");
  });

  it("criarConvite e revogarConvite de administrador somente leitura são recusados pelo banco", async () => {
    const leitura = await t.acessoDe(empresaB, "administrador", true);
    const total = await t.contar("select count(*) n from convites");
    const erro = await amb.svc
      .criarConvite(leitura, { email: novoEmail("leitura"), perfil: "vendedor" }, clerk.deps)
      .catch((e: unknown) => e);
    expect((erro as { cause?: { code?: string } }).cause?.code).toBe("42501");
    expect(await t.contar("select count(*) n from convites")).toBe(total);

    const pendente = await t.conviteDireto(empresaB, novoEmail("pendente"), "vendedor");
    await expect(amb.svc.revogarConvite(leitura, pendente)).rejects.toBeInstanceOf(amb.svc.ConviteNaoEncontrado);
    const [linha] = await t.consultar("select revogado_em from convites where id = $1", [pendente]);
    expect(linha.revogado_em).toBeNull();
  });

  it("criarConvite simultâneos no limite deixam passar só um", async () => {
    const empresa = await t.criarEmpresa(`corrida-${sequencia}`, { limiteUsuarios: 2 });
    const admin = await t.acessoDe(empresa, "administrador");
    const resultados = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        amb.svc.criarConvite(admin, { email: novoEmail("corrida"), perfil: "vendedor" }, clerk.deps),
      ),
    );
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const recusados = resultados.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(recusados).toHaveLength(4);
    expect(recusados.every((r) => r.reason instanceof amb.svc.LimiteDoPlano)).toBe(true);
    expect(await t.contar("select count(*) n from convites where empresa_id = $1", [empresa])).toBe(1);
  });

  it("Clerk fora do ar não derruba quem já tem acesso, mas barra quem é novo", async () => {
    const email = novoEmail("resiliente");
    await t.conviteDireto(empresaB, email, "vendedor");
    const id = novoId();
    clerk.pessoa(id, email);
    const antes = await amb.svc.resolverUsuario(id, clerk.deps);

    const outra = await t.criarEmpresa(`fora-do-ar-${sequencia}`);
    const pendente = await t.conviteDireto(outra, email, "vendedor");
    const novo = novoId();
    clerk.pessoa(novo, novoEmail("novo"));
    clerk.falharBuscas(true);
    try {
      const buscas = clerk.chamadas.buscar;
      expect(await amb.svc.resolverUsuario(id, clerk.deps)).toEqual(antes);
      expect(clerk.chamadas.buscar).toBe(buscas + 1);
      await expect(amb.svc.resolverUsuario(novo, clerk.deps)).rejects.toThrow("Clerk fora do ar");
    } finally {
      clerk.falharBuscas(false);
    }
    const [convite] = await t.consultar("select aceito_em from convites where id = $1", [pendente]);
    expect(convite.aceito_em).toBeNull();
    expect(await t.contar("select count(*) n from usuarios where clerk_user_id = $1", [novo])).toBe(0);
  });
});

describe("identidade sem EMPRESA_PADRAO_SLUG", () => {
  let amb: Ambiente;
  const t = ferramentas(() => amb);
  const clerk = criarClerk();

  beforeAll(async () => {
    amb = await carregar({
      SUPER_ADMIN_EMAILS: "dono@exemplo.test",
      EMPRESA_PADRAO_SLUG: "",
      APP_URL: "https://app.exemplo.test",
    });
  });

  afterAll(async () => {
    await amb.encerrar();
  });

  it("com uma só empresa, o super administrador vira administrador dela", async () => {
    const [unica] = await t.consultar("select id from empresas");
    expect(await amb.bd.plataforma((tx) => amb.svc.empresaPadraoId(tx))).toBe(unica.id);

    const id = novoId();
    clerk.pessoa(id, "dono@exemplo.test");
    const usuario = await amb.svc.resolverUsuario(id, clerk.deps);
    expect(usuario.superAdmin).toBe(true);
    expect(usuario.vinculos).toEqual([
      expect.objectContaining({ empresaId: unica.id, perfil: "administrador" }),
    ]);
  });

  it("com várias empresas, o super administrador não ganha vínculo", async () => {
    await t.criarEmpresa("mais-uma");
    expect(await amb.bd.plataforma((tx) => amb.svc.empresaPadraoId(tx))).toBeNull();

    const id = novoId();
    clerk.pessoa(id, "dono@exemplo.test");
    const usuario = await amb.svc.resolverUsuario(id, clerk.deps);
    expect(usuario.superAdmin).toBe(true);
    expect(usuario.vinculos).toEqual([]);
    expect(await t.auditorias("membro.criado", usuario.id)).toBe(0);
  });

});

describe("identidade quando SUPER_ADMIN_EMAILS muda", () => {
  let amb: Ambiente;
  const t = ferramentas(() => amb);
  const clerk = criarClerk();
  const chefe = novoId();
  const vice = novoId();
  let pyxId: number;

  const alteracoes = (usuarioId: number) =>
    t.consultar(
      "select perfil, empresa_id, membro_id, antes, depois from auditoria where acao = 'usuario.alterado' and usuario_id = $1",
      [usuarioId],
    );

  beforeAll(async () => {
    amb = await carregar({
      SUPER_ADMIN_EMAILS: "chefe@exemplo.test,vice@exemplo.test",
      EMPRESA_PADRAO_SLUG: "pyx",
      APP_URL: "https://app.exemplo.test",
    });
    pyxId = (await t.consultar("select id from empresas where slug = 'pyx'"))[0].id;
    await t.criarEmpresa("outra-empresa");
    clerk.pessoa(chefe, "chefe@exemplo.test");
    clerk.pessoa(vice, "vice@exemplo.test");
    expect((await amb.svc.resolverUsuario(chefe, clerk.deps)).superAdmin).toBe(true);
    expect((await amb.svc.resolverUsuario(vice, clerk.deps)).superAdmin).toBe(true);
  });

  afterAll(async () => {
    await amb.encerrar();
  });

  it("e-mail retirado de SUPER_ADMIN_EMAILS perde o super administrador no acesso seguinte, mantém o vínculo e audita uma vez", async () => {
    await amb.recarregar({ SUPER_ADMIN_EMAILS: "vice@exemplo.test" });
    const buscas = clerk.chamadas.buscar;

    const rebaixado = await amb.svc.resolverUsuario(chefe, clerk.deps);
    expect(rebaixado.superAdmin).toBe(false);
    expect(rebaixado.vinculos).toEqual([
      expect.objectContaining({ empresaId: pyxId, perfil: "administrador" }),
    ]);
    expect(clerk.chamadas.buscar).toBe(buscas);
    const [linha] = await t.consultar("select super_admin from usuarios where id = $1", [rebaixado.id]);
    expect(linha.super_admin).toBe(false);
    expect(await alteracoes(rebaixado.id)).toEqual([
      {
        perfil: "sistema",
        empresa_id: null,
        membro_id: null,
        antes: { superAdmin: true },
        depois: { superAdmin: false },
      },
    ]);

    const total = await t.contar("select count(*) n from auditoria");
    const denovo = await amb.svc.resolverUsuario(chefe, clerk.deps);
    expect(denovo).toEqual(rebaixado);
    expect(await t.contar("select count(*) n from auditoria")).toBe(total);
    expect((await amb.svc.resolverUsuario(vice, clerk.deps)).superAdmin).toBe(true);
  });

  it("lista vazia rebaixa todos os super administradores no acesso seguinte de cada um", async () => {
    const outro = novoId();
    clerk.pessoa(outro, "vice@exemplo.test");
    const outroId = (await amb.svc.resolverUsuario(outro, clerk.deps)).id;

    await amb.recarregar({ SUPER_ADMIN_EMAILS: "" });
    for (const id of [vice, outro]) {
      const usuario = await amb.svc.resolverUsuario(id, clerk.deps);
      expect(usuario.superAdmin).toBe(false);
      expect(usuario.vinculos).toEqual([
        expect.objectContaining({ empresaId: pyxId, perfil: "administrador" }),
      ]);
      await amb.svc.resolverUsuario(id, clerk.deps);
      expect(await alteracoes(usuario.id)).toHaveLength(1);
    }
    expect(outroId).toBeGreaterThan(0);
    expect(await t.contar("select count(*) n from usuarios where super_admin")).toBe(0);
  });
});

describe("identidade com EMPRESA_PADRAO_SLUG inexistente", () => {
  let amb: Ambiente;

  beforeAll(async () => {
    amb = await carregar({ SUPER_ADMIN_EMAILS: "", EMPRESA_PADRAO_SLUG: "nao-existe" });
  });

  afterAll(async () => {
    await amb.encerrar();
  });

  it("empresaPadraoId devolve null em vez de cair em outra empresa", async () => {
    expect(await amb.bd.plataforma((tx) => amb.svc.empresaPadraoId(tx))).toBeNull();
  });
});
