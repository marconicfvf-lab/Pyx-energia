import { eq } from "drizzle-orm";
import {
  auditar,
  empresasTable,
  type Acesso,
  type ConfiguracoesEmpresa,
  type MarcaEmpresa,
} from "@workspace/db";

export interface AjustesDaEmpresa {
  marca: MarcaEmpresa;
  configuracoes: ConfiguracoesEmpresa;
}

export async function lerEmpresaAtiva(acesso: Acesso) {
  return acesso.run(async (tx) => {
    const [empresa] = await tx
      .select({ id: empresasTable.id, nome: empresasTable.nome, slug: empresasTable.slug, marca: empresasTable.marca, configuracoes: empresasTable.configuracoes })
      .from(empresasTable)
      .where(eq(empresasTable.id, acesso.empresaId));
    return empresa ?? null;
  });
}

export async function alterarAjustes(
  acesso: Acesso,
  mudanca: { marca?: MarcaEmpresa; configuracoes?: ConfiguracoesEmpresa },
): Promise<AjustesDaEmpresa> {
  return acesso.run(async (tx) => {
    const [atual] = await tx
      .select({ marca: empresasTable.marca, configuracoes: empresasTable.configuracoes })
      .from(empresasTable)
      .where(eq(empresasTable.id, acesso.empresaId))
      .for("update");
    if (!atual) throw new Error("Empresa não encontrada");
    const antes: Partial<AjustesDaEmpresa> = {};
    const depois: Partial<AjustesDaEmpresa> = {};
    if (mudanca.marca) {
      antes.marca = atual.marca;
      depois.marca = mudanca.marca;
    }
    if (mudanca.configuracoes) {
      antes.configuracoes = atual.configuracoes;
      depois.configuracoes = mudanca.configuracoes;
    }
    const [nova] = await tx
      .update(empresasTable)
      .set(depois)
      .where(eq(empresasTable.id, acesso.empresaId))
      .returning({ marca: empresasTable.marca, configuracoes: empresasTable.configuracoes });
    await auditar(acesso, tx, {
      acao: "empresa.alterada",
      entidade: "empresa",
      entidadeId: acesso.empresaId,
      antes,
      depois,
    });
    return nova;
  });
}
