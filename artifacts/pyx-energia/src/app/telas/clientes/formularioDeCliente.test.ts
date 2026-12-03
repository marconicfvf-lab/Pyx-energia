import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Cliente } from "@workspace/api-client-react";
import {
  alvoDaRecusaDoCliente,
  camposDoCliente,
  CAMPOS_VAZIOS_DO_CLIENTE,
  opcoesDeResponsavel,
  validarCliente,
  type CamposDoCliente,
} from "./formularioDeCliente.ts";

const CPF_VALIDO = "529.982.247-25";

function preenchidos(parcial: Partial<CamposDoCliente> = {}): CamposDoCliente {
  return { ...CAMPOS_VAZIOS_DO_CLIENTE, nome: "Maria da Silva", cpfCnpj: CPF_VALIDO, ...parcial };
}

const CLIENTE: Cliente = {
  id: 7,
  tipoPessoa: "fisica",
  nome: "Maria da Silva",
  cpfCnpj: "52998224725",
  email: "maria@exemplo.test",
  telefone: "5581999990001",
  responsavelMembroId: 3,
  entidadeFaturadoraId: 2,
  leadId: 11,
  situacao: "em_adesao",
  consentimentoEm: null,
  consentimentoTexto: null,
  criadoEm: "2026-12-01T10:00:00.000Z",
  atualizadoEm: "2026-12-01T10:00:00.000Z",
};

describe("camposDoCliente", () => {
  it("o formulário de edição começa com o que o cliente tem (documento e telefone mascarados)", () => {
    assert.deepEqual(camposDoCliente(CLIENTE), {
      nome: "Maria da Silva",
      cpfCnpj: "529.982.247-25",
      email: "maria@exemplo.test",
      telefone: "(81) 99999-0001",
      responsavelId: "3",
      entidadeId: "2",
      situacao: "em_adesao",
    });
  });

  it("sem responsável, e-mail ou telefone: campos vazios", () => {
    const c = camposDoCliente({ ...CLIENTE, responsavelMembroId: null, email: null, telefone: null });
    assert.equal(c.responsavelId, "");
    assert.equal(c.email, "");
    assert.equal(c.telefone, "");
  });
});

describe("validarCliente: cadastro", () => {
  it("campos certos viram o corpo da API, só com dígitos no documento e no telefone", () => {
    const r = validarCliente(preenchidos({ email: " maria@exemplo.test ", telefone: "(81) 99999-0001", responsavelId: "3", entidadeId: "2" }), {
      modo: "criar",
    });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, {
      nome: "Maria da Silva",
      cpfCnpj: "52998224725",
      email: "maria@exemplo.test",
      telefone: "81999990001",
      responsavelMembroId: 3,
      entidadeFaturadoraId: 2,
    });
  });

  it("o que fica em branco não vai (o servidor usa a entidade da própria empresa)", () => {
    const r = validarCliente(preenchidos(), { modo: "criar" });
    assert.deepEqual(r.dados, { nome: "Maria da Silva", cpfCnpj: "52998224725" });
  });

  it("nome curto ou comprido, documento sem 11 nem 14 dígitos", () => {
    const r = validarCliente(preenchidos({ nome: "M", cpfCnpj: "123" }), { modo: "criar" });
    assert.equal(r.dados, undefined);
    assert.match(r.erros.nome ?? "", /pelo menos 2/);
    assert.match(r.erros.cpfCnpj ?? "", /11 dígitos/);
    assert.match(validarCliente(preenchidos({ nome: "a".repeat(121) }), { modo: "criar" }).erros.nome ?? "", /120/);
  });

  it("documento de 11 ou 14 dígitos passa (a conferência dos verificadores é do servidor)", () => {
    assert.equal(validarCliente(preenchidos({ cpfCnpj: "111.111.111-11" }), { modo: "criar" }).erros.cpfCnpj, undefined);
    assert.equal(validarCliente(preenchidos({ cpfCnpj: "12.345.678/0001-90" }), { modo: "criar" }).erros.cpfCnpj, undefined);
  });

  it("e-mail fora da forma e telefone curto", () => {
    const r = validarCliente(preenchidos({ email: "maria", telefone: "(81) 9999" }), { modo: "criar" });
    assert.match(r.erros.email ?? "", /e-mail/i);
    assert.match(r.erros.telefone ?? "", /DDD/);
  });

  it("telefone fixo de 10 dígitos vale", () => {
    const r = validarCliente(preenchidos({ telefone: "(81) 3222-1000" }), { modo: "criar" });
    assert.equal(r.erros.telefone, undefined);
    assert.equal(r.dados?.telefone, "8132221000");
  });
});

describe("validarCliente: edição", () => {
  it("nada mudou: corpo vazio (a tela só fecha)", () => {
    const r = validarCliente(camposDoCliente(CLIENTE), { modo: "editar", original: CLIENTE });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, {});
  });

  it("só vão as chaves que mudaram", () => {
    const campos = { ...camposDoCliente(CLIENTE), nome: "Maria S. Souza", situacao: "ativo" as const };
    const r = validarCliente(campos, { modo: "editar", original: CLIENTE });
    assert.deepEqual(r.dados, { nome: "Maria S. Souza", situacao: "ativo" });
  });

  it("documento reescrito com outra pontuação não conta como mudança", () => {
    const campos = { ...camposDoCliente(CLIENTE), cpfCnpj: "52998224725" };
    assert.deepEqual(validarCliente(campos, { modo: "editar", original: CLIENTE }).dados, {});
  });

  it("apagar e-mail, telefone e responsável manda null", () => {
    const campos = { ...camposDoCliente(CLIENTE), email: "", telefone: "", responsavelId: "" };
    assert.deepEqual(validarCliente(campos, { modo: "editar", original: CLIENTE }).dados, {
      email: null,
      telefone: null,
      responsavelMembroId: null,
    });
  });

  it("trocar responsável e entidade", () => {
    const campos = { ...camposDoCliente(CLIENTE), responsavelId: "4", entidadeId: "5" };
    assert.deepEqual(validarCliente(campos, { modo: "editar", original: CLIENTE }).dados, {
      responsavelMembroId: 4,
      entidadeFaturadoraId: 5,
    });
  });

  it("o telefone de um cadastro antigo que a máscara não reproduz não vira mudança sem a pessoa mexer", () => {
    const antigo = { ...CLIENTE, telefone: "(81) 99999-0001" };
    assert.deepEqual(validarCliente(camposDoCliente(antigo), { modo: "editar", original: antigo }).dados, {});
  });
});

describe("validarCliente: cadastro antigo fora do padrão", () => {
  it("telefone e e-mail antigos só são conferidos quando a pessoa mexe neles", () => {
    const antigo = { ...CLIENTE, telefone: "1234567", email: "sem-arroba" };
    const campos = { ...camposDoCliente(antigo), nome: "Maria Souza" };
    const r = validarCliente(campos, { modo: "editar", original: antigo });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { nome: "Maria Souza" });
    const mexido = validarCliente({ ...campos, telefone: "(81) 999" }, { modo: "editar", original: antigo });
    assert.match(mexido.erros.telefone ?? "", /DDD/);
  });
});

describe("alvoDaRecusaDoCliente", () => {
  const tudo = { seletorDeResponsavel: true, seletorDeEntidade: true };

  it("documento inválido e em uso ficam no campo do documento", () => {
    assert.equal(alvoDaRecusaDoCliente("documento_invalido", tudo), "cpfCnpj");
    assert.equal(alvoDaRecusaDoCliente("documento_em_uso", tudo), "cpfCnpj");
  });

  it("limite do plano vai ao aviso do topo", () => {
    assert.equal(alvoDaRecusaDoCliente("limite_de_clientes", tudo), "geral");
  });

  it("responsável e entidade vão ao campo quando o seletor está na tela", () => {
    assert.equal(alvoDaRecusaDoCliente("responsavel_invalido", tudo), "responsavelId");
    assert.equal(alvoDaRecusaDoCliente("entidade_invalida", tudo), "entidadeId");
  });

  it("sem o seletor na tela, a recusa vai ao topo (nunca some)", () => {
    assert.equal(alvoDaRecusaDoCliente("responsavel_invalido", { seletorDeResponsavel: false, seletorDeEntidade: true }), "geral");
    assert.equal(alvoDaRecusaDoCliente("entidade_invalida", { seletorDeResponsavel: true, seletorDeEntidade: false }), "geral");
  });

  it("código desconhecido ou ausente vai ao topo", () => {
    assert.equal(alvoDaRecusaDoCliente("corpo_invalido", tudo), "geral");
    assert.equal(alvoDaRecusaDoCliente(null, tudo), "geral");
  });
});

describe("opcoesDeResponsavel", () => {
  const membros = [
    { id: 1, nome: "Admin", email: "a@x.test", perfil: "administrador" as const, ativo: true },
    { id: 2, nome: null, email: "v@x.test", perfil: "vendedor" as const, ativo: true },
    { id: 3, nome: "Gera", email: "g@x.test", perfil: "gerador" as const, ativo: true },
    { id: 4, nome: "Saiu", email: "s@x.test", perfil: "vendedor" as const, ativo: false },
  ];

  it("só administradores e vendedores ativos; o nome, ou o e-mail", () => {
    assert.deepEqual(opcoesDeResponsavel(membros, null), [
      { valor: "1", rotulo: "Admin" },
      { valor: "2", rotulo: "v@x.test" },
    ]);
  });

  it("o responsável atual continua na lista mesmo inativo, com a marca", () => {
    assert.deepEqual(opcoesDeResponsavel(membros, 4), [
      { valor: "1", rotulo: "Admin" },
      { valor: "2", rotulo: "v@x.test" },
      { valor: "4", rotulo: "Saiu (inativo)" },
    ]);
  });
});
