/**
 * Compara o esquema que o código usa com o que existe no banco. Só nomes de
 * tabela, coluna e tipo enumerado (e os valores fixos desses tipos, que são
 * constantes do código): nenhuma linha de dado passa por aqui.
 */
export interface SchemaShape {
  tables: Record<string, string[]>;
  enums: Record<string, string[]>;
}

export interface SchemaGaps {
  missingTables: string[];
  missingColumns: string[];
  missingEnums: string[];
  missingEnumValues: string[];
}

export function compareSchema(expected: SchemaShape, found: SchemaShape): SchemaGaps {
  const gaps: SchemaGaps = {
    missingTables: [],
    missingColumns: [],
    missingEnums: [],
    missingEnumValues: [],
  };
  for (const table of Object.keys(expected.tables).sort()) {
    const columns = found.tables[table];
    if (!columns) {
      gaps.missingTables.push(table);
      continue;
    }
    const have = new Set(columns);
    for (const column of expected.tables[table]) {
      if (!have.has(column)) gaps.missingColumns.push(`${table}.${column}`);
    }
  }
  for (const name of Object.keys(expected.enums).sort()) {
    const values = found.enums[name];
    if (!values) {
      gaps.missingEnums.push(name);
      continue;
    }
    const have = new Set(values);
    for (const value of expected.enums[name]) {
      if (!have.has(value)) gaps.missingEnumValues.push(`${name}: ${value}`);
    }
  }
  return gaps;
}
