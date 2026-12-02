import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Eu, EuVinculosItem } from "@workspace/api-client-react";
import { estadoDoEu, estadoPorCodigo } from "./estadoDoEu.ts";

const MARCA = {
  nomeExibicao: "PYX",
  corPrimaria: "#0E2A22",
  corFundo: "#F6F4EC",
  corDestaque: "#F2A93B",
  feitoComPyx: false,
};

function vinculo(empresaId: number, extra: Partial<EuVinculosItem> = {}): EuVinculosItem {
  return {
    empresaId,
    empresaNome: `Empresa ${empresaId}`,
    perfil: "administrador",
    situacao: "ativa",
    assinaturaVencida: false,
    ...extra,
  };
}

function eu(vinculos: EuVinculosItem[], ativa: number | null): Eu {
  return {
    usuario: { id: 1, email: "a@exemplo.test", nome: "A", superAdmin: false },
    vinculos,
    empresaAtiva:
      ativa === null
        ? null
        : { id: ativa, nome: `Empresa ${ativa}`, marca: MARCA, perfil: "administrador", somenteLeitura: false },
  };
}

describe("estadoDoEu", () => {
  it("sem vínculo: sem acesso, e esquece a empresa guardada", () => {
    assert.deepEqual(estadoDoEu(eu([], null), 3), { tipo: "sem_acesso", guardar: null });
  });

  it("um vínculo e nada guardado: grava sozinho e fica pronta", () => {
    assert.deepEqual(estadoDoEu(eu([vinculo(1)], 1), null), { tipo: "pronta", guardar: 1 });
  });

  it("vários vínculos e nada guardado: escolher empresa", () => {
    assert.deepEqual(estadoDoEu(eu([vinculo(1), vinculo(2)], null), null), { tipo: "escolher_empresa" });
  });

  it("empresa guardada que não está mais nos vínculos é descartada", () => {
    assert.deepEqual(estadoDoEu(eu([vinculo(1), vinculo(2)], null), 9), {
      tipo: "escolher_empresa",
      guardar: null,
    });
    // Com um vínculo só, troca pela que sobrou e pede o /eu de novo com ela.
    assert.deepEqual(estadoDoEu(eu([vinculo(1)], null), 9), { tipo: "recarregar", guardar: 1 });
  });

  it("empresa guardada e ativa: pronta", () => {
    assert.deepEqual(estadoDoEu(eu([vinculo(1), vinculo(2)], 2), 2), { tipo: "pronta" });
  });

  it("empresa guardada suspensa: empresa suspensa", () => {
    const vinculos = [vinculo(1), vinculo(2, { situacao: "suspensa" })];
    assert.deepEqual(estadoDoEu(eu(vinculos, null), 2), { tipo: "empresa_suspensa" });
  });

  it("um vínculo só, suspenso: empresa suspensa", () => {
    assert.deepEqual(estadoDoEu(eu([vinculo(1, { situacao: "suspensa" })], null), null), {
      tipo: "empresa_suspensa",
      guardar: 1,
    });
  });

  it("o /eu veio de outra empresa (troca em andamento): recarregar", () => {
    assert.deepEqual(estadoDoEu(eu([vinculo(1), vinculo(2)], 1), 2), { tipo: "recarregar" });
  });
});

describe("estadoPorCodigo", () => {
  it("só os códigos que mudam a sessão", () => {
    assert.equal(estadoPorCodigo("sem_acesso"), "sem_acesso");
    assert.equal(estadoPorCodigo("empresa_suspensa"), "empresa_suspensa");
    assert.equal(estadoPorCodigo("empresa_invalida"), "escolher_empresa");
    assert.equal(estadoPorCodigo("assinatura_vencida"), null);
    assert.equal(estadoPorCodigo("perfil_sem_permissao"), null);
    assert.equal(estadoPorCodigo(null), null);
  });
});
