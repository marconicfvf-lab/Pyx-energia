import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasHiddenPhone, parseZapsterInbound, sniffMimeType } from "./zapsterWebhook.ts";

// Formato dos exemplos em developer.zapsterapi.com/pt-BR/v1/webhooks/available-events
function evento(data: Record<string, unknown>): Record<string, unknown> {
  return {
    created_at: "2024-09-14T13:55:46.420Z",
    id: "y66lhiw5la6z3r8f1urm0",
    type: "message.received",
    data: {
      id: "3AAB4DA4297176B74E38",
      recipient: { name: "PYX", id: "5581900000000", type: "chat" },
      sender: { name: "Maria Teste", id: "5581999990000" },
      sent_at: "2024-09-14T13:55:46.000Z",
      ...data,
    },
  };
}

describe("webhook da Zapster", () => {
  it("lê uma mensagem de texto com o id da mensagem, não o do evento", () => {
    const lida = parseZapsterInbound(evento({ type: "text", content: { text: "Oi" } }));
    assert.deepEqual(lida, {
      phone: "5581999990000",
      text: "Oi",
      displayName: "Maria Teste",
      providerMessageId: "3AAB4DA4297176B74E38",
      fromMe: false,
    });
  });

  it("lê uma imagem com legenda como arquivo a baixar", () => {
    const lida = parseZapsterInbound(
      evento({
        type: "image",
        content: { view_once: false, media: { url: "https://exemplo.test/conta.jpg" }, text: "minha conta" },
      }),
    );
    assert.equal(lida?.text, "minha conta");
    assert.deepEqual(lida?.media, {
      mimeType: "application/octet-stream",
      caption: "minha conta",
      url: "https://exemplo.test/conta.jpg",
    });
  });

  it("um arquivo sem legenda vira [arquivo]", () => {
    const lida = parseZapsterInbound(
      evento({ type: "audio", content: { media: { url: "https://exemplo.test/a.mp3" }, text: "" } }),
    );
    assert.equal(lida?.text, "[arquivo]");
  });

  it("ignora grupo e mensagem sem texto nem arquivo", () => {
    assert.equal(
      parseZapsterInbound(
        evento({ content: { text: "Oi" }, recipient: { id: "123", type: "group" } }),
      ),
      null,
    );
    assert.equal(parseZapsterInbound(evento({ type: "location", content: { location: {} } })), null);
  });

  it("o que a equipe digita no celular entra como mensagem da PYX para o cliente", () => {
    const doCelular = {
      ...evento({
        origin: "whatsapp",
        content: { text: "Oi, aqui é da PYX" },
        sender: { name: "PYX", id: "5581900000000" },
        recipient: { name: "Maria Teste", id: "5581999990000", type: "chat" },
      }),
      type: "message.sent",
    };
    const lida = parseZapsterInbound(doCelular);
    assert.equal(lida?.fromMe, true);
    assert.equal(lida?.phone, "5581999990000");

    const doApp = { ...doCelular, data: { ...(doCelular as { data: object }).data, origin: "zapsterapi" } };
    assert.equal(parseZapsterInbound(doApp), null);
    assert.equal(parseZapsterInbound({ ...doCelular, type: "message.read" }), null);
  });

  it("no número oficial, telefone oculto (BSUID) nunca é lido como telefone", () => {
    const oculto = evento({
      content: { text: "Oi" },
      sender: { name: "Maria Teste", id: "BR.81999990000", phone_number: null, bsuid: "BR.81999990000" },
    });
    assert.equal(parseZapsterInbound(oculto), null);
    assert.equal(hasHiddenPhone(oculto), true);

    const visivel = evento({
      content: { text: "Oi" },
      sender: { id: "5581999990000", phone_number: "5581999990000", bsuid: "BR.13491208655302741918" },
    });
    assert.equal(parseZapsterInbound(visivel)?.phone, "5581999990000");
    assert.equal(hasHiddenPhone(visivel), false);
  });

  it("reconhece o tipo do arquivo pelos primeiros bytes", () => {
    assert.equal(sniffMimeType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
    assert.equal(sniffMimeType(Buffer.from("%PDF-1.7")), "application/pdf");
    assert.equal(sniffMimeType(Buffer.from("qualquer coisa")), null);
  });
});
