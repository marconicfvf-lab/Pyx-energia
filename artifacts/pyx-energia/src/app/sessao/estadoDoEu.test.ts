import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Eu, EuVinculosItem } from "@workspace/api-client-react";
import { entradaDaSessao, estadoDoEu, estadoPorCodigo } from "./estadoDoEu.ts";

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

describe("entradaDaSessao (acesso à plataforma com a empresa bloqueada)", () => {
  const suspensa = [vinculo(1, { situacao: "suspensa" })];
  const comSuper = (e: Eu, superAdmin = true): Eu => ({ ...e, usuario: { ...e.usuario, superAdmin } });

  it("super com a empresa suspensa em /plataforma: só a plataforma", () => {
    assert.equal(entradaDaSessao(comSuper(eu(suspensa, null)), 1, "/plataforma"), "so_plataforma");
    assert.equal(entradaDaSessao(comSuper(eu(suspensa, null)), null, "/plataforma/"), "so_plataforma");
  });

  it("super com a empresa suspensa em outra rota: tela de estado com o atalho", () => {
    assert.equal(entradaDaSessao(comSuper(eu(suspensa, null)), 1, "/leads"), "estado_com_plataforma");
    assert.equal(entradaDaSessao(comSuper(eu(suspensa, null)), 1, "/"), "estado_com_plataforma");
    assert.equal(entradaDaSessao(comSuper(eu(suspensa, null)), 1, "/plataformax"), "estado_com_plataforma");
  });

  it("super sem nenhum vínculo: só a plataforma em /plataforma, atalho no resto", () => {
    assert.equal(entradaDaSessao(comSuper(eu([], null)), null, "/plataforma"), "so_plataforma");
    assert.equal(entradaDaSessao(comSuper(eu([], null)), null, "/leads"), "estado_com_plataforma");
  });

  it("quem não é super vê a tela de estado de sempre, sem atalho e sem acesso", () => {
    assert.equal(entradaDaSessao(comSuper(eu(suspensa, null), false), 1, "/plataforma"), "estado");
    assert.equal(entradaDaSessao(comSuper(eu([], null), false), null, "/plataforma"), "estado");
    assert.equal(entradaDaSessao(comSuper(eu(suspensa, null), false), 1, "/leads"), "estado");
  });

  it("super com empresa ativa: o app normal (também com a assinatura vencida)", () => {
    assert.equal(entradaDaSessao(comSuper(eu([vinculo(1)], 1)), 1, "/plataforma"), "normal");
    assert.equal(entradaDaSessao(comSuper(eu([vinculo(1, { assinaturaVencida: true })], 1)), 1, "/leads"), "normal");
  });

  it("vários vínculos: escolher empresa e troca em andamento seguem como antes", () => {
    assert.equal(entradaDaSessao(comSuper(eu([vinculo(1), vinculo(2)], null)), null, "/plataforma"), "normal");
    assert.equal(entradaDaSessao(comSuper(eu([vinculo(1), vinculo(2)], 1)), 2, "/leads"), "normal");
  });

  it("estado forçado por erro da API (suspensa/sem acesso) vale como bloqueio para o super; escolher empresa não", () => {
    const ativa = comSuper(eu([vinculo(1)], 1));
    assert.equal(entradaDaSessao(ativa, 1, "/plataforma", "empresa_suspensa"), "so_plataforma");
    assert.equal(entradaDaSessao(ativa, 1, "/leads", "sem_acesso"), "estado_com_plataforma");
    assert.equal(entradaDaSessao(ativa, 1, "/leads", "escolher_empresa"), "normal");
    assert.equal(entradaDaSessao(comSuper(eu([vinculo(1)], 1), false), 1, "/plataforma", "empresa_suspensa"), "estado");
  });

  it("sem o /eu ainda: o fluxo normal (carregando)", () => {
    assert.equal(entradaDaSessao(undefined, null, "/plataforma"), "normal");
  });
});
