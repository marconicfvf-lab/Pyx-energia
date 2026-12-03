import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { gerarCnpj, gerarCpf, semear } from "../scripts/semear";
import { criarBancoDeTeste, type BancoDeTeste } from "./banco";

let b: BancoDeTeste;

beforeEach(async () => {
  b = await criarBancoDeTeste();
});

afterEach(async () => {
  await b.destruir();
});

const TABELAS = [
  "planos",
  "empresas",
  "usuarios",
  "membros",
  "distribuidoras",
  "entidades_faturadoras",
  "geradores",
  "usinas",
  "leads",
  "activities",
  "follow_up_tasks",
  "conversations",
  "messages",
  "lead_documents",
  "avisos",
  "clientes",
  "unidades_consumidoras",
] as const;

async function contagens(): Promise<Record<string, number>> {
  const resultado: Record<string, number> = {};
  for (const tabela of TABELAS) {
    resultado[tabela] = (await b.sql.query(`select count(*)::int as n from ${tabela}`)).rows[0].n;
  }
  return resultado;
}

async function numero(consulta: string, parametros: unknown[] = []): Promise<number> {
  return (await b.sql.query(consulta, parametros)).rows[0].n;
}

const PERMITIR = { permitir: "1" };

describe("semear: trava de segurança", () => {
  it("recusa sem PERMITIR_DADOS_DE_EXEMPLO=1 e não grava nada", async () => {
    const antes = await contagens();
    await expect(semear(b.url, {})).rejects.toThrow(/PERMITIR_DADOS_DE_EXEMPLO/);
    await expect(semear(b.url, { permitir: "0" })).rejects.toThrow(/PERMITIR_DADOS_DE_EXEMPLO/);
    expect(await contagens()).toEqual(antes);
  });

  it("recusa num banco com lead que não é de exemplo e não grava nada", async () => {
    await b.sql.query("insert into leads (name, phone, source) values ('Lead real', '5581911110000', 'calculator')");
    const antes = await contagens();
    await expect(semear(b.url, PERMITIR)).rejects.toThrow(/dados reais|não é de exemplo/);
    expect(await contagens()).toEqual(antes);
  });

  it("recusa num banco com empresas e usuários, mas nenhum lead, e não grava nada", async () => {
    const empresa = (
      await b.sql.query(
        `insert into empresas (nome, slug, plano_id, marca, configuracoes)
         select 'Empresa Real', 'empresa-real', plano_id, marca, configuracoes from empresas where slug = 'pyx' returning id`,
      )
    ).rows[0].id;
    const usuario = (
      await b.sql.query(
        "insert into usuarios (clerk_user_id, email, nome) values ('user_2abcREAL', 'pessoa@empresa.test', 'Pessoa Real') returning id",
      )
    ).rows[0].id;
    await b.sql.query("insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, 'administrador')", [
      empresa,
      usuario,
    ]);
    const antes = await contagens();
    await expect(semear(b.url, PERMITIR)).rejects.toThrow(/usuário.*não é de desenvolvimento.*Nada foi gravado/s);
    expect(await contagens()).toEqual(antes);
  });

  it("recusa num banco com outra empresa além das de exemplo e não grava nada", async () => {
    await b.sql.query(
      `insert into empresas (nome, slug, plano_id, marca, configuracoes)
       select 'Empresa Real', 'empresa-real', plano_id, marca, configuracoes from empresas where slug = 'pyx'`,
    );
    const antes = await contagens();
    await expect(semear(b.url, PERMITIR)).rejects.toThrow(/empresa-real/);
    expect(await contagens()).toEqual(antes);
  });

  it("recusa num banco com gerador que não é de exemplo e não grava nada", async () => {
    await b.sql.query(
      `insert into geradores (empresa_id, nome, cnpj, margem_padrao, piso_spread_padrao)
       values ((select id from empresas where slug = 'pyx'), 'Gerador Real', $1, 30, 3)`,
      [gerarCnpj(999)],
    );
    const antes = await contagens();
    await expect(semear(b.url, PERMITIR)).rejects.toThrow(/gerador.*não é de exemplo/);
    expect(await contagens()).toEqual(antes);
  });

  it("recusa num banco com cliente que não é de exemplo e não grava nada", async () => {
    await b.sql.query(
      `insert into clientes (empresa_id, tipo_pessoa, nome, cpf_cnpj, entidade_faturadora_id)
       select e.id, 'fisica', 'Cliente Real', $1, f.id
         from empresas e join entidades_faturadoras f on f.empresa_id = e.id where e.slug = 'pyx'`,
      [gerarCpf(999)],
    );
    const antes = await contagens();
    await expect(semear(b.url, PERMITIR)).rejects.toThrow(/cliente.*não é de exemplo/);
    expect(await contagens()).toEqual(antes);
  });

  it("recusa quando a empresa PYX tem um plano que não é o inicial nem o de exemplo", async () => {
    await b.sql.query(
      `with p as (insert into planos (nome, limite_clientes) values ('Profissional', 500) returning id)
       update empresas set plano_id = (select id from p) where slug = 'pyx'`,
    );
    const antes = await contagens();
    await expect(semear(b.url, PERMITIR)).rejects.toThrow(/Profissional/);
    expect(await contagens()).toEqual(antes);
  });

  it("continua aceitando rodar de novo sobre um banco já semeado (com --muitos também)", async () => {
    await semear(b.url, PERMITIR);
    await expect(semear(b.url, PERMITIR)).resolves.toBeDefined();
    await expect(semear(b.url, { ...PERMITIR, muitos: true })).resolves.toBeDefined();
    await expect(semear(b.url, PERMITIR)).resolves.toBeDefined();
  });
});

describe("semear: conteúdo padrão", () => {
  it("cria as duas empresas, 24 leads na PYX em todas as etapas e 5 clientes", async () => {
    await semear(b.url, PERMITIR);

    const empresas = (await b.sql.query("select slug from empresas order by slug")).rows.map((r) => r.slug);
    expect(empresas).toEqual(["demonstracao", "pyx"]);

    expect(
      await numero("select count(*)::int as n from leads l join empresas e on e.id = l.empresa_id where e.slug = 'pyx'"),
    ).toBe(24);
    const etapas = (
      await b.sql.query(
        `select etapa, count(*)::int as n from leads l join empresas e on e.id = l.empresa_id
          where e.slug = 'pyx' group by etapa`,
      )
    ).rows;
    expect(etapas.map((r) => r.etapa).sort()).toEqual(
      ["assinatura", "cliente_ativo", "fatura_recebida", "novo_lead", "perdido", "proposta_enviada"],
    );
    expect(await numero("select count(*)::int as n from leads where source <> 'exemplo'")).toBe(0);
    // O gatilho mantém o stage antigo coerente com a etapa.
    expect(await numero("select count(*)::int as n from leads where stage <> app.stage_de_etapa(etapa)")).toBe(0);

    expect(
      await numero("select count(*)::int as n from clientes c join empresas e on e.id = c.empresa_id where e.slug = 'pyx'"),
    ).toBe(5);
  });

  it("deixa 5 leads parados, 4 sem responsável e os avisos, notas, tarefas e a conversa", async () => {
    await semear(b.url, PERMITIR);
    const pyx = "(select id from empresas where slug = 'pyx')";

    // Parado: etapa aberta e sem movimento há mais dias do que a empresa tolera (3).
    expect(
      await numero(
        `select count(*)::int as n from leads
          where empresa_id = ${pyx} and etapa not in ('cliente_ativo', 'perdido')
            and ultima_movimentacao_em < now() - interval '3 days'`,
      ),
    ).toBe(5);
    expect(
      await numero(`select count(*)::int as n from leads where empresa_id = ${pyx} and responsavel_membro_id is null`),
    ).toBe(4);
    expect(await numero(`select count(*)::int as n from avisos where empresa_id = ${pyx}`)).toBe(2);
    expect(await numero(`select count(*)::int as n from activities where empresa_id = ${pyx}`)).toBeGreaterThan(0);
    expect(await numero(`select count(*)::int as n from follow_up_tasks where empresa_id = ${pyx}`)).toBeGreaterThan(0);
    expect(await numero(`select count(*)::int as n from conversations where empresa_id = ${pyx}`)).toBe(1);
    expect(await numero(`select count(*)::int as n from messages where empresa_id = ${pyx}`)).toBeGreaterThan(0);
  });

  it("cria os geradores com margem e piso, duas usinas por gerador e unidades dos clientes", async () => {
    await semear(b.url, PERMITIR);
    const geradores = (
      await b.sql.query(
        `select g.nome, g.margem_padrao::float as margem, g.piso_spread_padrao::float as piso,
                (select count(*)::int from usinas u where u.gerador_id = g.id) as usinas
           from geradores g join empresas e on e.id = g.empresa_id where e.slug = 'pyx' order by g.nome`,
      )
    ).rows;
    expect(geradores).toEqual([
      { nome: "Altis", margem: 40, piso: 5, usinas: 2 },
      { nome: "Conecta", margem: 30, piso: 3, usinas: 2 },
      { nome: "Joa", margem: 30, piso: 3, usinas: 2 },
    ]);
    expect(await numero("select count(*)::int as n from unidades_consumidoras")).toBeGreaterThanOrEqual(5);
    expect(
      await numero("select count(*)::int as n from clientes c where not exists (select 1 from unidades_consumidoras u where u.cliente_id = c.id)"),
    ).toBe(0);
  });

  it("usa só dados fictícios: e-mails em exemplo.test, telefones e documentos válidos gerados", async () => {
    await semear(b.url, PERMITIR);
    expect(await numero("select count(*)::int as n from usuarios where email not like '%@exemplo.test'")).toBe(0);
    expect(
      await numero("select count(*)::int as n from clientes where email is not null and email not like '%@exemplo.test'"),
    ).toBe(0);
    // DDD 20 não existe no Brasil: o número não pode ser de ninguém. Vale para leads, clientes,
    // contatos de geradores e a conversa de exemplo.
    expect(await numero("select count(*)::int as n from leads where phone !~ '^552099999[0-9]{4}$'")).toBe(0);
    expect(await numero("select count(*)::int as n from clientes where telefone !~ '^552099999[0-9]{4}$'")).toBe(0);
    expect(
      await numero("select count(*)::int as n from geradores where contato_telefone !~ '^552099999[0-9]{4}$'"),
    ).toBe(0);
    expect(await numero("select count(*)::int as n from conversations where contact_key !~ '^552099999[0-9]{4}$'")).toBe(0);
    const documentos = (await b.sql.query("select cpf_cnpj from clientes")).rows.map((r) => r.cpf_cnpj as string);
    expect(documentos).toHaveLength(6); // 5 da PYX e 1 da Demonstração
    for (const documento of documentos) expect(documentoValido(documento)).toBe(true);
  });

  it("dá à PYX um plano de 5 clientes (no limite) e à Demonstração um plano sem limites", async () => {
    await semear(b.url, PERMITIR);
    const planos = (
      await b.sql.query(
        `select e.slug, p.limite_clientes, p.limite_usuarios
           from empresas e join planos p on p.id = e.plano_id`,
      )
    ).rows;
    const pyx = planos.find((r) => r.slug === "pyx");
    const demo = planos.find((r) => r.slug === "demonstracao");
    expect(pyx.limite_clientes).toBe(5);
    expect(pyx.limite_usuarios).toBeGreaterThanOrEqual(6);
    expect(demo.limite_clientes).toBeNull();
    expect(demo.limite_usuarios).toBeNull();
    const uso = (await b.sql.query("select * from app.uso_da_empresa((select id from empresas where slug = 'pyx'))")).rows[0];
    expect(uso.clientes).toBe(5);
  });

  it("dá à Demonstração outra marca (uma cor clara, primária não verde), sem canal de WhatsApp, e dados próprios", async () => {
    await semear(b.url, PERMITIR);
    const marcas = Object.fromEntries(
      (await b.sql.query("select slug, marca from empresas")).rows.map((r) => [r.slug, r.marca]),
    );
    expect(marcas.demonstracao.corDestaque).toBe("#FFF3B0");
    expect(marcas.demonstracao.corFundo).toBe("#FFFFFF");
    expect(marcas.demonstracao.corPrimaria).not.toBe(marcas.pyx.corPrimaria);
    expect(marcas.demonstracao.nomeExibicao).toBe("Demonstração");
    expect(
      await numero(
        "select count(*)::int as n from leads l join empresas e on e.id = l.empresa_id where e.slug = 'demonstracao'",
      ),
    ).toBeGreaterThan(0);
    expect(
      await numero(
        "select count(*)::int as n from geradores g join empresas e on e.id = g.empresa_id where e.slug = 'demonstracao'",
      ),
    ).toBeGreaterThan(0);
  });
});

describe("semear: usuários de desenvolvimento", () => {
  it("cria os sete usuários com o e-mail que o Clerk falso devolve e os vínculos certos", async () => {
    await semear(b.url, PERMITIR);
    const linhas = (
      await b.sql.query(
        `select u.clerk_user_id, u.email, u.super_admin,
                coalesce(json_agg(json_build_object('empresa', e.slug, 'perfil', m.perfil, 'ativo', m.ativo)
                  order by e.slug) filter (where m.id is not null), '[]') as vinculos
           from usuarios u
           left join membros m on m.usuario_id = u.id
           left join empresas e on e.id = m.empresa_id
          group by u.id order by u.clerk_user_id`,
      )
    ).rows;
    const por: Record<string, any> = Object.fromEntries(linhas.map((r) => [r.clerk_user_id, r]));
    expect(Object.keys(por).sort()).toEqual([
      "dev_admin",
      "dev_duas_empresas",
      "dev_gerador",
      "dev_sem_vinculo",
      "dev_super",
      "dev_vendedor1",
      "dev_vendedor2",
    ]);
    for (const [id, linha] of Object.entries(por)) {
      expect(linha.email).toBe(`${id.toLowerCase().replace(/[^a-z0-9]/g, "")}@exemplo.test`);
    }
    expect(por.dev_admin.vinculos).toEqual([{ empresa: "pyx", perfil: "administrador", ativo: true }]);
    expect(por.dev_vendedor1.vinculos).toEqual([{ empresa: "pyx", perfil: "vendedor", ativo: true }]);
    expect(por.dev_vendedor2.vinculos).toEqual([{ empresa: "pyx", perfil: "vendedor", ativo: true }]);
    expect(por.dev_gerador.vinculos).toEqual([{ empresa: "pyx", perfil: "gerador", ativo: true }]);
    expect(por.dev_sem_vinculo.vinculos).toEqual([]);
    expect(por.dev_duas_empresas.vinculos).toEqual([
      { empresa: "demonstracao", perfil: "administrador", ativo: true },
      { empresa: "pyx", perfil: "administrador", ativo: true },
    ]);
    expect(por.dev_super.super_admin).toBe(true);
    expect(por.dev_super.vinculos).toEqual([{ empresa: "pyx", perfil: "administrador", ativo: true }]);
  });

  it("deixa leads do vendedor1 e do vendedor2 em carteiras diferentes", async () => {
    await semear(b.url, PERMITIR);
    const carteiras = (
      await b.sql.query(
        `select u.clerk_user_id, count(*)::int as n
           from leads l join membros m on m.id = l.responsavel_membro_id
           join usuarios u on u.id = m.usuario_id
          group by u.clerk_user_id`,
      )
    ).rows;
    const ids = carteiras.map((r) => r.clerk_user_id);
    expect(ids).toContain("dev_vendedor1");
    expect(ids).toContain("dev_vendedor2");
  });
});

describe("semear: idempotência", () => {
  it("rodar duas vezes não duplica nada", async () => {
    await semear(b.url, PERMITIR);
    const primeira = await contagens();
    await semear(b.url, PERMITIR);
    expect(await contagens()).toEqual(primeira);
  });
});

describe("semear --muitos", () => {
  it("acrescenta 300 leads de exemplo na PYX, com nomes longos, e repetir não duplica", async () => {
    await semear(b.url, PERMITIR);
    const padrao = await contagens();

    await semear(b.url, { ...PERMITIR, muitos: true });
    const comMuitos = await contagens();
    expect(comMuitos.leads).toBe(padrao.leads + 300);
    expect(await numero("select count(*)::int as n from leads where source <> 'exemplo'")).toBe(0);
    expect(await numero("select count(*)::int as n from leads where length(name) >= 40")).toBeGreaterThan(0);
    const etapas = (await b.sql.query("select distinct etapa from leads")).rows.length;
    expect(etapas).toBe(6);

    await semear(b.url, { ...PERMITIR, muitos: true });
    expect(await contagens()).toEqual(comMuitos);
  });

  it("não cria os 300 leads sem a opção", async () => {
    await semear(b.url, PERMITIR);
    expect(await numero("select count(*)::int as n from leads")).toBeLessThan(100);
  });
});

/** Confere os dois dígitos verificadores de um CPF (11) ou CNPJ (14). */
function documentoValido(documento: string): boolean {
  const digitos = [...documento].map(Number);
  const dv = (base: number[], pesos: number[]) => {
    const resto = base.reduce((soma, d, i) => soma + d * pesos[i]!, 0) % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  if (digitos.length === 11) {
    const d1 = dv(digitos.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]);
    const d2 = dv(digitos.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
    return d1 === digitos[9] && d2 === digitos[10];
  }
  if (digitos.length === 14) {
    const d1 = dv(digitos.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    const d2 = dv(digitos.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    return d1 === digitos[12] && d2 === digitos[13];
  }
  return false;
}
