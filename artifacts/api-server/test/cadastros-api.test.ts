import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarEmpresa, iniciarApp, vincularUsuario, type AppDeTeste } from "./apoio";
import { gerarCnpj, gerarCpf } from "./documentos-de-teste";

type Linha = Record<string, any>;

let app: AppDeTeste;
let empresa: number;
let outraEmpresa: number;
let empresaVencida: number;
let distribuidoraPe: number;
let distribuidoraSp: number;

const TEXTO_VALORES_INVALIDOS =
  "Margem e piso inválidos: o piso não pode ser negativo nem maior que a margem, a margem não pode passar de 100% e a margem da usina não pode passar da margem do gerador";

async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await app.banco.sql.query(sql, valores)).rows;
}

beforeAll(async () => {
  app = await iniciarApp({ variaveis: { EMPRESA_PADRAO_SLUG: "pyx" } });
  empresa = await criarEmpresa(app.banco, "cadastros");
  outraEmpresa = await criarEmpresa(app.banco, "cadastros-outra");
  empresaVencida = await criarEmpresa(app.banco, "cadastros-vencida", { assinaturaVenceEm: new Date("2020-01-01T00:00:00Z") });
  await vincularUsuario(app.banco, "admin_cad", empresa, "administrador");
  await vincularUsuario(app.banco, "vendedor_cad", empresa, "vendedor");
  await vincularUsuario(app.banco, "gerador_cad", empresa, "gerador");
  await vincularUsuario(app.banco, "cliente_cad", empresa, "cliente");
  await vincularUsuario(app.banco, "admin_outra_cad", outraEmpresa, "administrador");
  await vincularUsuario(app.banco, "admin_vencida_cad", empresaVencida, "administrador");
  [{ id: distribuidoraPe }] = await consultar("select id from distribuidoras where nome = 'Neoenergia Pernambuco'");
  [{ id: distribuidoraSp }] = await consultar("select id from distribuidoras where nome = 'CPFL Paulista'");
});

afterAll(async () => {
  await app.encerrar();
});

const admin = () => app.comoUsuario("admin_cad");
const outraAdmin = () => app.comoUsuario("admin_outra_cad");

let contadorDeCnpj = 0;
/** CNPJ válido e diferente a cada chamada, calculado pelo teste. */
function cnpjNovo(): string {
  contadorDeCnpj += 1;
  const base = String(10_000_000 + contadorDeCnpj).split("").map(Number);
  return gerarCnpj([...base, 0, 0, 0, 1]);
}

const novoGerador = (sobrescrever: Record<string, unknown> = {}) => ({
  nome: "Gerador Exemplo",
  margemPadrao: 30,
  pisoSpreadPadrao: 3,
  ...sobrescrever,
});

const novaUsina = (sobrescrever: Record<string, unknown> = {}) => ({
  nome: "Usina Exemplo",
  distribuidoraId: distribuidoraPe,
  uf: "PE",
  capacidadeKwp: 1000,
  geracaoPrevistaKwhMes: 120000,
  energiaLivreKwhMes: 100000,
  ...sobrescrever,
});

async function criarGerador(sobrescrever: Record<string, unknown> = {}, quem = admin()): Promise<Linha> {
  const res = await quem.post("/api/geradores").send(novoGerador(sobrescrever));
  expect({ status: res.status, corpo: res.body }).toMatchObject({ status: 201 });
  return res.body;
}

async function criarUsina(geradorId: number, sobrescrever: Record<string, unknown> = {}): Promise<Linha> {
  const res = await admin().post(`/api/geradores/${geradorId}/usinas`).send(novaUsina(sobrescrever));
  expect({ status: res.status, corpo: res.body }).toMatchObject({ status: 201 });
  return res.body;
}

async function auditoriaDe(acao: string, entidadeId: number): Promise<Linha[]> {
  return consultar("select perfil, usuario_id, membro_id, empresa_id, antes, depois from auditoria where acao = $1 and entidade_id = $2 order by id", [
    acao,
    String(entidadeId),
  ]);
}

describe("geradores", () => {
  it("criar com margem 30 e piso 3: 201, e a auditoria guarda margem e piso mas não o nome", async () => {
    const cnpj = cnpjNovo();
    const res = await admin().post("/api/geradores").send(novoGerador({ nome: "Gerador Sigiloso", cnpj, contatoEmail: "contato@exemplo.test" }));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      nome: "Gerador Sigiloso",
      cnpj,
      contatoEmail: "contato@exemplo.test",
      contatoNome: null,
      situacao: "ativo",
      margemPadrao: 30,
      pisoSpreadPadrao: 3,
    });
    const [registro, ...resto] = await auditoriaDe("gerador.criar", res.body.id);
    expect(resto).toHaveLength(0);
    expect(registro).toMatchObject({ perfil: "administrador", empresa_id: empresa, antes: null });
    expect(registro.depois).toMatchObject({ margemPadrao: 30, pisoSpreadPadrao: 3, nome: "informado" });
    const texto = JSON.stringify(registro);
    for (const proibido of ["Gerador Sigiloso", cnpj, "contato@exemplo.test"]) expect(texto).not.toContain(proibido);
  });

  it("PATCH da margem para 25: a auditoria traz antes 30 e depois 25, e o resto do gerador não muda", async () => {
    const gerador = await criarGerador({ nome: "Gerador Para Alterar", contatoNome: "Pessoa Exemplo" });

    const res = await admin().patch(`/api/geradores/${gerador.id}`).send({ margemPadrao: 25 });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: gerador.id, nome: "Gerador Para Alterar", contatoNome: "Pessoa Exemplo", margemPadrao: 25, pisoSpreadPadrao: 3 });
    const [registro] = await auditoriaDe("gerador.alterar", gerador.id);
    expect(registro.antes).toEqual({ margemPadrao: 30 });
    expect(registro.depois).toEqual({ margemPadrao: 25 });
  });

  it("PATCH muda só as chaves enviadas; contato aceita null; inativar fica na auditoria com valor", async () => {
    const gerador = await criarGerador({ contatoNome: "Pessoa Exemplo", contatoTelefone: "81999990000" });

    const res = await admin().patch(`/api/geradores/${gerador.id}`).send({ contatoNome: null, situacao: "inativo", nome: "Gerador Renomeado" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ nome: "Gerador Renomeado", contatoNome: null, contatoTelefone: "81999990000", situacao: "inativo", margemPadrao: 30 });
    const [registro] = await auditoriaDe("gerador.alterar", gerador.id);
    expect(registro.antes).toMatchObject({ situacao: "ativo", nome: "alterado", contatoNome: "alterado" });
    expect(registro.depois).toMatchObject({ situacao: "inativo", nome: "alterado", contatoNome: "alterado" });
    expect(JSON.stringify(registro)).not.toContain("Pessoa Exemplo");
  });

  it("margem 101, piso negativo e piso acima da margem: 400 valores_invalidos, sem criar nada", async () => {
    const [{ n: antes }] = await consultar("select count(*)::int as n from geradores where empresa_id = $1", [empresa]);
    const maus = [
      { margemPadrao: 101, pisoSpreadPadrao: 3 },
      { margemPadrao: 30, pisoSpreadPadrao: -1 },
      { margemPadrao: 30, pisoSpreadPadrao: 31 },
      { margemPadrao: 100000, pisoSpreadPadrao: 3 },
    ];
    for (const valores of maus) {
      const res = await admin().post("/api/geradores").send(novoGerador(valores));
      expect({ valores, status: res.status, erro: res.body.erro }).toEqual({ valores, status: 400, erro: "valores_invalidos" });
      expect(res.body.error).toBe(TEXTO_VALORES_INVALIDOS);
    }
    const [{ n: depois }] = await consultar("select count(*)::int as n from geradores where empresa_id = $1", [empresa]);
    expect(depois).toBe(antes);
  });

  it("PATCH com valores inválidos: 400 valores_invalidos, o gerador e a auditoria ficam como estavam", async () => {
    const gerador = await criarGerador();

    const acima = await admin().patch(`/api/geradores/${gerador.id}`).send({ margemPadrao: 101 });
    const pisoAcima = await admin().patch(`/api/geradores/${gerador.id}`).send({ pisoSpreadPadrao: 31 });

    for (const res of [acima, pisoAcima]) {
      expect(res.status).toBe(400);
      expect(res.body.erro).toBe("valores_invalidos");
    }
    const [linha] = await consultar("select margem_padrao::float as margem, piso_spread_padrao::float as piso from geradores where id = $1", [gerador.id]);
    expect(linha).toEqual({ margem: 30, piso: 3 });
    expect(await auditoriaDe("gerador.alterar", gerador.id)).toHaveLength(0);
  });

  it("Review Focus 4: baixar a margem do gerador abaixo do piso de uma usina é 400 e o gerador continua com 30", async () => {
    const gerador = await criarGerador({ margemPadrao: 30, pisoSpreadPadrao: 3 });
    await criarUsina(gerador.id, { pisoSpread: 20 });

    const res = await admin().patch(`/api/geradores/${gerador.id}`).send({ margemPadrao: 15 });

    expect(res.status).toBe(400);
    expect(res.body.erro).toBe("valores_invalidos");
    const lido = await admin().get(`/api/geradores/${gerador.id}`);
    expect(lido.body.margemPadrao).toBe(30);
    expect(await auditoriaDe("gerador.alterar", gerador.id)).toHaveLength(0);
  });

  it("CNPJ inválido: 400 documento_invalido; CPF não serve de CNPJ; CNPJ repetido: 409 documento_em_uso", async () => {
    const cnpj = cnpjNovo();
    const errado = cnpj.slice(0, -1) + String((Number(cnpj.at(-1)) + 1) % 10);
    const primeiro = await criarGerador({ cnpj });

    const invalido = await admin().post("/api/geradores").send(novoGerador({ cnpj: errado }));
    const cpf = await admin().post("/api/geradores").send(novoGerador({ cnpj: gerarCpf([1, 0, 0, 0, 0, 0, 0, 0, 1]) }));
    const repetido = await admin().post("/api/geradores").send(novoGerador({ nome: "Outro Gerador", cnpj }));
    const outro = await criarGerador({ nome: "Gerador Sem Conflito" });
    const repetidoNoPatch = await admin().patch(`/api/geradores/${outro.id}`).send({ cnpj });
    const invalidoNoPatch = await admin().patch(`/api/geradores/${outro.id}`).send({ cnpj: errado });

    for (const res of [invalido, cpf, invalidoNoPatch]) {
      expect(res.status).toBe(400);
      expect(res.body.erro).toBe("documento_invalido");
    }
    for (const res of [repetido, repetidoNoPatch]) {
      expect(res.status).toBe(409);
      expect(res.body.erro).toBe("documento_em_uso");
    }
    const [{ n }] = await consultar("select count(*)::int as n from geradores where cnpj = $1 and empresa_id = $2", [cnpj, empresa]);
    expect(n).toBe(1);
    expect(primeiro.cnpj).toBe(cnpj);
  });

  it("CNPJ pontuado é guardado só com dígitos; o mesmo CNPJ em outra empresa é permitido; PATCH com null limpa o CNPJ", async () => {
    const cnpj = cnpjNovo();
    const pontuado = `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`;

    const aqui = await criarGerador({ cnpj: pontuado });
    const la = await criarGerador({ cnpj: pontuado }, outraAdmin());
    const limpo = await admin().patch(`/api/geradores/${aqui.id}`).send({ cnpj: null });

    expect(aqui.cnpj).toBe(cnpj);
    expect(la.cnpj).toBe(cnpj);
    expect(limpo.status).toBe(200);
    expect(limpo.body.cnpj).toBeNull();
  });

  it("GET /geradores/{id} traz as usinas com margem e piso efetivos; a lista traz só os geradores", async () => {
    const gerador = await criarGerador({ margemPadrao: 40, pisoSpreadPadrao: 5 });
    const herdeira = await criarUsina(gerador.id, { nome: "Usina Herdeira" });
    const propria = await criarUsina(gerador.id, { nome: "Usina Própria", margemMaxima: 35, pisoSpread: 4 });

    const detalhe = await admin().get(`/api/geradores/${gerador.id}`);
    const lista = await admin().get("/api/geradores");

    expect(detalhe.status).toBe(200);
    expect(detalhe.body.id).toBe(gerador.id);
    const usinas = detalhe.body.usinas as Linha[];
    expect(usinas.map((u) => u.id)).toEqual([herdeira.id, propria.id]);
    expect(usinas[0]).toMatchObject({ margemMaxima: null, pisoSpread: null, margemEfetiva: 40, pisoEfetivo: 5 });
    expect(usinas[1]).toMatchObject({ margemMaxima: 35, pisoSpread: 4, margemEfetiva: 35, pisoEfetivo: 4 });
    expect(lista.status).toBe(200);
    const doLista = (lista.body as Linha[]).find((g) => g.id === gerador.id);
    expect(doLista).toBeDefined();
    expect(doLista).not.toHaveProperty("usinas");
  });

  it("corpo com chave desconhecida, vazio, sem campo obrigatório ou com e-mail ruim: 400 corpo_invalido", async () => {
    const gerador = await criarGerador();
    const maus = [
      novoGerador({ empresaId: 1 }),
      novoGerador({ id: 7 }),
      {},
      { nome: "Sem margem", pisoSpreadPadrao: 1 },
      novoGerador({ margemPadrao: "30" }),
      novoGerador({ nome: "A" }),
      novoGerador({ contatoEmail: "sem-arroba" }),
      novoGerador({ situacao: "apagado" }),
    ];
    for (const corpo of maus) {
      const res = await admin().post("/api/geradores").send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({ corpo, status: 400, erro: "corpo_invalido" });
    }
    for (const corpo of [{}, { empresaId: 1 }, { nome: "X", usinas: [] }, { margemPadrao: null }]) {
      const res = await admin().patch(`/api/geradores/${gerador.id}`).send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({ corpo, status: 400, erro: "corpo_invalido" });
    }
    const [linha] = await consultar("select margem_padrao::float as margem, nome from geradores where id = $1", [gerador.id]);
    expect(linha).toEqual({ margem: 30, nome: "Gerador Exemplo" });
  });

  it("gerador inexistente responde 404; id que não é número responde 400 corpo_invalido", async () => {
    const lido = await admin().get("/api/geradores/2147483647");
    const alterado = await admin().patch("/api/geradores/2147483647").send({ margemPadrao: 20 });
    const usina = await admin().post("/api/geradores/2147483647/usinas").send(novaUsina());
    const lixo = await admin().get("/api/geradores/abc");

    for (const res of [lido, alterado, usina]) {
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ erro: "nao_encontrado", error: "Não encontrado" });
    }
    expect(lixo.status).toBe(400);
    expect(lixo.body.erro).toBe("corpo_invalido");
  });
});

describe("usinas", () => {
  it("sem margem própria herda a do gerador 40/5; com margemMaxima 35 a efetiva é 35 e o piso segue o do gerador", async () => {
    const gerador = await criarGerador({ margemPadrao: 40, pisoSpreadPadrao: 5 });

    const herdada = await criarUsina(gerador.id);
    const propria = await criarUsina(gerador.id, { margemMaxima: 35 });

    expect(herdada).toMatchObject({ geradorId: gerador.id, margemMaxima: null, pisoSpread: null, margemEfetiva: 40, pisoEfetivo: 5, modalidade: "gd1", situacao: "ativo", capacidadeKwp: 1000 });
    expect(propria).toMatchObject({ margemMaxima: 35, pisoSpread: null, margemEfetiva: 35, pisoEfetivo: 5 });
  });

  it("criar deixa auditoria usina.criar com margem, UF e vínculos com valor, e o nome sem ele", async () => {
    const gerador = await criarGerador();

    const usina = await criarUsina(gerador.id, { nome: "Usina Sigilosa", margemMaxima: 25 });

    const [registro, ...resto] = await auditoriaDe("usina.criar", usina.id);
    expect(resto).toHaveLength(0);
    expect(registro).toMatchObject({ perfil: "administrador", empresa_id: empresa, antes: null });
    expect(registro.depois).toMatchObject({ geradorId: gerador.id, distribuidoraId: distribuidoraPe, uf: "PE", margemMaxima: 25, nome: "informado" });
    expect(JSON.stringify(registro)).not.toContain("Usina Sigilosa");
  });

  it("PATCH muda só o enviado; null devolve a herança; a auditoria guarda antes e depois", async () => {
    const gerador = await criarGerador({ margemPadrao: 40, pisoSpreadPadrao: 5 });
    const usina = await criarUsina(gerador.id, { margemMaxima: 35, pisoSpread: 4 });

    const nuloMargem = await admin().patch(`/api/usinas/${usina.id}`).send({ margemMaxima: null });
    const trocaDistribuidora = await admin().patch(`/api/usinas/${usina.id}`).send({ distribuidoraId: distribuidoraSp, uf: "SP", situacao: "inativo" });
    const nuloPiso = await admin().patch(`/api/usinas/${usina.id}`).send({ pisoSpread: null });

    expect(nuloMargem.status).toBe(200);
    expect(nuloMargem.body).toMatchObject({ margemMaxima: null, margemEfetiva: 40, pisoSpread: 4, pisoEfetivo: 4, nome: "Usina Exemplo", uf: "PE" });
    expect(trocaDistribuidora.body).toMatchObject({ distribuidoraId: distribuidoraSp, uf: "SP", situacao: "inativo", margemMaxima: null, pisoSpread: 4 });
    expect(nuloPiso.body).toMatchObject({ pisoSpread: null, pisoEfetivo: 5 });
    const registros = await auditoriaDe("usina.alterar", usina.id);
    expect(registros).toHaveLength(3);
    expect(registros[0]!.antes).toEqual({ margemMaxima: 35 });
    expect(registros[0]!.depois).toEqual({ margemMaxima: null });
    expect(registros[1]!.antes).toEqual({ distribuidoraId: distribuidoraPe, uf: "PE", situacao: "ativo" });
    expect(registros[1]!.depois).toEqual({ distribuidoraId: distribuidoraSp, uf: "SP", situacao: "inativo" });
  });

  it("piso acima da margem efetiva (da usina ou herdada) e margem 101: 400 valores_invalidos; a usina não muda", async () => {
    const gerador = await criarGerador({ margemPadrao: 30, pisoSpreadPadrao: 3 });
    const usina = await criarUsina(gerador.id, { margemMaxima: 20, pisoSpread: 10 });

    const pisoAcima = await admin().patch(`/api/usinas/${usina.id}`).send({ pisoSpread: 21 });
    const margemAbaixoDoPiso = await admin().patch(`/api/usinas/${usina.id}`).send({ margemMaxima: 9 });
    const margemAcima = await admin().patch(`/api/usinas/${usina.id}`).send({ margemMaxima: 101 });
    const pisoHerdadoAcima = await admin().patch(`/api/usinas/${usina.id}`).send({ margemMaxima: null, pisoSpread: 31 });
    const novaPisoAcima = await admin().post(`/api/geradores/${gerador.id}/usinas`).send(novaUsina({ margemMaxima: 5, pisoSpread: 6 }));
    const novaPisoNegativo = await admin().post(`/api/geradores/${gerador.id}/usinas`).send(novaUsina({ pisoSpread: -1 }));
    const novaPisoAcimaDoGerador = await admin().post(`/api/geradores/${gerador.id}/usinas`).send(novaUsina({ pisoSpread: 31 }));

    for (const res of [pisoAcima, margemAbaixoDoPiso, margemAcima, pisoHerdadoAcima, novaPisoAcima, novaPisoNegativo, novaPisoAcimaDoGerador]) {
      expect(res.status).toBe(400);
      expect(res.body.erro).toBe("valores_invalidos");
    }
    const [linha] = await consultar("select margem_maxima::float as margem, piso_spread::float as piso from usinas where id = $1", [usina.id]);
    expect(linha).toEqual({ margem: 20, piso: 10 });
    const [{ n }] = await consultar("select count(*)::int as n from usinas where gerador_id = $1", [gerador.id]);
    expect(n).toBe(1);
  });

  it("teto da margem: usina acima da margem do gerador (criar ou alterar) e gerador abaixo de uma usina: 400 valores_invalidos com a regra no texto", async () => {
    const gerador = await criarGerador({ margemPadrao: 40, pisoSpreadPadrao: 5 });
    const usina = await criarUsina(gerador.id, { margemMaxima: 40 });
    const [{ n: antes }] = await consultar("select count(*)::int as n from usinas where gerador_id = $1", [gerador.id]);

    const criarAcima = await admin().post(`/api/geradores/${gerador.id}/usinas`).send(novaUsina({ margemMaxima: 45 }));
    const alterarAcima = await admin().patch(`/api/usinas/${usina.id}`).send({ margemMaxima: 40.01 });
    const baixarGerador = await admin().patch(`/api/geradores/${gerador.id}`).send({ margemPadrao: 35 });

    for (const res of [criarAcima, alterarAcima, baixarGerador]) {
      expect(res.status).toBe(400);
      expect(res.body.erro).toBe("valores_invalidos");
      expect(res.body.error).toBe(TEXTO_VALORES_INVALIDOS);
      expect(res.body.error).toMatch(/margem da usina não pode passar da margem do gerador/);
    }
    const [usinaDepois] = await consultar("select margem_maxima::float as margem from usinas where id = $1", [usina.id]);
    const [geradorDepois] = await consultar("select margem_padrao::float as margem from geradores where id = $1", [gerador.id]);
    const [{ n: depois }] = await consultar("select count(*)::int as n from usinas where gerador_id = $1", [gerador.id]);
    expect({ usina: usinaDepois.margem, gerador: geradorDepois.margem, usinas: depois }).toEqual({ usina: 40, gerador: 40, usinas: antes });
    expect(await auditoriaDe("gerador.alterar", gerador.id)).toHaveLength(0);
    expect(await auditoriaDe("usina.alterar", usina.id)).toHaveLength(0);
  });

  it("teto da margem: igual à do gerador, menor, sem margem própria e baixar o gerador sem passar por nenhuma usina são aceitos", async () => {
    const gerador = await criarGerador({ margemPadrao: 40, pisoSpreadPadrao: 5 });
    const igual = await criarUsina(gerador.id, { margemMaxima: 40 });
    await criarUsina(gerador.id, { margemMaxima: 30 });
    await criarUsina(gerador.id);

    const menor = await admin().patch(`/api/usinas/${igual.id}`).send({ margemMaxima: 30 });
    const gerador35 = await admin().patch(`/api/geradores/${gerador.id}`).send({ margemPadrao: 35 });
    const gerador30 = await admin().patch(`/api/geradores/${gerador.id}`).send({ margemPadrao: 30 });
    const gerador29 = await admin().patch(`/api/geradores/${gerador.id}`).send({ margemPadrao: 29 });

    expect([menor.status, gerador35.status, gerador30.status, gerador29.status]).toEqual([200, 200, 200, 400]);
    expect(gerador29.body.erro).toBe("valores_invalidos");
  });

  it("distribuidora inexistente: 400 corpo_invalido, na criação e na alteração; UF fora da lista e chave desconhecida também", async () => {
    const gerador = await criarGerador();
    const usina = await criarUsina(gerador.id);

    const criar = await admin().post(`/api/geradores/${gerador.id}/usinas`).send(novaUsina({ distribuidoraId: 2147483647 }));
    const alterar = await admin().patch(`/api/usinas/${usina.id}`).send({ distribuidoraId: 2147483647 });
    const maus = [
      novaUsina({ uf: "XX" }),
      novaUsina({ geradorId: gerador.id }),
      novaUsina({ capacidadeKwp: 0 }),
      novaUsina({ energiaLivreKwhMes: -1 }),
      novaUsina({ modalidade: "gd3" }),
      { nome: "Incompleta" },
    ];

    for (const res of [criar, alterar]) {
      expect(res.status).toBe(400);
      expect(res.body.erro).toBe("corpo_invalido");
    }
    for (const corpo of maus) {
      const res = await admin().post(`/api/geradores/${gerador.id}/usinas`).send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({ corpo, status: 400, erro: "corpo_invalido" });
    }
    for (const corpo of [{}, { geradorId: 1 }, { empresaId: 1 }, { uf: "XX" }]) {
      const res = await admin().patch(`/api/usinas/${usina.id}`).send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({ corpo, status: 400, erro: "corpo_invalido" });
    }
    const [{ n }] = await consultar("select count(*)::int as n from usinas where gerador_id = $1", [gerador.id]);
    expect(n).toBe(1);
  });

  it("energia livre acima da geração prevista é recusada pelo banco: 400 valores_invalidos", async () => {
    const gerador = await criarGerador();

    const res = await admin().post(`/api/geradores/${gerador.id}/usinas`).send(novaUsina({ geracaoPrevistaKwhMes: 100, energiaLivreKwhMes: 101 }));

    expect(res.status).toBe(400);
    expect(res.body.erro).toBe("valores_invalidos");
  });

  it("usina inexistente responde 404", async () => {
    const res = await admin().patch("/api/usinas/2147483647").send({ nome: "Fantasma" });

    expect(res.status).toBe(404);
    expect(res.body.erro).toBe("nao_encontrado");
  });
});

describe("entidades faturadoras", () => {
  it("a lista traz a própria da empresa com o nome dela; criada uma vez só, com auditoria", async () => {
    const primeira = await outraAdmin().get("/api/entidades-faturadoras");
    const segunda = await outraAdmin().get("/api/entidades-faturadoras");

    expect(primeira.status).toBe(200);
    expect(primeira.body).toHaveLength(1);
    expect(primeira.body[0]).toMatchObject({ nome: "Empresa cadastros-outra", tipo: "propria", cnpj: null });
    expect(segunda.body.map((e: Linha) => e.id)).toEqual([primeira.body[0].id]);
    const registros = await auditoriaDe("entidade_faturadora.criar", primeira.body[0].id);
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({ perfil: "administrador", empresa_id: outraEmpresa });
    expect(registros[0]!.depois).toMatchObject({ tipo: "propria", nome: "informado" });
  });

  it("com a assinatura vencida (só leitura) a lista não cria a própria nem grava auditoria", async () => {
    const res = await app.comoUsuario("admin_vencida_cad").get("/api/entidades-faturadoras");

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(await consultar("select 1 from entidades_faturadoras where empresa_id = $1", [empresaVencida])).toHaveLength(0);
    expect(await consultar("select 1 from auditoria where empresa_id = $1 and acao = 'entidade_faturadora.criar'", [empresaVencida])).toHaveLength(0);
  });

  it("cria cooperativa com CNPJ e altera nome e CNPJ, com auditoria; a empresa não vê as de outra", async () => {
    const cnpj = cnpjNovo();
    const criada = await admin().post("/api/entidades-faturadoras").send({ nome: "Cooperativa Exemplo", tipo: "cooperativa", cnpj });
    const outraCnpj = cnpjNovo();

    const alterada = await admin().patch(`/api/entidades-faturadoras/${criada.body.id}`).send({ nome: "Cooperativa Renomeada", cnpj: outraCnpj });
    const limpa = await admin().patch(`/api/entidades-faturadoras/${criada.body.id}`).send({ cnpj: null });
    const daOutra = await outraAdmin().get("/api/entidades-faturadoras");
    const daEmpresa = await admin().get("/api/entidades-faturadoras");

    expect(criada.status).toBe(201);
    expect(criada.body).toMatchObject({ nome: "Cooperativa Exemplo", tipo: "cooperativa", cnpj });
    expect(alterada.status).toBe(200);
    expect(alterada.body).toMatchObject({ nome: "Cooperativa Renomeada", cnpj: outraCnpj, tipo: "cooperativa" });
    expect(limpa.body.cnpj).toBeNull();
    expect((daEmpresa.body as Linha[]).map((e) => e.tipo).sort()).toEqual(["cooperativa", "propria"]);
    expect((daOutra.body as Linha[]).map((e) => e.id)).not.toContain(criada.body.id);
    const [criar] = await auditoriaDe("entidade_faturadora.criar", criada.body.id);
    expect(criar.depois).toMatchObject({ tipo: "cooperativa", nome: "informado", cnpj: "informado" });
    const alteracoes = await auditoriaDe("entidade_faturadora.alterar", criada.body.id);
    expect(alteracoes).toHaveLength(2);
    expect(alteracoes[0]!.antes).toEqual({ nome: "alterado", cnpj: "alterado" });
    expect(JSON.stringify(alteracoes)).not.toContain(cnpj);
    expect(JSON.stringify(alteracoes)).not.toContain("Cooperativa Renomeada");
  });

  it("segunda entidade própria: 409 entidade_propria_existente; cooperativa segue livre; a própria continua única", async () => {
    await admin().get("/api/entidades-faturadoras");

    const segunda = await admin().post("/api/entidades-faturadoras").send({ nome: "Outra Própria", tipo: "propria" });
    const coop = await admin().post("/api/entidades-faturadoras").send({ nome: "Mais Uma Cooperativa", tipo: "cooperativa" });

    expect(segunda.status).toBe(409);
    expect(segunda.body).toEqual({ erro: "entidade_propria_existente", error: "A empresa já tem uma entidade faturadora própria" });
    expect(coop.status).toBe(201);
    const [{ n }] = await consultar("select count(*)::int as n from entidades_faturadoras where empresa_id = $1 and tipo = 'propria'", [empresa]);
    expect(n).toBe(1);
    expect(await consultar("select 1 from entidades_faturadoras where nome = 'Outra Própria'")).toHaveLength(0);
  });

  it("empresa sem própria: criar uma explicitamente funciona uma vez; leituras simultâneas e criação deixam exatamente uma", async () => {
    const id = await criarEmpresa(app.banco, "cadastros-propria-corrida");
    await vincularUsuario(app.banco, "admin_corrida_cad", id, "administrador");
    const quem = () => app.comoUsuario("admin_corrida_cad");

    const respostas = await Promise.all([
      quem().get("/api/entidades-faturadoras"),
      quem().get("/api/entidades-faturadoras"),
      quem().post("/api/entidades-faturadoras").send({ nome: "Própria Explícita", tipo: "propria" }),
      quem().post("/api/entidades-faturadoras").send({ nome: "Própria Explícita 2", tipo: "propria" }),
      quem().get("/api/entidades-faturadoras"),
    ]);

    expect(respostas[0]!.status).toBe(200);
    expect([201, 409]).toContain(respostas[2]!.status);
    expect([201, 409]).toContain(respostas[3]!.status);
    expect(respostas.filter((r) => r.status >= 500)).toEqual([]);
    const [{ n }] = await consultar("select count(*)::int as n from entidades_faturadoras where empresa_id = $1 and tipo = 'propria'", [id]);
    expect(n).toBe(1);
  });

  it("CNPJ inválido: 400 documento_invalido; corpo ruim: 400 corpo_invalido; outra empresa: 404 e nada muda", async () => {
    const criada = await admin().post("/api/entidades-faturadoras").send({ nome: "Entidade Alvo", tipo: "cooperativa" });
    const cnpj = cnpjNovo();
    const errado = cnpj.slice(0, -1) + String((Number(cnpj.at(-1)) + 1) % 10);

    const invalidoNaCriacao = await admin().post("/api/entidades-faturadoras").send({ nome: "Entidade Ruim", tipo: "propria", cnpj: errado });
    const invalidoNoPatch = await admin().patch(`/api/entidades-faturadoras/${criada.body.id}`).send({ cnpj: errado });
    const alheia = await outraAdmin().patch(`/api/entidades-faturadoras/${criada.body.id}`).send({ nome: "Invadida" });
    const maus = [{}, { nome: "Sem tipo" }, { nome: "X", tipo: "outra" }, { nome: "Extra", tipo: "propria", empresaId: 1 }];

    for (const res of [invalidoNaCriacao, invalidoNoPatch]) {
      expect(res.status).toBe(400);
      expect(res.body.erro).toBe("documento_invalido");
    }
    expect(alheia.status).toBe(404);
    for (const corpo of maus) {
      const res = await admin().post("/api/entidades-faturadoras").send(corpo);
      expect({ corpo, status: res.status, erro: res.body.erro }).toEqual({ corpo, status: 400, erro: "corpo_invalido" });
    }
    const patchMau = await admin().patch(`/api/entidades-faturadoras/${criada.body.id}`).send({ tipo: "propria" });
    expect(patchMau.status).toBe(400);
    const [linha] = await consultar("select nome, tipo, cnpj from entidades_faturadoras where id = $1", [criada.body.id]);
    expect(linha).toEqual({ nome: "Entidade Alvo", tipo: "cooperativa", cnpj: null });
  });
});

describe("distribuidoras para administrador e vendedor", () => {
  it("vendedor lista as 57 do catálogo e filtra por UF", async () => {
    const todas = await app.comoUsuario("vendedor_cad").get("/api/distribuidoras");
    const pernambuco = await app.comoUsuario("vendedor_cad").get("/api/distribuidoras?uf=PE");

    expect(todas.status).toBe(200);
    expect(todas.body).toHaveLength(57);
    expect(todas.body[0]).toEqual({ id: expect.any(Number), nome: expect.any(String), uf: expect.any(String) });
    expect(pernambuco.status).toBe(200);
    expect(pernambuco.body).toEqual([{ id: distribuidoraPe, nome: "Neoenergia Pernambuco", uf: "PE" }]);
  });

  it("administrador também lista; UF fora da lista é 400 corpo_invalido", async () => {
    const lista = await admin().get("/api/distribuidoras?uf=SC");
    const ruim = await admin().get("/api/distribuidoras?uf=XX");

    expect(lista.status).toBe(200);
    expect((lista.body as Linha[]).map((d) => d.nome).sort()).toEqual(["Celesc", "Cooperaliança", "DCELT Energia", "EFLUL", "João Cesa"]);
    expect(ruim.status).toBe(400);
  });

  it("perfis gerador e cliente recebem 403, e quem não está logado, 401", async () => {
    const gerador = await app.comoUsuario("gerador_cad").get("/api/distribuidoras");
    const cliente = await app.comoUsuario("cliente_cad").get("/api/distribuidoras");
    const anonimo = await app.anonimo.get("/api/distribuidoras");

    for (const res of [gerador, cliente]) {
      expect(res.status).toBe(403);
      expect(res.body.erro).toBe("perfil_sem_permissao");
    }
    expect(anonimo.status).toBe(401);
  });
});

describe("quem pode usar os cadastros", () => {
  const ROTAS: Array<["get" | "post" | "patch", string]> = [
    ["get", "/api/geradores"],
    ["post", "/api/geradores"],
    ["get", "/api/geradores/1"],
    ["patch", "/api/geradores/1"],
    ["post", "/api/geradores/1/usinas"],
    ["patch", "/api/usinas/1"],
    ["get", "/api/entidades-faturadoras"],
    ["post", "/api/entidades-faturadoras"],
    ["patch", "/api/entidades-faturadoras/1"],
  ];

  it("vendedor, gerador e cliente recebem 403 em todas as rotas de cadastro; anônimo, 401", async () => {
    const [{ n: geradoresAntes }] = await consultar("select count(*)::int as n from geradores");
    for (const [metodo, rota] of ROTAS) {
      const anonimo = await app.anonimo[metodo](rota).send({});
      expect({ rota, status: anonimo.status }).toEqual({ rota, status: 401 });
      for (const quem of ["vendedor_cad", "gerador_cad", "cliente_cad"]) {
        const res = await app.comoUsuario(quem)[metodo](rota).send(novoGerador());
        expect({ rota, quem, status: res.status, erro: res.body.erro }).toEqual({ rota, quem, status: 403, erro: "perfil_sem_permissao" });
      }
    }
    const [{ n: geradoresDepois }] = await consultar("select count(*)::int as n from geradores");
    expect(geradoresDepois).toBe(geradoresAntes);
  });

  it("com a assinatura vencida o administrador lê mas não grava", async () => {
    const leitura = await app.comoUsuario("admin_vencida_cad").get("/api/geradores");
    const gravacao = await app.comoUsuario("admin_vencida_cad").post("/api/geradores").send(novoGerador());

    expect(leitura.status).toBe(200);
    expect(gravacao.status).toBe(403);
    expect(gravacao.body.erro).toBe("assinatura_vencida");
  });
});

describe("isolamento entre empresas", () => {
  it("o administrador de outra empresa não vê, não altera e não acrescenta usina ao gerador desta", async () => {
    const gerador = await criarGerador({ nome: "Gerador Da Empresa Um", margemPadrao: 30, pisoSpreadPadrao: 3 });
    const usina = await criarUsina(gerador.id);

    const lista = await outraAdmin().get("/api/geradores");
    const lido = await outraAdmin().get(`/api/geradores/${gerador.id}`);
    const geradorAlterado = await outraAdmin().patch(`/api/geradores/${gerador.id}`).send({ margemPadrao: 10 });
    const usinaAlterada = await outraAdmin().patch(`/api/usinas/${usina.id}`).send({ nome: "Invadida" });
    const usinaNova = await outraAdmin().post(`/api/geradores/${gerador.id}/usinas`).send(novaUsina({ nome: "Intrusa" }));

    expect(lista.status).toBe(200);
    expect(JSON.stringify(lista.body)).not.toContain("Gerador Da Empresa Um");
    for (const res of [lido, geradorAlterado, usinaAlterada, usinaNova]) {
      expect(res.status).toBe(404);
      expect(res.body.erro).toBe("nao_encontrado");
    }
    const [g] = await consultar("select margem_padrao::float as margem from geradores where id = $1", [gerador.id]);
    const [u] = await consultar("select nome from usinas where id = $1", [usina.id]);
    expect(g.margem).toBe(30);
    expect(u.nome).toBe("Usina Exemplo");
    expect(await consultar("select 1 from usinas where nome = 'Intrusa'")).toHaveLength(0);
  });
});
