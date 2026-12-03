import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decideRepair } from "./schemaRepair.ts";

const nada = { missingTables: [], missingColumns: [], missingEnums: [], missingEnumValues: [] };

describe("decisão de consertar o banco", () => {
  it("não faz nada quando o banco está completo", () => {
    assert.equal(decideRepair(nada), "nada");
  });

  it("conserta quando falta exatamente o que se sabe consertar", () => {
    assert.equal(
      decideRepair({
        missingTables: ["lead_documents"],
        missingColumns: ["leads.contract_years", "leads.generator_name"],
        missingEnums: ["document_kind"],
        missingEnumValues: [],
      }),
      "consertar",
    );
  });

  it("conserta quando só uma parte conhecida ainda falta", () => {
    assert.equal(decideRepair({ ...nada, missingColumns: ["leads.generator_name"] }), "consertar");
  });

  it("não mexe quando falta algo que não conhece, mesmo junto do que conhece", () => {
    assert.equal(
      decideRepair({ ...nada, missingTables: ["lead_documents", "leads"] }),
      "desconhecido",
    );
    assert.equal(decideRepair({ ...nada, missingColumns: ["leads.phone"] }), "desconhecido");
    assert.equal(decideRepair({ ...nada, missingEnums: ["lead_stage"] }), "desconhecido");
    assert.equal(
      decideRepair({ ...nada, missingEnumValues: ["document_kind: fatura"] }),
      "desconhecido",
    );
  });
});
