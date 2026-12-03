import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Acesso } from "@workspace/db";
import { criarEmpresa, iniciarBanco, vincularUsuario, type BancoDeTeste } from "./apoio";

type Funil = typeof import("../src/services/funil");
type Bd = typeof import("@workspace/db");
type Etapa = import("@workspace/db").LeadEtapa;

describe("serviço do funil", () => {
  let banco: BancoDeTeste;
  let bd: Bd;
  let funil: Funil;
  let empresaId: number;
  let admin: Acesso;
  let sistema: Acesso;
  let membroId: number;
  let entidadeId: number;
  let sequencia = 0;

  beforeAll(async () => {
    banco = await iniciarBanco();
    vi.resetModules();
    bd = await import("@workspace/db");
    funil = await import("../src/services/funil");
    empresaId = await criarEmpresa(banco, "funil");
    const vinculo = await vincularUsuario(banco, "user_funil", empresaId, "administrador");
    membroId = vinculo.membroId;
    admin = bd.acessoUsuario({
      empresaId,
      usuarioId: vinculo.usuarioId,
      membroId,
      perfil: "administrador",
      somenteLeitura: false,
    });
    sistema = bd.acessoSistema(empresaId);
    const { rows } = await banco.sql.query(
      "insert into entidades_faturadoras (empresa_id, nome, tipo) values ($1, 'Própria', 'propria') returning id",
      [empresaId],
    );
    entidadeId = rows[0].id;
  });

  afterAll(async () => {
    await bd.encerrarConexoes();
    await banco.destruir();
    vi.unstubAllGlobals();
  });

  async function criarLead(etapa: Etapa = "novo_lead", comCliente = false): Promise<number> {
    sequencia++;
    const { rows } = await banco.sql.query(
      "insert into leads (empresa_id, name, phone, etapa) values ($1, $2, $3, $4) returning id",
      [empresaId, `Lead ${sequencia}`, `+55819${String(sequencia).padStart(8, "0")}`, etapa],
    );
    const leadId = rows[0].id as number;
    if (comCliente) {
      await banco.sql.query(
        `insert into clientes (empresa_id, tipo_pessoa, nome, cpf_cnpj, entidade_faturadora_id, lead_id)
         values ($1, 'fisica', $2, $3, $4, $5)`,
        [empresaId, `Cliente ${sequencia}`, String(10_000_000_000 + sequencia), entidadeId, leadId],
      );
    }
    return leadId;
  }

  const lerLead = async (id: number) =>
    (await banco.sql.query("select etapa, motivo_perda from leads where id = $1", [id])).rows[0];
  const situacaoDoCliente = async (leadId: number) =>
    (await banco.sql.query("select situacao from clientes where lead_id = $1", [leadId])).rows[0].situacao;
  const atividades = async (leadId: number) =>
    (await banco.sql.query("select type, content, autor_membro_id from activities where lead_id = $1 order by id", [leadId]))
      .rows;
  const auditorias = async (leadId: number) =>
    (await banco.sql.query("select * from auditoria where acao = 'lead.etapa' and entidade_id = $1", [String(leadId)]))
      .rows;

  it("mudarEtapa grava etapa, atividade e auditoria", async () => {
    const leadId = await criarLead();
    const lead = await admin.run((tx) => funil.mudarEtapa(admin, tx, leadId, { etapa: "proposta_enviada" }));
    expect(lead?.etapa).toBe("proposta_enviada");
    expect((await lerLead(leadId)).etapa).toBe("proposta_enviada");

    const ativ = await atividades(leadId);
    expect(ativ).toEqual([
      { type: "mudanca_etapa", content: "Etapa alterada de Novo lead para Proposta enviada.", autor_membro_id: membroId },
    ]);
    const aud = await auditorias(leadId);
    expect(aud).toHaveLength(1);
    expect(aud[0].antes.etapa).toBe("novo_lead");
    expect(aud[0].depois.etapa).toBe("proposta_enviada");
  });

  it("mudarEtapa para a mesma etapa não grava nada", async () => {
    const leadId = await criarLead();
    const lead = await admin.run((tx) => funil.mudarEtapa(admin, tx, leadId, { etapa: "novo_lead" }));
    expect(lead?.etapa).toBe("novo_lead");
    expect(await atividades(leadId)).toHaveLength(0);
    expect(await auditorias(leadId)).toHaveLength(0);
  });

  it("a situação do cliente acompanha a etapa", async () => {
    const leadId = await criarLead("assinatura", true);
    await admin.run((tx) => funil.mudarEtapa(admin, tx, leadId, { etapa: "cliente_ativo" }));
    expect(await situacaoDoCliente(leadId)).toBe("ativo");
    await admin.run((tx) => funil.mudarEtapa(admin, tx, leadId, { etapa: "assinatura" }));
    expect(await situacaoDoCliente(leadId)).toBe("em_adesao");
    await admin.run((tx) => funil.mudarEtapa(admin, tx, leadId, { etapa: "cliente_ativo" }));
    await admin.run((tx) => funil.mudarEtapa(admin, tx, leadId, { etapa: "perdido", motivoPerda: "Outro" }));
    expect(await situacaoDoCliente(leadId)).toBe("inativo");
    expect((await lerLead(leadId)).motivo_perda).toBe("Outro");
  });

  it("ao sair de cliente_ativo, só um cliente ativo muda; inativo e em_adesao ficam como estão", async () => {
    for (const situacao of ["inativo", "em_adesao"]) {
      for (const destino of [{ etapa: "assinatura" }, { etapa: "perdido", motivoPerda: "Outro" }] as const) {
        const leadId = await criarLead("cliente_ativo", true);
        await banco.sql.query("update clientes set situacao = $2 where lead_id = $1", [leadId, situacao]);
        await admin.run((tx) => funil.mudarEtapa(admin, tx, leadId, destino));
        expect(await situacaoDoCliente(leadId), `${situacao} -> ${destino.etapa}`).toBe(situacao);
        expect((await lerLead(leadId)).etapa).toBe(destino.etapa);
      }
    }
  });

  it("mudança sem cliente_ativo não mexe no cliente vinculado", async () => {
    const aberto = await criarLead("proposta_enviada", true);
    await banco.sql.query("update clientes set situacao = 'inativo' where lead_id = $1", [aberto]);
    await admin.run((tx) => funil.mudarEtapa(admin, tx, aberto, { etapa: "assinatura" }));
    expect(await situacaoDoCliente(aberto)).toBe("inativo");

    const perdido = await criarLead("assinatura", true);
    await admin.run((tx) => funil.mudarEtapa(admin, tx, perdido, { etapa: "perdido", motivoPerda: "Outro" }));
    expect(await situacaoDoCliente(perdido)).toBe("em_adesao");
    await admin.run((tx) => funil.mudarEtapa(admin, tx, perdido, { etapa: "novo_lead" }));
    expect(await situacaoDoCliente(perdido)).toBe("em_adesao");
  });

  it("motivo fora da lista da empresa lança e não grava nada", async () => {
    const leadId = await criarLead();
    await expect(
      admin.run((tx) => funil.mudarEtapa(admin, tx, leadId, { etapa: "perdido", motivoPerda: "Inventado" })),
    ).rejects.toMatchObject({ codigo: "motivo_invalido" });
    expect((await lerLead(leadId)).etapa).toBe("novo_lead");
    expect(await atividades(leadId)).toHaveLength(0);
    expect(await auditorias(leadId)).toHaveLength(0);
  });

  it("cliente_ativo sem cliente vinculado é recusado", async () => {
    const leadId = await criarLead("assinatura");
    await expect(admin.run((tx) => funil.mudarEtapa(admin, tx, leadId, { etapa: "cliente_ativo" }))).rejects.toMatchObject(
      { codigo: "cliente_obrigatorio" },
    );
    expect((await lerLead(leadId)).etapa).toBe("assinatura");
  });

  it("lead inexistente devolve null", async () => {
    const lead = await admin.run((tx) => funil.mudarEtapa(admin, tx, 999_999, { etapa: "fatura_recebida" }));
    expect(lead).toBeNull();
  });

  it("perdido sem motivo lança e não grava nada", async () => {
    const leadId = await criarLead();
    await expect(admin.run((tx) => funil.mudarEtapa(admin, tx, leadId, { etapa: "perdido" }))).rejects.toMatchObject({
      codigo: "motivo_obrigatorio",
    });
    expect((await lerLead(leadId)).etapa).toBe("novo_lead");
    expect(await atividades(leadId)).toHaveLength(0);
    expect(await auditorias(leadId)).toHaveLength(0);
  });

  it("a auditoria não leva a observação da perda", async () => {
    const leadId = await criarLead();
    await admin.run((tx) =>
      funil.mudarEtapa(admin, tx, leadId, { etapa: "perdido", motivoPerda: "Outro", observacaoPerda: "texto livre" }),
    );
    const aud = await auditorias(leadId);
    expect(JSON.stringify(aud[0])).not.toContain("observacao");
    expect(JSON.stringify(aud[0])).not.toContain("texto livre");
  });

  const lerLeadCompleto = async (id: number) => {
    const { rows } = await banco.sql.query("select * from leads where id = $1", [id]);
    return rows[0];
  };

  async function robo(leadId: number, etapa: Etapa): Promise<boolean> {
    const { rows } = await banco.sql.query("select id from leads where id = $1", [leadId]);
    expect(rows).toHaveLength(1);
    return sistema.run(async (tx) => {
      const [lead] = await tx.select().from(bd.leadsTable).where(eq(bd.leadsTable.id, leadId));
      return funil.avancarPeloRobo(sistema, tx, lead, etapa);
    });
  }

  it("avancarPeloRobo avança etapa aberta com auditoria do sistema", async () => {
    const leadId = await criarLead("novo_lead");
    expect(await robo(leadId, "fatura_recebida")).toBe(true);
    expect((await lerLead(leadId)).etapa).toBe("fatura_recebida");
    expect((await atividades(leadId))[0]).toMatchObject({
      content: "Etapa alterada de Novo lead para Fatura recebida pelo robô.",
      autor_membro_id: null,
    });
    const aud = await auditorias(leadId);
    expect(aud).toHaveLength(1);
    expect(aud[0].perfil).toBe("sistema");
  });

  it("avancarPeloRobo não volta etapa", async () => {
    const leadId = await criarLead("proposta_enviada");
    expect(await robo(leadId, "fatura_recebida")).toBe(false);
    expect((await lerLead(leadId)).etapa).toBe("proposta_enviada");
    expect(await atividades(leadId)).toHaveLength(0);
    expect(await auditorias(leadId)).toHaveLength(0);
  });

  it("avancarPeloRobo não mexe em perdido nem cliente_ativo", async () => {
    const perdido = await criarLead("perdido");
    const ativo = await criarLead("cliente_ativo", true);
    expect(await robo(perdido, "fatura_recebida")).toBe(false);
    expect(await robo(ativo, "assinatura")).toBe(false);
    expect((await lerLead(perdido)).etapa).toBe("perdido");
    expect((await lerLead(ativo)).etapa).toBe("cliente_ativo");
    expect(await auditorias(perdido)).toHaveLength(0);
    expect(await auditorias(ativo)).toHaveLength(0);
  });

  it("avancarPeloRobo decide pela linha relida, não pela cópia velha do lead", async () => {
    const leadId = await criarLead("novo_lead");
    const velho = await lerLeadCompleto(leadId);
    await banco.sql.query("update leads set etapa = 'assinatura' where id = $1", [leadId]);
    const avancou = await sistema.run((tx) =>
      funil.avancarPeloRobo(sistema, tx, { ...velho, etapa: "novo_lead" } as never, "fatura_recebida"),
    );
    expect(avancou).toBe(false);
    expect((await lerLead(leadId)).etapa).toBe("assinatura");
  });
});
