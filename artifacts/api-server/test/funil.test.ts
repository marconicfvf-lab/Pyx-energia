import { describe, expect, it } from "vitest";
import { diasParado, planejarMudanca, RegraDoFunil } from "../src/services/funil";

const contexto = { motivosPerda: ["Preço", "Outro"], temCliente: false };

const codigoDoErro = (fn: () => unknown): string | null => {
  try {
    fn();
  } catch (erro) {
    if (erro instanceof RegraDoFunil) return erro.codigo;
    throw erro;
  }
  return null;
};

describe("planejarMudanca", () => {
  it("mesma etapa não muda nada", () => {
    expect(planejarMudanca({ etapa: "novo_lead" }, { etapa: "novo_lead" }, contexto)).toBeNull();
  });

  it("perdido exige motivo", () => {
    expect(codigoDoErro(() => planejarMudanca({ etapa: "novo_lead" }, { etapa: "perdido" }, contexto))).toBe(
      "motivo_obrigatorio",
    );
  });

  it("perdido exige motivo da lista da empresa", () => {
    expect(
      codigoDoErro(() =>
        planejarMudanca({ etapa: "novo_lead" }, { etapa: "perdido", motivoPerda: "Inventado" }, contexto),
      ),
    ).toBe("motivo_invalido");
  });

  it("perdido com motivo válido e observação grava os dois", () => {
    expect(
      planejarMudanca(
        { etapa: "novo_lead" },
        { etapa: "perdido", motivoPerda: "Preço", observacaoPerda: "Achou caro" },
        contexto,
      ),
    ).toEqual({ etapa: "perdido", motivoPerda: "Preço", observacaoPerda: "Achou caro" });
  });

  it("perdido sem observação grava observação nula", () => {
    expect(
      planejarMudanca({ etapa: "novo_lead" }, { etapa: "perdido", motivoPerda: "Outro" }, contexto),
    ).toEqual({ etapa: "perdido", motivoPerda: "Outro", observacaoPerda: null });
  });

  it("sair de perdido zera motivo e observação", () => {
    expect(
      planejarMudanca({ etapa: "perdido" }, { etapa: "novo_lead", motivoPerda: "Preço", observacaoPerda: "x" }, contexto),
    ).toEqual({ etapa: "novo_lead", motivoPerda: null, observacaoPerda: null });
  });

  it("cliente_ativo exige cliente vinculado", () => {
    expect(
      codigoDoErro(() => planejarMudanca({ etapa: "assinatura" }, { etapa: "cliente_ativo" }, contexto)),
    ).toBe("cliente_obrigatorio");
    expect(
      planejarMudanca({ etapa: "assinatura" }, { etapa: "cliente_ativo" }, { ...contexto, temCliente: true }),
    ).toEqual({ etapa: "cliente_ativo", motivoPerda: null, observacaoPerda: null });
  });

  it("voltar etapa é permitido", () => {
    expect(planejarMudanca({ etapa: "assinatura" }, { etapa: "fatura_recebida" }, contexto)).toEqual({
      etapa: "fatura_recebida",
      motivoPerda: null,
      observacaoPerda: null,
    });
  });
});

describe("diasParado", () => {
  const agora = new Date("2026-12-10T12:00:00Z");
  const ha = (dias: number, horas: number) => new Date(agora.getTime() - (dias * 24 + horas) * 3_600_000);

  it("abaixo do limite devolve null", () => {
    expect(diasParado(ha(2, 23), "novo_lead", 3, agora)).toBeNull();
  });

  it("a partir do limite devolve os dias inteiros", () => {
    expect(diasParado(ha(3, 1), "novo_lead", 3, agora)).toBe(3);
  });

  it("exatamente no limite já conta", () => {
    expect(diasParado(ha(3, 0), "novo_lead", 3, agora)).toBe(3);
  });

  it("perdido e cliente_ativo nunca ficam parados", () => {
    expect(diasParado(ha(10, 0), "perdido", 3, agora)).toBeNull();
    expect(diasParado(ha(10, 0), "cliente_ativo", 3, agora)).toBeNull();
  });
});
