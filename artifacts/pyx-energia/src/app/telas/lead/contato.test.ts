import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { linkDoWhatsapp } from "./contato.ts";

describe("linkDoWhatsapp", () => {
  it("telefone já com 55: só os dígitos", () => {
    assert.equal(linkDoWhatsapp("5581999990001"), "https://wa.me/5581999990001");
  });
  it("telefone com máscara e sem 55 ganha o código do país", () => {
    assert.equal(linkDoWhatsapp("(81) 99999-0001"), "https://wa.me/5581999990001");
    assert.equal(linkDoWhatsapp("8132221000"), "https://wa.me/558132221000");
  });
  it("com +55 e espaços", () => {
    assert.equal(linkDoWhatsapp("+55 81 99999-0001"), "https://wa.me/5581999990001");
  });
  it("telefone curto demais não vira link", () => {
    assert.equal(linkDoWhatsapp("1234"), null);
    assert.equal(linkDoWhatsapp(""), null);
  });
});
