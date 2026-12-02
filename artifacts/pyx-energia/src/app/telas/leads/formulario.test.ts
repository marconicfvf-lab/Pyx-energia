import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lerValorEmReais, mascararTelefone, telefoneParaEnviar, validarCadastro, type CamposDoCadastro } from "./formulario.ts";

const UFS = ["PE", "BA", "SP"];

function campos(extra: Partial<CamposDoCadastro> = {}): CamposDoCadastro {
  return {
    nome: "Maria Souza",
    telefone: "(81) 99999-0001",
    origem: "",
    tipo: "",
    documento: "",
    empresa: "",
    uf: "",
    cidade: "",
    valorDaConta: "",
    observacao: "",
    ...extra,
  };
}
const ADMIN = { administrador: true, ufsValidas: UFS };
const VENDEDOR = { administrador: false, ufsValidas: UFS };

describe("mascararTelefone", () => {
  it("mostra o que se digita no teclado do celular como (81) 99999-0001", () => {
    assert.equal(mascararTelefone(""), "");
    assert.equal(mascararTelefone("8"), "(8");
    assert.equal(mascararTelefone("81"), "(81");
    assert.equal(mascararTelefone("819"), "(81) 9");
    assert.equal(mascararTelefone("81999990001"), "(81) 99999-0001");
    assert.equal(mascararTelefone("8132221000"), "(81) 3222-1000");
  });

  it("aceita o que já vem com máscara, +55 e zero na frente", () => {
    assert.equal(mascararTelefone("(81) 99999-0001"), "(81) 99999-0001");
    assert.equal(mascararTelefone("81 99999-0001"), "(81) 99999-0001");
    assert.equal(mascararTelefone("+55 81 99999-0001"), "(81) 99999-0001");
    assert.equal(mascararTelefone("081999990001"), "(81) 99999-0001");
  });

  it("ignora letras e dígitos além do 11º", () => {
    assert.equal(mascararTelefone("81a99999-0001999"), "(81) 99999-0001");
  });
});

describe("telefoneParaEnviar", () => {
  it("manda só os dígitos, com DDD", () => {
    assert.equal(telefoneParaEnviar("(81) 99999-0001"), "81999990001");
    assert.equal(telefoneParaEnviar("+55 81 99999-0001"), "81999990001");
  });
});

describe("lerValorEmReais", () => {
  it("vazio é 'sem valor'", () => {
    assert.equal(lerValorEmReais(""), undefined);
    assert.equal(lerValorEmReais("  "), undefined);
  });

  it("aceita vírgula, milhar com ponto e R$", () => {
    assert.equal(lerValorEmReais("1234,56"), 1234.56);
    assert.equal(lerValorEmReais("1.234,56"), 1234.56);
    assert.equal(lerValorEmReais("R$ 1.234,56"), 1234.56);
    assert.equal(lerValorEmReais("850"), 850);
    assert.equal(lerValorEmReais("850,5"), 850.5);
  });

  it("aceita ponto como decimal (teclado em outro idioma) e milhar só com ponto", () => {
    assert.equal(lerValorEmReais("1234.56"), 1234.56);
    assert.equal(lerValorEmReais("1.234"), 1234);
    assert.equal(lerValorEmReais("12.5"), 12.5);
  });

  it("zero à esquerda é inválido (\"0.500\" não é 500); 0,5, 0 e 1.000 continuam valendo", () => {
    for (const texto of ["0.500", "00.500", "0.050", "0500", "R$ 0.500"]) assert.equal(lerValorEmReais(texto), null, texto);
    assert.equal(lerValorEmReais("0,5"), 0.5);
    assert.equal(lerValorEmReais("0"), 0);
    assert.equal(lerValorEmReais("1.000"), 1000);
    assert.equal(lerValorEmReais("1.250,5"), 1250.5);
  });

  it("texto que não é valor, negativo e três decimais são inválidos (null)", () => {
    assert.equal(lerValorEmReais("abc"), null);
    assert.equal(lerValorEmReais("-10"), null);
    assert.equal(lerValorEmReais("1,234,56"), null);
    assert.equal(lerValorEmReais("10,555"), null);
  });
});

describe("validarCadastro", () => {
  it("cadastro mínimo do administrador: nome, telefone e origem", () => {
    const r = validarCadastro(campos({ origem: "Site" }), ADMIN);
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { name: "Maria Souza", phone: "81999990001", origem: "Site" });
  });

  it("o vendedor não envia origem (o servidor marca a do vendedor)", () => {
    const r = validarCadastro(campos({ origem: "Site" }), VENDEDOR);
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { name: "Maria Souza", phone: "81999990001" });
  });

  it("manda os campos opcionais preenchidos, sem os vazios", () => {
    const r = validarCadastro(
      campos({
        origem: "Site",
        tipo: "CNPJ",
        documento: " 12.345.678/0001-95 ",
        empresa: "Boa Vista Ltda",
        uf: "pe",
        cidade: "Recife",
        valorDaConta: "1.234,56",
        observacao: "  Prefere ligação à tarde  ",
      }),
      ADMIN,
    );
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, {
      name: "Maria Souza",
      phone: "81999990001",
      origem: "Site",
      customerType: "CNPJ",
      cpfCnpj: "12.345.678/0001-95",
      company: "Boa Vista Ltda",
      state: "PE",
      city: "Recife",
      averageBill: 1234.56,
      notes: "Prefere ligação à tarde",
    });
  });

  it("aponta cada campo com problema, em português", () => {
    const r = validarCadastro(
      campos({ nome: "A", telefone: "99999", origem: "", empresa: "B", uf: "XX", cidade: "C", valorDaConta: "abc", documento: "123" }),
      ADMIN,
    );
    assert.equal(r.dados, undefined);
    assert.deepEqual(Object.keys(r.erros).sort(), ["cidade", "documento", "empresa", "nome", "origem", "telefone", "uf", "valorDaConta"]);
    assert.match(r.erros.telefone ?? "", /DDD/);
    assert.equal(r.erros.origem, "Escolha a origem do lead.");
    assert.match(r.erros.valorDaConta ?? "", /valor/i);
  });

  it("origem só é exigida do administrador", () => {
    assert.equal(validarCadastro(campos({ origem: "" }), VENDEDOR).erros.origem, undefined);
  });

  it("observação grande demais é recusada antes de ir ao servidor", () => {
    const r = validarCadastro(campos({ origem: "Site", observacao: "x".repeat(5001) }), ADMIN);
    assert.ok(r.erros.observacao);
  });
});
