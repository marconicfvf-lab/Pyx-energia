import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { criarEmpresa, iniciarApp, vincularUsuario, type AppDeTeste } from "./apoio";
import { gerarCnpj, gerarCpf } from "./documentos-de-teste";

type Linha = Record<string, any>;

let app: AppDeTeste;
let empresa: number;
let membroVendedor: number;

const CPF = gerarCpf([1, 2, 3, 4, 5, 6, 7, 8, 9]);
const CPF_MASCARADO = `***.${CPF.slice(3, 6)}.${CPF.slice(6, 9)}-**`;
const CNPJ = gerarCnpj([1, 2, 3, 4, 5, 6, 7, 8, 0, 0, 0, 1]);
const CNPJ_MASCARADO = `**.${CNPJ.slice(2, 5)}.${CNPJ.slice(5, 8)}/${CNPJ.slice(8, 12)}-**`;

async function consultar(sql: string, valores: unknown[] = []): Promise<Linha[]> {
  return (await app.banco.sql.query(sql, valores)).rows;
}

let contador = 0;
async function inserirLead(documento: string | null, responsavel: number | null = membroVendedor): Promise<number> {
  contador += 1;
  const [linha] = await consultar(
    `insert into leads (empresa_id, name, phone, etapa, origem, cpf_cnpj, responsavel_membro_id)
     values ($1, $2, $3, 'novo_lead', 'site', $4, $5) returning id`,
    [empresa, `Lead Documento ${contador}`, `558198800${String(1000 + contador)}`, documento, responsavel],
  );
  return linha.id;
}
async function documentoGuardado(id: number): Promise<string | null> {
  return (await consultar("select cpf_cnpj from leads where id = $1", [id]))[0]!.cpf_cnpj;
}

beforeAll(async () => {
  app = await iniciarApp({ variaveis: { EMPRESA_PADRAO_SLUG: "pyx" } });
  empresa = await criarEmpresa(app.banco, "lead-documento");
  await vincularUsuario(app.banco, "admin_ld", empresa, "administrador");
  ({ membroId: membroVendedor } = await vincularUsuario(app.banco, "vendedor_ld", empresa, "vendedor"));
});

afterAll(async () => {
  await app.encerrar();
});

const admin = () => app.comoUsuario("admin_ld");
const vendedor = () => app.comoUsuario("vendedor_ld");

describe("documento do lead para quem não é administrador", () => {
  it("o vendedor lê lista e ficha com o documento mascarado, sem os dígitos escondidos em lugar nenhum", async () => {
    const id = await inserirLead(CPF);

    const lista = await vendedor().get("/api/leads");
    expect(lista.status).toBe(200);
    expect(lista.body.find((l: Linha) => l.id === id).cpfCnpj).toBe(CPF_MASCARADO);

    const ficha = await vendedor().get(`/api/leads/${id}`);
    expect(ficha.status).toBe(200);
    expect(ficha.body.cpfCnpj).toBe(CPF_MASCARADO);

    // O documento inteiro não aparece em nenhum campo da resposta, nem só com os dígitos
    // nem pontuado. (Procurar pedaços de dois ou três dígitos soltos falha ao acaso: eles
    // aparecem em datas e identificadores.)
    const pontuado = `${CPF.slice(0, 3)}.${CPF.slice(3, 6)}.${CPF.slice(6, 9)}-${CPF.slice(9)}`;
    for (const corpo of [JSON.stringify(lista.body), JSON.stringify(ficha.body)]) {
      expect(corpo).not.toContain(CPF);
      expect(corpo).not.toContain(pontuado);
      // Os dígitos escondidos não sobram em volta da máscara, em nenhum campo.
      expect(corpo).not.toMatch(new RegExp(`${CPF.slice(0, 3)}\\D?${CPF.slice(3, 6)}\\D?${CPF.slice(6, 9)}`));
      expect(corpo).not.toMatch(new RegExp(`${CPF.slice(6, 9)}\\D?${CPF.slice(9)}(?!\\d)`));
    }
  });

  it("CNPJ também sai mascarado e lead sem documento continua nulo", async () => {
    const comCnpj = await inserirLead(CNPJ);
    const semDocumento = await inserirLead(null);

    expect((await vendedor().get(`/api/leads/${comCnpj}`)).body.cpfCnpj).toBe(CNPJ_MASCARADO);
    expect((await vendedor().get(`/api/leads/${semDocumento}`)).body.cpfCnpj).toBeNull();
  });

  it("o administrador lê o documento inteiro", async () => {
    const id = await inserirLead(CPF);

    expect((await admin().get(`/api/leads/${id}`)).body.cpfCnpj).toBe(CPF);
    const lista = await admin().get("/api/leads");
    expect(lista.body.find((l: Linha) => l.id === id).cpfCnpj).toBe(CPF);
  });

  it("o vendedor grava a ficha devolvendo o valor mascarado: o documento guardado não muda", async () => {
    const id = await inserirLead(CPF);

    const res = await vendedor().patch(`/api/leads/${id}`).send({ cpfCnpj: CPF_MASCARADO, city: "Recife" });

    expect(res.status).toBe(200);
    expect(res.body.city).toBe("Recife");
    expect(res.body.cpfCnpj).toBe(CPF_MASCARADO);
    expect(await documentoGuardado(id)).toBe(CPF);
  });

  it("o vendedor grava um documento novo e ele é guardado (e sai mascarado na resposta)", async () => {
    const id = await inserirLead(CPF);
    const outro = gerarCpf([9, 8, 7, 6, 5, 4, 3, 2, 1]);

    const res = await vendedor().patch(`/api/leads/${id}`).send({ cpfCnpj: outro });

    expect(res.status).toBe(200);
    expect(await documentoGuardado(id)).toBe(outro);
    expect(JSON.stringify(res.body)).not.toContain(outro);
  });

  it("outra máscara (de outro documento) não é tratada como 'não enviado'", async () => {
    const id = await inserirLead(CPF);
    const doOutro = gerarCpf([9, 8, 7, 6, 5, 4, 3, 2, 1]);
    const mascaraDoOutro = `***.${doOutro.slice(3, 6)}.${doOutro.slice(6, 9)}-**`;

    await vendedor().patch(`/api/leads/${id}`).send({ cpfCnpj: mascaraDoOutro });

    expect(await documentoGuardado(id)).toBe(mascaraDoOutro);
  });

  it("o vendedor pode limpar o documento enviando null", async () => {
    const id = await inserirLead(CPF);

    const res = await vendedor().patch(`/api/leads/${id}`).send({ cpfCnpj: null });

    expect(res.status).toBe(200);
    expect(await documentoGuardado(id)).toBeNull();
  });

  it("lead sem documento guardado: não há máscara a ignorar, então o valor com cara de máscara é gravado como qualquer texto (comportamento de hoje)", async () => {
    const id = await inserirLead(null);

    const res = await vendedor().patch(`/api/leads/${id}`).send({ cpfCnpj: CPF_MASCARADO });

    expect(res.status).toBe(200);
    expect(await documentoGuardado(id)).toBe(CPF_MASCARADO);
  });

  it("o administrador que envia a máscara grava a máscara: a regra é de quem não é administrador", async () => {
    const id = await inserirLead(CPF);

    await admin().patch(`/api/leads/${id}`).send({ cpfCnpj: CPF_MASCARADO });

    expect(await documentoGuardado(id)).toBe(CPF_MASCARADO);
  });

  it("cadastrar devolve o documento mascarado ao vendedor e inteiro ao administrador", async () => {
    contador += 1;
    const cpf = gerarCpf([4, 4, 4, 5, 5, 5, 6, 6, 6]);
    const res = await vendedor()
      .post("/api/leads/cadastrar")
      .send({ name: "Cadastro Documento", phone: `558198802${String(1000 + contador)}`, cpfCnpj: cpf });
    expect(res.status).toBe(201);
    expect(res.body.cpfCnpj).toBe(`***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`);
    expect(await documentoGuardado(res.body.id)).toBe(cpf);
    expect((await admin().get(`/api/leads/${res.body.id}`)).body.cpfCnpj).toBe(cpf);
  });
});
