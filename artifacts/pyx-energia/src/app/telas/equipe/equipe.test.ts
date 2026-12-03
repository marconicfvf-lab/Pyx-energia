import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  acoesDoMembro,
  alvoDaRecusaDoConvite,
  linkDoConviteNoWhatsapp,
  mensagemDaRecusaDoMembro,
  mensagemDoConviteNoWhatsapp,
  nomeDoMembro,
  PERFIS_DO_CONVITE,
  recusaComMensagem,
  textoDeDesativar,
  textoDeMudarPerfil,
  textoDeReativar,
  textoDeRevogar,
  validarConvite,
} from "./equipe.ts";

describe("validarConvite", () => {
  it("apara e põe o e-mail em minúsculas, como o servidor faz", () => {
    const r = validarConvite({ email: "  Pessoa@Exemplo.TEST ", perfil: "vendedor" });
    assert.deepEqual(r.erros, {});
    assert.deepEqual(r.dados, { email: "pessoa@exemplo.test", perfil: "vendedor" });
  });
  it("recusa e-mail vazio, sem arroba, sem ponto depois do arroba ou com espaço", () => {
    for (const ruim of ["", "   ", "pessoa", "pessoa@", "pessoa@exemplo", "pes soa@exemplo.test", "a@@b.c"]) {
      const r = validarConvite({ email: ruim, perfil: "vendedor" });
      assert.match(r.erros.email ?? "", /e-mail/i, ruim);
      assert.equal(r.dados, undefined);
    }
  });
  it("e-mail acima de 254 caracteres", () => {
    const longo = `${"a".repeat(250)}@b.co`;
    assert.match(validarConvite({ email: longo, perfil: "vendedor" }).erros.email ?? "", /254/);
  });
  it("perfil é obrigatório e é um dos quatro", () => {
    assert.match(validarConvite({ email: "a@b.co", perfil: "" }).erros.perfil ?? "", /perfil/i);
    assert.deepEqual(PERFIS_DO_CONVITE.map((p) => p.valor), ["vendedor", "administrador", "gerador", "cliente"]);
  });
});

describe("alvoDaRecusaDoConvite", () => {
  it("ja_e_membro e e-mail inválido junto do e-mail; limite do plano no topo", () => {
    assert.equal(alvoDaRecusaDoConvite("ja_e_membro"), "email");
    assert.equal(alvoDaRecusaDoConvite("corpo_invalido"), "email");
    assert.equal(alvoDaRecusaDoConvite("limite_do_plano"), "geral");
    assert.equal(alvoDaRecusaDoConvite(null), "geral");
  });
});

describe("WhatsApp do convite", () => {
  const dados = { link: "https://exemplo.test/entrar?ticket=a&b=c d", empresa: "PYX Energia" };
  it("a mensagem traz o nome da empresa e o link inteiro", () => {
    const m = mensagemDoConviteNoWhatsapp(dados);
    assert.match(m, /PYX Energia/);
    assert.ok(m.includes(dados.link));
  });
  it("o endereço é wa.me com a mensagem codificada (o link não se parte no & nem no espaço)", () => {
    const url = linkDoConviteNoWhatsapp(dados);
    assert.ok(url.startsWith("https://wa.me/?text="));
    const texto = new URL(url).searchParams.get("text");
    assert.equal(texto, mensagemDoConviteNoWhatsapp(dados));
  });
});

describe("acoesDoMembro", () => {
  const ativo = { email: "ana@exemplo.test", ativo: true };
  const inativo = { email: "bia@exemplo.test", ativo: false };
  it("ativo: troca de perfil e desativar; inativo: só reativar", () => {
    assert.deepEqual(acoesDoMembro(ativo, "outra@exemplo.test"), { ehVoce: false, podeMudarPerfil: true, situacao: "desativar" });
    assert.deepEqual(acoesDoMembro(inativo, "outra@exemplo.test"), { ehVoce: false, podeMudarPerfil: false, situacao: "reativar" });
  });
  it("reconhece a própria pessoa pelo e-mail, sem olhar a caixa", () => {
    assert.equal(acoesDoMembro(ativo, "ANA@exemplo.test").ehVoce, true);
  });
  it("não esconde nada do último administrador: quem recusa é o servidor", () => {
    // A tela oferece as ações; o servidor responde `ultimo_administrador` e a tela mostra.
    assert.equal(acoesDoMembro({ email: "so@exemplo.test", ativo: true }, "so@exemplo.test").situacao, "desativar");
  });
});

describe("nomeDoMembro", () => {
  it("o nome, ou o e-mail quando a pessoa ainda não tem nome", () => {
    assert.equal(nomeDoMembro({ nome: "Ana Souza", email: "a@b.co" }), "Ana Souza");
    assert.equal(nomeDoMembro({ nome: null, email: "a@b.co" }), "a@b.co");
    assert.equal(nomeDoMembro({ nome: "  ", email: "a@b.co" }), "a@b.co");
  });
});

describe("textos das confirmações (conferidos com o servidor)", () => {
  it("desativar: perde o acesso; os leads ficam com ele; convites dele ainda pendentes são revogados", () => {
    const t = textoDeDesativar({ nome: "Ana", ehVoce: false });
    assert.match(t, /Ana deixa de entrar nesta empresa/);
    assert.match(t, /Os leads dessa pessoa continuam com ela até você trocar o responsável/);
    assert.match(t, /convites/i);
  });
  it("desativar a si mesmo avisa que a sessão acaba", () => {
    const t = textoDeDesativar({ nome: "Ana", ehVoce: true });
    assert.match(t, /você/i);
    assert.match(t, /perde o acesso|deixa de entrar|sai/i);
  });
  it("mudar perfil diz de e para, e que vale já", () => {
    const t = textoDeMudarPerfil({ nome: "Ana", de: "vendedor", para: "administrador", ehVoce: false });
    assert.match(t, /Ana passa de Vendedor para Administrador/);
    assert.match(t, /muda/i);
  });
  it("tirar o próprio perfil de administrador avisa que as telas de administração somem", () => {
    const t = textoDeMudarPerfil({ nome: "Ana", de: "administrador", para: "vendedor", ehVoce: true });
    assert.match(t, /você/i);
    assert.match(t, /Equipe|administra/i);
  });
  it("reativar usa uma vaga do plano", () => {
    assert.match(textoDeReativar({ nome: "Ana" }), /Ana volta a entrar nesta empresa/);
    assert.match(textoDeReativar({ nome: "Ana" }), /vaga/i);
  });
  it("revogar: a pessoa não entra pelo convite", () => {
    const t = textoDeRevogar({ email: "ana@exemplo.test" });
    assert.match(t, /ana@exemplo\.test/);
    assert.match(t, /não entra/i);
  });
});

describe("mensagemDaRecusaDoMembro", () => {
  it("ultimo_administrador e limite_do_plano ganham texto que diz o que fazer; o resto fica como a API mandou", () => {
    assert.match(mensagemDaRecusaDoMembro("ultimo_administrador", "x"), /outra pessoa/i);
    assert.match(mensagemDaRecusaDoMembro("limite_do_plano", "x"), /vaga/i);
    assert.equal(mensagemDaRecusaDoMembro("nao_encontrado", "Não encontrado"), "Não encontrado");
    assert.equal(mensagemDaRecusaDoMembro(null, "Algo"), "Algo");
  });
});

describe("recusaComMensagem", () => {
  it("vira um erro que mensagemDoErro (lib/erros) lê, para a confirmação mostrar o texto novo", async () => {
    const { mensagemDoErro, codigoDoErro } = await import("../../lib/erros.ts");
    const erro = recusaComMensagem("Texto novo", "ultimo_administrador");
    assert.equal(mensagemDoErro(erro), "Texto novo");
    assert.equal(codigoDoErro(erro), "ultimo_administrador");
    assert.ok(erro instanceof Error);
  });
});
