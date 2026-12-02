import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { vencimentoDoDia } from "./vencimento.ts";
import {
  alvoDaRecusaDaEmpresa,
  CAMPOS_VAZIOS_DA_EMPRESA,
  excessosDoPlano,
  mensagemDaRecusaDaEmpresa,
  sugerirSlug,
  textoDeReativar,
  textoDeSuspender,
  textoDeTrocarPlano,
  textoDeVencimento,
  validarEmpresaNova,
} from "./empresas.ts";

const validos = { nome: "Solar Norte", slug: "solar-norte", planoId: "2", administradorEmail: "dono@exemplo.test" };

describe("sugerirSlug", () => {
  it("tira acento, põe em minúsculas e troca o resto por hífen", () => {
    assert.equal(sugerirSlug("Solar Norte"), "solar-norte");
    assert.equal(sugerirSlug("Energia São João & Cia."), "energia-sao-joao-cia");
    assert.equal(sugerirSlug("  --Açaí  Verde--  "), "acai-verde");
  });

  it("nome sem letras nem números dá vazio", () => {
    assert.equal(sugerirSlug("!!!"), "");
  });

  it("respeita o máximo de 63 caracteres sem deixar hífen na ponta", () => {
    const s = sugerirSlug("a".repeat(62) + " b");
    assert.ok(s.length <= 63);
    assert.ok(!s.endsWith("-"));
    assert.equal(sugerirSlug("a".repeat(70)).length, 63);
  });

  it("o que sugere sempre passa na validação do identificador", () => {
    for (const nome of ["Solar Norte", "Energia São João & Cia.", "X", "123 Sol"]) {
      const slug = sugerirSlug(nome);
      assert.equal(validarEmpresaNova({ ...validos, nome: "Nome", slug }).erros.slug, undefined, nome);
    }
  });
});

describe("validarEmpresaNova", () => {
  it("devolve os dados limpos: nome aparado, identificador e e-mail em minúsculas, plano como número", () => {
    const r = validarEmpresaNova({ nome: "  Solar Norte ", slug: " Solar-Norte ", planoId: "2", administradorEmail: " Dono@Exemplo.TEST " });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { nome: "Solar Norte", slug: "solar-norte", planoId: 2, administradorEmail: "dono@exemplo.test" });
  });

  it("começa vazia e então pede tudo", () => {
    const r = validarEmpresaNova(CAMPOS_VAZIOS_DA_EMPRESA);
    assert.equal(r.dados, undefined);
    assert.deepEqual(Object.keys(r.erros).sort(), ["administradorEmail", "nome", "planoId", "slug"]);
  });

  it("nome de 2 a 120 caracteres", () => {
    assert.ok(validarEmpresaNova({ ...validos, nome: "A" }).erros.nome);
    assert.equal(validarEmpresaNova({ ...validos, nome: "AB" }).erros.nome, undefined);
    assert.equal(validarEmpresaNova({ ...validos, nome: "A".repeat(120) }).erros.nome, undefined);
    assert.ok(validarEmpresaNova({ ...validos, nome: "A".repeat(121) }).erros.nome);
  });

  it("identificador: letras minúsculas e números, hífen só entre palavras, até 63", () => {
    for (const ruim of ["solar norte", "solar_norte", "-solar", "solar-", "solar--norte", "são-joão", "solar.norte", "a".repeat(64)]) {
      assert.ok(validarEmpresaNova({ ...validos, slug: ruim }).erros.slug, ruim);
    }
    for (const bom of ["a", "solar", "solar-norte", "sol2-norte3", "a".repeat(63), "123"]) {
      assert.equal(validarEmpresaNova({ ...validos, slug: bom }).erros.slug, undefined, bom);
    }
  });

  it("e-mail no formato que o servidor confere, com até 254 caracteres", () => {
    assert.ok(validarEmpresaNova({ ...validos, administradorEmail: "dono" }).erros.administradorEmail);
    assert.ok(validarEmpresaNova({ ...validos, administradorEmail: "dono@exemplo" }).erros.administradorEmail);
    assert.ok(validarEmpresaNova({ ...validos, administradorEmail: `${"a".repeat(250)}@e.co` }).erros.administradorEmail);
  });

  it("plano é obrigatório e precisa ser um número inteiro positivo", () => {
    assert.ok(validarEmpresaNova({ ...validos, planoId: "" }).erros.planoId);
    assert.ok(validarEmpresaNova({ ...validos, planoId: "0" }).erros.planoId);
    assert.ok(validarEmpresaNova({ ...validos, planoId: "x" }).erros.planoId);
  });
});

describe("recusas da criação", () => {
  it("o identificador repetido vai para o campo do identificador", () => {
    assert.equal(alvoDaRecusaDaEmpresa("slug_em_uso"), "slug");
    assert.match(mensagemDaRecusaDaEmpresa("slug_em_uso", "x"), /identificador/i);
  });

  it("empresa_padrao_indefinida vai para o aviso do topo e é explicada em português, sem inventar", () => {
    assert.equal(alvoDaRecusaDaEmpresa("empresa_padrao_indefinida"), "geral");
    const m = mensagemDaRecusaDaEmpresa("empresa_padrao_indefinida", "texto da api");
    assert.match(m, /site/);
    assert.match(m, /WhatsApp/);
    assert.match(m, /Nenhuma empresa foi criada/);
    assert.match(m, /EMPRESA_PADRAO_SLUG/);
  });

  it("dados inválidos e o resto vão para o aviso do topo; o resto mantém a mensagem da API", () => {
    assert.equal(alvoDaRecusaDaEmpresa("corpo_invalido"), "geral");
    assert.equal(alvoDaRecusaDaEmpresa(null), "geral");
    assert.equal(mensagemDaRecusaDaEmpresa("banco_indisponivel", "Serviço indisponível"), "Serviço indisponível");
  });
});

describe("textos das confirmações", () => {
  it("suspender: diz o que as pessoas da empresa veem, que os dados ficam e o que mais para", () => {
    const t = textoDeSuspender({ nome: "Demonstração", ehAEmpresaDaSessao: false });
    assert.match(t, /ninguém/i);
    assert.match(t, /acesso desta empresa está suspenso/);
    assert.match(t, /dados continuam guardados/);
    assert.match(t, /campanhas/i);
    // As campanhas de qualquer empresa suspensa param, não só as da empresa padrão.
    assert.match(t, /disparos automáticos das campanhas desta empresa param/);
    assert.doesNotMatch(t, /Se esta for a empresa dona do site e do WhatsApp \(a empresa padrão do servidor\), os disparos/);
    assert.doesNotMatch(t, /perde o acesso ao painel/);
  });

  it("suspender a empresa em que você está: diz o que passa a ser verdade, inclusive para você, e que a Plataforma continua aberta", () => {
    const t = textoDeSuspender({ nome: "PYX", ehAEmpresaDaSessao: true });
    assert.match(t, /Você está nesta empresa agora/);
    assert.match(t, /você incluído/);
    assert.match(t, /até ser reativada/);
    assert.match(t, /Abrir a plataforma/);
    assert.doesNotMatch(t, /a qualquer momento/);
    assert.doesNotMatch(t, /perde o acesso ao painel/);
  });

  it("nenhuma das duas promete 'a qualquer momento' sem dizer onde", () => {
    assert.doesNotMatch(textoDeSuspender({ nome: "X", ehAEmpresaDaSessao: false }), /a qualquer momento/);
    assert.match(textoDeSuspender({ nome: "X", ehAEmpresaDaSessao: false }), /reativar aqui na Plataforma/);
  });

  it("reativar: a empresa volta a entrar; vencimento vencido continua só leitura", () => {
    const t = textoDeReativar({ nome: "Demonstração" });
    assert.match(t, /volta a entrar/);
    assert.match(t, /vencimento/i);
  });
});

describe("troca de plano", () => {
  const uso = { usuarios: 4, leads: 40, clientes: 5 };
  const sem = { limiteUsuarios: null, limiteClientes: null, limiteMensagensMes: null };

  it("excessosDoPlano lista só o que ficaria acima do limite novo", () => {
    assert.deepEqual(excessosDoPlano(uso, { ...sem, limiteUsuarios: 10, limiteClientes: 3 }), [
      { rotulo: "clientes", usado: 5, limite: 3 },
    ]);
    assert.deepEqual(excessosDoPlano(uso, sem), []);
    assert.deepEqual(excessosDoPlano(uso, { ...sem, limiteClientes: 5 }), []);
  });

  it("sem excesso: limites valem daqui para a frente, nada muda no que existe", () => {
    const t = textoDeTrocarPlano({ nome: "PYX", de: "Exemplo", para: { nome: "Grande", ...sem, limiteClientes: 50 }, uso });
    assert.match(t, /Exemplo/);
    assert.match(t, /Grande/);
    assert.match(t, /a partir de agora/);
    assert.doesNotMatch(t, /acima/);
  });

  it("com excesso: diz quais números passam do limite e o que o servidor faz (não desativa nada, recusa novos)", () => {
    const t = textoDeTrocarPlano({ nome: "PYX", de: "Exemplo", para: { nome: "Pequeno", ...sem, limiteClientes: 3 }, uso });
    assert.match(t, /5 clientes/);
    assert.match(t, /limite de 3/);
    assert.match(t, /ninguém é desativado/);
    assert.match(t, /novos? (cadastros|clientes)/i);
  });
});

describe("vencimento da assinatura", () => {
  const agora = new Date("2026-12-02T15:00:00.000Z");

  it("data futura: a empresa grava até o fim desse dia", () => {
    const t = textoDeVencimento({ nome: "PYX", de: null, para: vencimentoDoDia("2027-03-10"), agora });
    assert.match(t, /10\/03\/2027/);
    assert.match(t, /somente leitura/);
    assert.match(t, /depois/);
  });

  it("data que já passou: a empresa fica só leitura agora", () => {
    const t = textoDeVencimento({ nome: "PYX", de: null, para: vencimentoDoDia("2026-11-30"), agora });
    assert.match(t, /já passou/);
    assert.match(t, /agora/);
    assert.match(t, /ninguém consegue gravar/i);
    // Com a assinatura vencida, nada é enviado: nem pelas pessoas, nem automaticamente.
    assert.match(t, /pelo painel/);
    assert.match(t, /nada é enviado/i);
    assert.match(t, /campanhas e o robô/i);
    assert.match(t, /até a renovação/i);
    assert.doesNotMatch(t, /automáticos .*continuam/i);
  });

  it("data futura: diz que, vencida, as pessoas não gravam nem enviam pelo painel e os envios automáticos param", () => {
    const t = textoDeVencimento({ nome: "PYX", de: null, para: vencimentoDoDia("2027-03-10"), agora });
    assert.match(t, /pelo painel/);
    assert.match(t, /nada é enviado/i);
    assert.match(t, /campanhas e o robô/i);
    assert.match(t, /até a renovação/i);
    assert.doesNotMatch(t, /automáticos .*continuam/i);
  });

  it("tirar o vencimento: nunca vira só leitura por data", () => {
    const t = textoDeVencimento({ nome: "PYX", de: vencimentoDoDia("2026-11-30"), para: null, agora });
    assert.match(t, /sem vencimento/i);
    assert.match(t, /volta a gravar/i);
  });

  it("tirar o vencimento de quem já tinha data futura não fala em voltar a gravar", () => {
    const t = textoDeVencimento({ nome: "PYX", de: vencimentoDoDia("2027-03-10"), para: null, agora });
    assert.doesNotMatch(t, /volta a gravar/i);
  });
});
