import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { criarTravaDeEnvio } from "./envioUnico.ts";

function adiavel<T>() {
  let resolver!: (valor: T) => void;
  let rejeitar!: (erro: unknown) => void;
  const promessa = new Promise<T>((ok, erro) => {
    resolver = ok;
    rejeitar = erro;
  });
  return { promessa, resolver, rejeitar };
}

describe("criarTravaDeEnvio", () => {
  it("duas chamadas seguidas, sem esperar a primeira, enviam uma vez só", async () => {
    const trava = criarTravaDeEnvio();
    const espera = adiavel<string>();
    let envios = 0;
    const envio = () => {
      envios += 1;
      return espera.promessa;
    };
    const primeira = trava.executar(envio);
    const segunda = trava.executar(envio);
    assert.equal(trava.ocupada, true);
    espera.resolver("ok");
    assert.equal(await primeira, "ok");
    assert.equal(await segunda, undefined);
    assert.equal(envios, 1);
  });

  it("libera quando o envio termina: o próximo envio roda", async () => {
    const trava = criarTravaDeEnvio();
    assert.equal(await trava.executar(async () => 1), 1);
    assert.equal(trava.ocupada, false);
    assert.equal(await trava.executar(async () => 2), 2);
  });

  it("libera também quando o envio falha, e a falha chega a quem chamou", async () => {
    const trava = criarTravaDeEnvio();
    await assert.rejects(
      trava.executar(async () => {
        throw new Error("recusado");
      }),
      /recusado/,
    );
    assert.equal(trava.ocupada, false);
    assert.equal(await trava.executar(async () => "de novo"), "de novo");
  });

  it("libera quando o envio lança antes de devolver a Promise", async () => {
    const trava = criarTravaDeEnvio();
    await assert.rejects(
      trava.executar((() => {
        throw new Error("síncrono");
      }) as () => Promise<never>),
      /síncrono/,
    );
    assert.equal(trava.ocupada, false);
  });
});
