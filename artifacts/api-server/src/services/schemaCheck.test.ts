import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareSchema, type SchemaShape } from "./schemaCheck.ts";

const esperado: SchemaShape = {
  tables: {
    leads: ["id", "name", "contract_years", "generator_name"],
    lead_documents: ["id", "lead_id"],
  },
  enums: {
    lead_stage: ["new", "won"],
    document_kind: ["bill"],
  },
};

describe("conferência do esquema que o código espera contra o banco", () => {
  it("não aponta nada quando o banco tem tudo o que o código usa", () => {
    assert.deepEqual(compareSchema(esperado, esperado), {
      missingTables: [],
      missingColumns: [],
      missingEnums: [],
      missingEnumValues: [],
    });
  });

  it("aponta a coluna que o código usa e o banco não tem", () => {
    const banco: SchemaShape = {
      tables: { leads: ["id", "name"], lead_documents: ["id", "lead_id"] },
      enums: esperado.enums,
    };
    assert.deepEqual(compareSchema(esperado, banco).missingColumns, [
      "leads.contract_years",
      "leads.generator_name",
    ]);
  });

  it("aponta a tabela inteira que falta, sem repetir as colunas dela", () => {
    const banco: SchemaShape = {
      tables: { leads: esperado.tables.leads },
      enums: esperado.enums,
    };
    const resultado = compareSchema(esperado, banco);
    assert.deepEqual(resultado.missingTables, ["lead_documents"]);
    assert.deepEqual(resultado.missingColumns, []);
  });

  it("aponta o tipo enumerado que falta e o valor que falta num tipo existente", () => {
    const banco: SchemaShape = {
      tables: esperado.tables,
      enums: { lead_stage: ["new"] },
    };
    const resultado = compareSchema(esperado, banco);
    assert.deepEqual(resultado.missingEnums, ["document_kind"]);
    assert.deepEqual(resultado.missingEnumValues, ["lead_stage: won"]);
  });

  it("ignora o que o banco tem a mais", () => {
    const banco: SchemaShape = {
      tables: { ...esperado.tables, leads: [...esperado.tables.leads, "coluna_antiga"], outra: ["id"] },
      enums: { ...esperado.enums, extra: ["a"], lead_stage: ["new", "won", "lost"] },
    };
    assert.deepEqual(compareSchema(esperado, banco), {
      missingTables: [],
      missingColumns: [],
      missingEnums: [],
      missingEnumValues: [],
    });
  });
});
