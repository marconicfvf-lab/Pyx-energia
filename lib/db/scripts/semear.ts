import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { mensagemSegura, urlDeFerramenta } from "../src/ferramentas-do-banco";
import {
  CONFIGURACOES_PADRAO,
  type ConfiguracoesEmpresa,
  type MarcaEmpresa,
} from "../src/schema/empresas";

// Dados de exemplo para desenvolver e conferir as telas. Tudo aqui é fictício: e-mails em
// exemplo.test, telefones com DDD 20 (que não existe no Brasil) e CPF/CNPJ gerados com dígitos
// verificadores válidos (nunca digitados). Roda como dono das tabelas, em uma transação, e
// pode rodar de novo sem duplicar nada.

export const MARCA_DE_EXEMPLO = "exemplo";

export class ErroDeSemeadura extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroDeSemeadura";
  }
}

export interface OpcoesDeSemeadura {
  /** Valor de PERMITIR_DADOS_DE_EXEMPLO: só "1" libera. */
  permitir?: string;
  /** Acrescenta 300 leads de exemplo na PYX, para testar listas e cartões grandes. */
  muitos?: boolean;
}

export interface ResumoDaSemeadura {
  empresas: number;
  leads: number;
  clientes: number;
  usuarios: number;
}

type Etapa =
  | "novo_lead"
  | "fatura_recebida"
  | "proposta_enviada"
  | "assinatura"
  | "cliente_ativo"
  | "perdido";
type Perfil = "administrador" | "vendedor" | "gerador" | "cliente";

const DIA_MS = 86_400_000;
const diasAtras = (dias: number): Date => new Date(Date.now() - dias * DIA_MS);
const diasAFrente = (dias: number): Date => new Date(Date.now() + dias * DIA_MS);

// ---------------------------------------------------------------- documentos gerados

/** Dígito verificador do módulo 11 sobre `digitos`, com os pesos dados. */
function digito(digitos: number[], pesos: number[]): number {
  const soma = digitos.reduce((acc, d, i) => acc + d * pesos[i]!, 0);
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** CPF válido calculado a partir de uma semente; nunca é o de uma pessoa escolhida. */
export function gerarCpf(semente: number): string {
  const base = String(500_000_000 + semente * 7_919)
    .padStart(9, "0")
    .slice(-9)
    .split("")
    .map(Number);
  const d1 = digito(base, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = digito([...base, d1], [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return [...base, d1, d2].join("");
}

/** CNPJ válido calculado a partir de uma semente; filial 0001. */
export function gerarCnpj(semente: number): string {
  const raiz = String(60_000_000 + semente * 104_729)
    .padStart(8, "0")
    .slice(-8)
    .split("")
    .map(Number);
  const base = [...raiz, 0, 0, 0, 1];
  const d1 = digito(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = digito([...base, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return [...base, d1, d2].join("");
}

/**
 * Telefone fictício: 55 20 99999 NNNN. O DDD 20 não existe no Brasil (os de São Paulo vão de 11
 * a 19 e o 21 é do Rio), então o número não é de ninguém; mesmo assim, a validação do servidor
 * (DDD de 11 em diante, 10 ou 11 dígitos) e a do front (só o tamanho) aceitam.
 */
const telefone = (n: number): string => `552099999${String(n).padStart(4, "0")}`;

// ---------------------------------------------------------------- conteúdo

const NOME_PLANO_PYX = "Exemplo (limite de 5 clientes)";
const NOME_PLANO_DEMO = "Demonstração (sem limites)";

const MARCA_DEMONSTRACAO: MarcaEmpresa = {
  nomeExibicao: "Demonstração",
  corPrimaria: "#7A1F5C",
  corFundo: "#FFFFFF",
  // Clara de propósito: serve para conferir o contraste do texto sobre a cor de destaque.
  corDestaque: "#FFF3B0",
  feitoComPyx: true,
};

const CONFIGURACOES_DEMONSTRACAO: ConfiguracoesEmpresa = {
  ...CONFIGURACOES_PADRAO,
  estadosAtendidos: ["SP", "MG", "RJ"],
};

interface UsuarioDeDesenvolvimento {
  clerk: string;
  nome: string;
  superAdmin?: boolean;
  vinculos: Array<{ empresa: "pyx" | "demonstracao"; perfil: Perfil }>;
}

// O e-mail é o que o Clerk falso de dev.ts devolve: o identificador em minúsculas, sem
// pontuação, em exemplo.test. Assim o usuário já existe e resolve sem passar por convite.
const emailDeDesenvolvimento = (clerk: string): string =>
  `${clerk.toLowerCase().replace(/[^a-z0-9]/g, "") || "usuario"}@exemplo.test`;

const USUARIOS: UsuarioDeDesenvolvimento[] = [
  { clerk: "dev_admin", nome: "Admin Exemplo", vinculos: [{ empresa: "pyx", perfil: "administrador" }] },
  { clerk: "dev_vendedor1", nome: "Vendedor Um Exemplo", vinculos: [{ empresa: "pyx", perfil: "vendedor" }] },
  { clerk: "dev_vendedor2", nome: "Vendedor Dois Exemplo", vinculos: [{ empresa: "pyx", perfil: "vendedor" }] },
  { clerk: "dev_gerador", nome: "Gerador Exemplo", vinculos: [{ empresa: "pyx", perfil: "gerador" }] },
  // Super administrador pela lista SUPER_ADMIN_EMAILS (devsuper@exemplo.test), com vínculo na PYX.
  {
    clerk: "dev_super",
    nome: "Super Admin Exemplo",
    superAdmin: true,
    vinculos: [{ empresa: "pyx", perfil: "administrador" }],
  },
  { clerk: "dev_sem_vinculo", nome: "Sem Vínculo Exemplo", vinculos: [] },
  {
    clerk: "dev_duas_empresas",
    nome: "Duas Empresas Exemplo",
    vinculos: [
      { empresa: "pyx", perfil: "administrador" },
      { empresa: "demonstracao", perfil: "administrador" },
    ],
  },
];

interface GeradorDeExemplo {
  nome: string;
  semente: number;
  margem: number;
  piso: number;
  usinas: Array<{ nome: string; uf: string; distribuidora: string; kwp: number; geracao: number; livre: number }>;
}

const GERADORES_PYX: GeradorDeExemplo[] = [
  {
    nome: "Conecta",
    semente: 11,
    margem: 30,
    piso: 3,
    usinas: [
      { nome: "Usina Conecta Petrolina", uf: "PE", distribuidora: "Neoenergia Pernambuco", kwp: 2500, geracao: 380_000, livre: 120_000 },
      { nome: "Usina Conecta Sobral", uf: "CE", distribuidora: "Enel Ceará", kwp: 1800, geracao: 270_000, livre: 90_000 },
    ],
  },
  {
    nome: "Joa",
    semente: 12,
    margem: 30,
    piso: 3,
    usinas: [
      { nome: "Usina Joa Caruaru", uf: "PE", distribuidora: "Neoenergia Pernambuco", kwp: 3200, geracao: 480_000, livre: 200_000 },
      { nome: "Usina Joa Juazeiro", uf: "BA", distribuidora: "Neoenergia Coelba", kwp: 1500, geracao: 225_000, livre: 60_000 },
    ],
  },
  {
    nome: "Altis",
    semente: 13,
    margem: 40,
    piso: 5,
    usinas: [
      { nome: "Usina Altis Mossoró", uf: "RN", distribuidora: "Neoenergia Cosern", kwp: 4000, geracao: 610_000, livre: 250_000 },
      { nome: "Usina Altis Barreiras", uf: "BA", distribuidora: "Neoenergia Coelba", kwp: 2200, geracao: 330_000, livre: 110_000 },
    ],
  },
];

const GERADORES_DEMONSTRACAO: GeradorDeExemplo[] = [
  {
    nome: "Gerador Demonstração",
    semente: 21,
    margem: 25,
    piso: 2,
    usinas: [
      { nome: "Usina Demonstração Campinas", uf: "SP", distribuidora: "CPFL Paulista", kwp: 1200, geracao: 180_000, livre: 70_000 },
    ],
  },
];

type Responsavel = "dev_vendedor1" | "dev_vendedor2" | "dev_admin" | "dev_duas_empresas" | null;

interface LeadDeExemplo {
  nome: string;
  etapa: Etapa;
  responsavel: Responsavel;
  /** Dias desde a última movimentação; a empresa considera parado quem passa de 3. */
  dias: number;
  cidade: string;
  uf: string;
  distribuidora: string;
  conta: number;
  segmento: string;
  origem: string;
  motivoPerda?: string;
}

const lead = (
  nome: string,
  etapa: Etapa,
  responsavel: Responsavel,
  dias: number,
  cidade: string,
  uf: string,
  distribuidora: string,
  conta: number,
  segmento: string,
  origem: string,
  motivoPerda?: string,
): LeadDeExemplo => ({ nome, etapa, responsavel, dias, cidade, uf, distribuidora, conta, segmento, origem, motivoPerda });

const PE = "Neoenergia Pernambuco";
const CE = "Enel Ceará";
const BA = "Neoenergia Coelba";

// 24 leads nas seis etapas: 5 parados (dias > 3 em etapa aberta) e 4 sem responsável.
const LEADS_PYX: LeadDeExemplo[] = [
  lead("Padaria Pão Dourado", "novo_lead", "dev_vendedor1", 0, "Recife", "PE", PE, 2400, "mercado", "site"),
  lead("Clínica Vida Plena", "novo_lead", null, 1, "Olinda", "PE", PE, 5200, "clinica", "anúncio"),
  lead("Farmácia Santa Luzia", "novo_lead", "dev_vendedor2", 6, "Jaboatão dos Guararapes", "PE", PE, 3100, "farmacia", "indicação"),
  lead("Mercadinho Boa Compra", "novo_lead", null, 8, "Paulista", "PE", PE, 1900, "mercado", "WhatsApp"),
  lead("Escola Pequeno Aprendiz", "novo_lead", "dev_vendedor1", 1, "Fortaleza", "CE", CE, 4300, "outro", "anúncio"),
  lead("Restaurante Sabor do Mar", "novo_lead", "dev_vendedor2", 2, "Recife", "PE", PE, 6100, "outro", "campanha"),
  lead("Supermercado Bom Preço Norte", "fatura_recebida", "dev_vendedor1", 1, "Recife", "PE", PE, 18_500, "mercado", "site"),
  lead("Academia Corpo em Movimento", "fatura_recebida", "dev_vendedor2", 7, "Caruaru", "PE", PE, 7200, "outro", "vendedor"),
  lead("Hotel Brisa do Litoral", "fatura_recebida", "dev_admin", 0, "Porto de Galinhas", "PE", PE, 22_000, "outro", "indicação"),
  lead("Oficina Mecânica Irmãos Lima", "fatura_recebida", null, 2, "Camaragibe", "PE", PE, 2800, "outro", "site"),
  lead("Laboratório de Análises Clínicas do Recife", "proposta_enviada", "dev_vendedor1", 1, "Recife", "PE", PE, 14_800, "clinica", "anúncio"),
  lead("Lavanderia Água Clara", "proposta_enviada", "dev_vendedor2", 9, "Fortaleza", "CE", CE, 5600, "outro", "WhatsApp"),
  lead("Padaria e Confeitaria Doce Manhã", "proposta_enviada", "dev_vendedor1", 0, "Salvador", "BA", BA, 3900, "mercado", "site"),
  lead("Clínica Odontológica Sorriso Real", "proposta_enviada", null, 1, "Recife", "PE", PE, 4700, "clinica", "campanha"),
  lead("Supermercado Nordeste Atacado", "assinatura", "dev_vendedor2", 2, "Caruaru", "PE", PE, 31_000, "mercado", "vendedor"),
  lead("Cooperativa de Pequenos Produtores do Agreste Pernambucano", "assinatura", "dev_vendedor1", 5, "Garanhuns", "PE", PE, 9800, "outro", "indicação"),
  lead("Farmácia Popular Centro", "assinatura", "dev_vendedor2", 1, "Recife", "PE", PE, 3600, "farmacia", "site"),
  lead("Mercado Central de Carnes", "cliente_ativo", "dev_vendedor1", 12, "Recife", "PE", PE, 8700, "mercado", "indicação"),
  lead("Clínica Pediátrica Crescer", "cliente_ativo", "dev_vendedor2", 15, "Fortaleza", "CE", CE, 6900, "clinica", "anúncio"),
  lead("Padaria Trigo Fino", "cliente_ativo", "dev_vendedor1", 20, "Olinda", "PE", PE, 2700, "mercado", "site"),
  lead("Escola Técnica Futuro", "cliente_ativo", "dev_admin", 11, "Salvador", "BA", BA, 12_400, "outro", "vendedor"),
  lead("Farmácia Bem Viver", "cliente_ativo", "dev_vendedor2", 18, "Recife", "PE", PE, 3300, "farmacia", "WhatsApp"),
  lead("Restaurante Panela Cheia", "perdido", "dev_vendedor1", 14, "Recife", "PE", PE, 5100, "outro", "site", "Preço"),
  lead("Loja de Roupas Estilo Fino", "perdido", "dev_vendedor2", 25, "Paulista", "PE", PE, 2100, "outro", "campanha", "Sem resposta"),
];

const LEADS_DEMONSTRACAO: LeadDeExemplo[] = [
  lead("Casa de Repouso Bom Retiro", "novo_lead", "dev_duas_empresas", 0, "Campinas", "SP", "CPFL Paulista", 8800, "outro", "site"),
  lead("Panificadora Estrela do Sul", "novo_lead", null, 1, "Sorocaba", "SP", "CPFL Paulista", 3200, "mercado", "anúncio"),
  lead("Clínica de Fisioterapia Movimento", "fatura_recebida", "dev_duas_empresas", 2, "Campinas", "SP", "CPFL Paulista", 5400, "clinica", "indicação"),
  lead("Farmácia Saúde e Vida", "proposta_enviada", "dev_duas_empresas", 6, "Campinas", "SP", "CPFL Paulista", 4100, "farmacia", "WhatsApp"),
  lead("Mercado do Bairro Alto", "assinatura", "dev_duas_empresas", 1, "Valinhos", "SP", "CPFL Paulista", 9100, "mercado", "vendedor"),
  lead("Escola Infantil Pequenos Passos", "cliente_ativo", "dev_duas_empresas", 9, "Campinas", "SP", "CPFL Paulista", 6300, "outro", "site"),
  lead("Churrascaria Fogo de Chão Paulista", "perdido", "dev_duas_empresas", 17, "Campinas", "SP", "CPFL Paulista", 7700, "outro", "campanha", "Fechou com outra empresa"),
];

/** Notas, tarefas, conversa e documentos pendurados em alguns leads da PYX (pelo nome). */
const NOTAS: Record<string, Array<{ dias: number; autor: Responsavel; texto: string }>> = {
  "Padaria Pão Dourado": [
    { dias: 0, autor: "dev_vendedor1", texto: "Primeiro contato por telefone. Dono pediu para enviarmos a fatura de janeiro." },
  ],
  "Farmácia Santa Luzia": [
    { dias: 6, autor: "dev_vendedor2", texto: "Ligação sem resposta. Tentar de novo no fim da tarde." },
    { dias: 7, autor: "dev_vendedor2", texto: "Indicação do cliente Mercado Central de Carnes." },
  ],
  "Supermercado Bom Preço Norte": [
    { dias: 2, autor: "dev_vendedor1", texto: "Fatura recebida pelo WhatsApp. Consumo alto no horário de ponta." },
    { dias: 1, autor: "dev_admin", texto: "Priorizar: conta acima de R$ 18 mil por mês." },
  ],
  "Laboratório de Análises Clínicas do Recife": [
    { dias: 3, autor: "dev_vendedor1", texto: "Proposta enviada com desconto de 18%. Aguardando o sócio." },
  ],
  "Cooperativa de Pequenos Produtores do Agreste Pernambucano": [
    { dias: 5, autor: "dev_vendedor1", texto: "Contrato em análise na diretoria. Reunião marcada, mas ninguém retornou desde então." },
  ],
  "Mercado Central de Carnes": [
    { dias: 12, autor: "dev_vendedor1", texto: "Contrato assinado e usina definida. Cliente já recebe o crédito." },
  ],
};

const TAREFAS: Record<string, Array<{ titulo: string; vence: number; concluida?: boolean }>> = {
  "Padaria Pão Dourado": [{ titulo: "Enviar a fatura de exemplo e confirmar o contato", vence: 1 }],
  "Farmácia Santa Luzia": [{ titulo: "Ligar de novo para a proprietária", vence: -3 }],
  "Academia Corpo em Movimento": [{ titulo: "Cobrar a fatura de dezembro", vence: -4 }],
  "Laboratório de Análises Clínicas do Recife": [{ titulo: "Retomar a proposta com o sócio", vence: 0 }],
  "Padaria e Confeitaria Doce Manhã": [{ titulo: "Enviar a proposta revisada", vence: -1, concluida: true }],
  "Supermercado Nordeste Atacado": [{ titulo: "Conferir a assinatura do contrato", vence: 1 }],
  "Cooperativa de Pequenos Produtores do Agreste Pernambucano": [
    { titulo: "Perguntar à diretoria se o contrato foi aprovado", vence: -5 },
  ],
};

const CONVERSA = {
  lead: "Supermercado Bom Preço Norte",
  mensagens: [
    { sentido: "entrada" as const, doAgente: false, dias: 2, corpo: "Oi, vi o anúncio de energia por assinatura. Como funciona?" },
    { sentido: "saida" as const, doAgente: true, dias: 2, corpo: "Olá! Você paga menos pela mesma energia, sem instalar nada. Pode me enviar uma foto da sua conta de luz?" },
    { sentido: "entrada" as const, doAgente: false, dias: 2, corpo: "Mando agora." },
    { sentido: "saida" as const, doAgente: false, dias: 1, corpo: "Recebi a fatura. Vou preparar a proposta e já te retorno." },
  ],
};

// Um PNG de 1x1 pixel e um PDF mínimo: bastam para a tela de documentos listar e abrir arquivos.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);
const PDF_MINIMO = Buffer.from(
  "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
  "latin1",
);

const DOCUMENTOS = [
  { lead: "Supermercado Bom Preço Norte", tipo: "fatura", mime: "image/png", arquivo: "fatura-exemplo.png", legenda: "Fatura de janeiro", conteudo: PNG_1X1 },
  { lead: "Laboratório de Análises Clínicas do Recife", tipo: "documento", mime: "application/pdf", arquivo: "contrato-social-exemplo.pdf", legenda: "Contrato social", conteudo: PDF_MINIMO },
] as const;

/** Avisos de contato repetido: quem pediu e sobre qual lead (de outra carteira). */
const AVISOS: Array<{ lead: string; solicitante: Responsavel }> = [
  { lead: "Padaria Pão Dourado", solicitante: "dev_vendedor2" },
  { lead: "Hotel Brisa do Litoral", solicitante: "dev_vendedor1" },
];

// "Muitos": nomes longos para testar quebra de linha e corte em cartões e listas.
const PRIMEIROS = ["Supermercados", "Comercial", "Distribuidora", "Clínica", "Farmácia", "Restaurante", "Panificadora", "Cooperativa", "Laboratório", "Hotel"];
const SOBRENOMES = ["Albuquerque", "Cavalcanti", "Vasconcelos", "Montenegro", "Nascimento", "Bezerra", "Guimarães", "Lacerda", "Siqueira", "Figueiredo"];
const COMPLEMENTOS = [
  "de Alimentos e Bebidas",
  "Comércio Varejista de Produtos Naturais e Congelados",
  "Serviços Médicos e Diagnóstico por Imagem",
  "Atacado e Distribuição de Materiais de Construção",
  "Hospedagem e Eventos do Litoral Norte",
  "",
];
const ETAPAS_MUITOS: Etapa[] = ["novo_lead", "fatura_recebida", "proposta_enviada", "assinatura", "perdido"];
const TOTAL_MUITOS = 300;

function leadsMuitos(): LeadDeExemplo[] {
  const responsaveis: Responsavel[] = ["dev_vendedor1", "dev_vendedor2", "dev_admin", "dev_vendedor1", "dev_vendedor2"];
  return Array.from({ length: TOTAL_MUITOS }, (_, i) => {
    const etapa = ETAPAS_MUITOS[(i * 7 + (i >> 3)) % ETAPAS_MUITOS.length]!;
    const nome = [
      PRIMEIROS[i % PRIMEIROS.length],
      SOBRENOMES[(i >> 1) % SOBRENOMES.length],
      "e",
      SOBRENOMES[(i * 3 + 1) % SOBRENOMES.length],
      COMPLEMENTOS[i % COMPLEMENTOS.length],
      `Ltda ${i + 1}`,
    ]
      .filter(Boolean)
      .join(" ");
    return lead(
      nome,
      etapa,
      i % 10 === 9 ? null : responsaveis[i % responsaveis.length]!,
      i % 13,
      "Recife",
      "PE",
      PE,
      1500 + (i % 40) * 350,
      "outro",
      CONFIGURACOES_PADRAO.origensLead[i % CONFIGURACOES_PADRAO.origensLead.length]!,
      etapa === "perdido" ? "Outro" : undefined,
    );
  });
}

// ---------------------------------------------------------------- gravação

class Semeadora {
  readonly leadIds = new Map<string, number>();
  private readonly telefones = new Map<string, string>();

  constructor(private readonly c: pg.Client) {}

  private async uma<T extends pg.QueryResultRow>(texto: string, parametros: unknown[] = []): Promise<T | undefined> {
    return (await this.c.query<T>(texto, parametros)).rows[0];
  }

  private async plano(nome: string, limiteUsuarios: number | null, limiteClientes: number | null): Promise<number> {
    const linha = await this.uma<{ id: number }>(
      `insert into planos (nome, limite_usuarios, limite_clientes) values ($1, $2, $3)
       on conflict (nome) do update set limite_usuarios = excluded.limite_usuarios, limite_clientes = excluded.limite_clientes
       returning id`,
      [nome, limiteUsuarios, limiteClientes],
    );
    return linha!.id;
  }

  async empresas(): Promise<{ pyx: number; demonstracao: number }> {
    const planoPyx = await this.plano(NOME_PLANO_PYX, 10, 5);
    const planoDemo = await this.plano(NOME_PLANO_DEMO, null, null);

    const pyx = await this.uma<{ id: number }>("update empresas set plano_id = $1 where slug = 'pyx' returning id", [planoPyx]);
    if (!pyx) {
      throw new ErroDeSemeadura("A empresa PYX (slug pyx) não existe: rode as migrações antes de carregar os dados de exemplo.");
    }
    const demo = await this.uma<{ id: number }>(
      `insert into empresas (nome, slug, plano_id, marca, configuracoes)
       values ($1, 'demonstracao', $2, $3, $4)
       on conflict (slug) do update set nome = excluded.nome, plano_id = excluded.plano_id,
         marca = excluded.marca, configuracoes = excluded.configuracoes
       returning id`,
      ["Demonstração", planoDemo, JSON.stringify(MARCA_DEMONSTRACAO), JSON.stringify(CONFIGURACOES_DEMONSTRACAO)],
    );
    return { pyx: pyx.id, demonstracao: demo!.id };
  }

  async usuarios(empresas: { pyx: number; demonstracao: number }): Promise<Map<string, Map<number, number>>> {
    const membros = new Map<string, Map<number, number>>();
    for (const u of USUARIOS) {
      const usuario = await this.uma<{ id: number }>(
        `insert into usuarios (clerk_user_id, email, nome, super_admin) values ($1, $2, $3, $4)
         on conflict (clerk_user_id) do update set email = excluded.email, nome = excluded.nome, super_admin = excluded.super_admin
         returning id`,
        [u.clerk, emailDeDesenvolvimento(u.clerk), u.nome, u.superAdmin ?? false],
      );
      const porEmpresa = new Map<number, number>();
      for (const v of u.vinculos) {
        const empresaId = empresas[v.empresa];
        const membro = await this.uma<{ id: number }>(
          `insert into membros (empresa_id, usuario_id, perfil) values ($1, $2, $3)
           on conflict (empresa_id, usuario_id) do update set perfil = excluded.perfil, ativo = true
           returning id`,
          [empresaId, usuario!.id, v.perfil],
        );
        porEmpresa.set(empresaId, membro!.id);
      }
      membros.set(u.clerk, porEmpresa);
    }
    return membros;
  }

  private async distribuidora(nome: string, uf: string): Promise<number> {
    const existente = await this.uma<{ id: number }>("select id from distribuidoras where nome = $1 and uf = $2", [nome, uf]);
    if (existente) return existente.id;
    const nova = await this.uma<{ id: number }>("insert into distribuidoras (nome, uf) values ($1, $2) returning id", [nome, uf]);
    return nova!.id;
  }

  /** Entidade faturadora própria da empresa (a PYX já tem uma, criada pela migração). */
  async entidadeFaturadora(empresaId: number, nome: string): Promise<number> {
    const existente = await this.uma<{ id: number }>(
      "select id from entidades_faturadoras where empresa_id = $1 and tipo = 'propria'",
      [empresaId],
    );
    if (existente) return existente.id;
    const nova = await this.uma<{ id: number }>(
      "insert into entidades_faturadoras (empresa_id, nome, tipo, cnpj) values ($1, $2, 'propria', $3) returning id",
      [empresaId, nome, gerarCnpj(30 + empresaId)],
    );
    return nova!.id;
  }

  async geradores(empresaId: number, geradores: GeradorDeExemplo[]): Promise<void> {
    for (const g of geradores) {
      const cnpj = gerarCnpj(g.semente);
      await this.c.query(
        `insert into geradores (empresa_id, nome, cnpj, contato_nome, contato_email, contato_telefone, margem_padrao, piso_spread_padrao)
         values ($1, $2, $3, $4, $5, $6, $7, $8)
         on conflict (empresa_id, cnpj) do nothing`,
        [
          empresaId,
          g.nome,
          cnpj,
          `Contato ${g.nome}`,
          `contato.${g.nome.toLowerCase().replace(/[^a-z]/g, "")}@exemplo.test`,
          telefone(9000 + g.semente),
          g.margem,
          g.piso,
        ],
      );
      const gerador = await this.uma<{ id: number }>("select id from geradores where empresa_id = $1 and cnpj = $2", [empresaId, cnpj]);
      for (const u of g.usinas) {
        const jaExiste = await this.uma("select 1 from usinas where empresa_id = $1 and gerador_id = $2 and nome = $3", [
          empresaId,
          gerador!.id,
          u.nome,
        ]);
        if (jaExiste) continue;
        await this.c.query(
          `insert into usinas (empresa_id, gerador_id, nome, distribuidora_id, uf, capacidade_kwp, geracao_prevista_kwh_mes, energia_livre_kwh_mes)
           values ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [empresaId, gerador!.id, u.nome, await this.distribuidora(u.distribuidora, u.uf), u.uf, u.kwp, u.geracao, u.livre],
        );
      }
    }
  }

  /** Grava os leads; os que já existiam (mesmo telefone na empresa) ficam como estão. Devolve os criados agora. */
  async leads(
    empresaId: number,
    membros: Map<string, Map<number, number>>,
    leads: LeadDeExemplo[],
    primeiroTelefone: number,
  ): Promise<Array<{ id: number; dados: LeadDeExemplo; membroId: number | null }>> {
    const criados: Array<{ id: number; dados: LeadDeExemplo; membroId: number | null }> = [];
    for (const [i, dados] of leads.entries()) {
      const fone = telefone(primeiroTelefone + i);
      const membroId = dados.responsavel ? (membros.get(dados.responsavel)?.get(empresaId) ?? null) : null;
      const linha = await this.uma<{ id: number }>(
        `insert into leads (empresa_id, name, phone, customer_type, company, segment, unit_count, state, city, distributor,
                            average_bill, contract_years, source, etapa, origem, responsavel_membro_id,
                            ultima_movimentacao_em, motivo_perda, observacao_perda, created_at)
         values ($1, $2, $3, 'CNPJ', $2, $4, 1, $5, $6, $7, $8, 3, $9, $10, $11, $12, $13, $14, $15, $16)
         on conflict do nothing
         returning id`,
        [
          empresaId,
          dados.nome,
          fone,
          dados.segmento,
          dados.uf,
          dados.cidade,
          dados.distribuidora,
          dados.conta,
          MARCA_DE_EXEMPLO,
          dados.etapa,
          dados.origem,
          membroId,
          diasAtras(dados.dias),
          dados.motivoPerda ?? null,
          dados.motivoPerda ? "Registrado nos dados de exemplo." : null,
          diasAtras(dados.dias + 10),
        ],
      );
      if (!linha) {
        const existente = await this.uma<{ id: number }>("select id from leads where empresa_id = $1 and phone = $2", [empresaId, fone]);
        if (existente) this.leadIds.set(`${empresaId}:${dados.nome}`, existente.id);
        continue;
      }
      this.leadIds.set(`${empresaId}:${dados.nome}`, linha.id);
      this.telefones.set(`${empresaId}:${dados.nome}`, fone);
      criados.push({ id: linha.id, dados, membroId });
    }
    return criados;
  }

  async conteudoDosLeads(
    empresaId: number,
    membros: Map<string, Map<number, number>>,
    criados: Array<{ id: number; dados: LeadDeExemplo; membroId: number | null }>,
  ): Promise<void> {
    const novos = new Map(criados.map((c) => [c.dados.nome, c]));
    const membro = (clerk: Responsavel) => (clerk ? (membros.get(clerk)?.get(empresaId) ?? null) : null);

    for (const [nome, notas] of Object.entries(NOTAS)) {
      const alvo = novos.get(nome);
      if (!alvo) continue;
      for (const n of notas) {
        await this.c.query(
          `insert into activities (empresa_id, lead_id, type, content, autor_membro_id, created_at)
           values ($1, $2, 'nota', $3, $4, $5)`,
          [empresaId, alvo.id, n.texto, membro(n.autor), diasAtras(n.dias)],
        );
      }
    }
    for (const [nome, tarefas] of Object.entries(TAREFAS)) {
      const alvo = novos.get(nome);
      if (!alvo) continue;
      for (const t of tarefas) {
        await this.c.query(
          `insert into follow_up_tasks (empresa_id, lead_id, title, due_at, completed, completed_at)
           values ($1, $2, $3, $4, $5, $6)`,
          [empresaId, alvo.id, t.titulo, diasAFrente(t.vence), t.concluida ?? false, t.concluida ? diasAtras(0) : null],
        );
      }
    }
    const conversa = novos.get(CONVERSA.lead);
    if (conversa) {
      const chave = this.telefones.get(`${empresaId}:${CONVERSA.lead}`)!;
      const nova = await this.uma<{ id: number }>(
        `insert into conversations (empresa_id, lead_id, channel, contact_key, display_name, status, bot_enabled, last_inbound_at, last_outbound_at)
         values ($1, $2, 'whatsapp', $3, $4, 'humano', false, $5, $6)
         on conflict do nothing returning id`,
        [empresaId, conversa.id, chave, CONVERSA.lead, diasAtras(2), diasAtras(1)],
      );
      if (nova) {
        for (const m of CONVERSA.mensagens) {
          await this.c.query(
            `insert into messages (empresa_id, conversation_id, direction, body, from_agent, created_at)
             values ($1, $2, $3, $4, $5, $6)`,
            [empresaId, nova.id, m.sentido, m.corpo, m.doAgente, diasAtras(m.dias)],
          );
        }
      }
    }
    for (const d of DOCUMENTOS) {
      const alvo = novos.get(d.lead);
      if (!alvo) continue;
      await this.c.query(
        `insert into lead_documents (empresa_id, lead_id, kind, mime_type, file_name, caption, content, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [empresaId, alvo.id, d.tipo, d.mime, d.arquivo, d.legenda, d.conteudo, diasAtras(2)],
      );
    }
    for (const a of AVISOS) {
      const alvo = novos.get(a.lead);
      if (!alvo) continue;
      await this.c.query(
        `insert into avisos (empresa_id, tipo, lead_id, solicitante_membro_id, criado_em)
         values ($1, 'contato_repetido', $2, $3, $4) on conflict do nothing`,
        [empresaId, alvo.id, membro(a.solicitante), diasAtras(1)],
      );
    }
  }

  /** Um cliente por lead em "Cliente ativo", com uma ou duas unidades consumidoras. */
  async clientes(
    empresaId: number,
    entidadeId: number,
    criados: Array<{ id: number; dados: LeadDeExemplo; membroId: number | null }>,
    primeiraSemente: number,
  ): Promise<void> {
    const ativos = criados.filter((c) => c.dados.etapa === "cliente_ativo");
    for (const [i, c] of ativos.entries()) {
      const juridica = i % 2 === 0;
      const semente = primeiraSemente + i;
      const documento = juridica ? gerarCnpj(semente) : gerarCpf(semente);
      const cliente = await this.uma<{ id: number }>(
        `insert into clientes (empresa_id, tipo_pessoa, nome, cpf_cnpj, email, telefone, responsavel_membro_id,
                               entidade_faturadora_id, lead_id, situacao, consentimento_em, consentimento_texto)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'ativo', $10, $11)
         on conflict do nothing returning id`,
        [
          empresaId,
          juridica ? "juridica" : "fisica",
          c.dados.nome,
          documento,
          `cliente${semente}@exemplo.test`,
          telefone(5000 + semente),
          c.membroId,
          entidadeId,
          c.id,
          diasAtras(c.dados.dias + 5),
          "Autorizo o uso dos meus dados para a proposta de energia por assinatura (texto de exemplo).",
        ],
      );
      if (!cliente) continue;
      const unidades = i % 2 === 0 ? 2 : 1;
      for (let u = 0; u < unidades; u++) {
        await this.c.query(
          `insert into unidades_consumidoras (empresa_id, cliente_id, numero, distribuidora_id, uf, cidade, endereco, classe, subgrupo, titular_nome, titular_documento)
           values ($1, $2, $3, $4, $5, $6, $7, 'comercial', 'B3', $8, $9)
           on conflict do nothing`,
          [
            empresaId,
            cliente.id,
            `9${String(semente).padStart(4, "0")}${u + 1}00`,
            await this.distribuidora(c.dados.distribuidora, c.dados.uf),
            c.dados.uf,
            c.dados.cidade,
            `Rua do Exemplo, ${100 + semente * 10 + u}`,
            c.dados.nome,
            documento,
          ],
        );
      }
    }
  }

  /** Depois de notas, mensagens e tarefas (que renovam a movimentação), volta cada lead à data pretendida. */
  async fixarMovimentacao(empresaId: number, criados: Array<{ id: number; dados: LeadDeExemplo }>): Promise<void> {
    for (const c of criados) {
      await this.c.query("update leads set ultima_movimentacao_em = $3 where empresa_id = $1 and id = $2", [
        empresaId,
        c.id,
        diasAtras(c.dados.dias),
      ]);
    }
  }
}

async function contar(c: pg.Client): Promise<ResumoDaSemeadura> {
  const n = async (tabela: string, onde = "") =>
    (await c.query<{ n: number }>(`select count(*)::int as n from ${tabela} ${onde}`)).rows[0]!.n;
  return {
    empresas: await n("empresas"),
    leads: await n("leads", `where source = '${MARCA_DE_EXEMPLO}'`),
    clientes: await n("clientes"),
    usuarios: await n("usuarios", "where clerk_user_id like 'dev\\_%'"),
  };
}

/** Planos que a empresa PYX pode ter num banco sem dados reais: o da migração e o de exemplo. */
const PLANO_INICIAL = "Interno";

/** CNPJs dos geradores que este script grava; qualquer outro é de alguém. */
const CNPJS_DE_EXEMPLO = [...GERADORES_PYX, ...GERADORES_DEMONSTRACAO].map((g) => gerarCnpj(g.semente));

/**
 * O que o banco tem que não veio daqui (dados reais). Vazio quando dá para semear: banco recém
 * migrado ou já semeado antes.
 */
async function dadosReais(c: pg.Client): Promise<string[]> {
  const contar = async (consulta: string, parametros: unknown[] = []) =>
    (await c.query<{ n: number }>(consulta, parametros)).rows[0]!.n;
  const achados: string[] = [];

  const leads = await contar("select count(*)::int as n from leads where source <> $1", [MARCA_DE_EXEMPLO]);
  if (leads > 0) achados.push(`${leads} lead(s) que não é de exemplo`);

  const usuarios = await contar("select count(*)::int as n from usuarios where clerk_user_id not like 'dev\\_%'");
  if (usuarios > 0) achados.push(`${usuarios} usuário(s) que não é de desenvolvimento (identificador sem "dev_")`);

  const empresas = (
    await c.query<{ slug: string }>("select slug from empresas where slug not in ('pyx', 'demonstracao') order by slug")
  ).rows.map((r) => r.slug);
  if (empresas.length > 0) achados.push(`empresa(s) que não é de exemplo: ${empresas.join(", ")}`);

  const plano = (
    await c.query<{ nome: string }>("select p.nome from empresas e join planos p on p.id = e.plano_id where e.slug = 'pyx'")
  ).rows[0]?.nome;
  if (plano !== undefined && plano !== PLANO_INICIAL && plano !== NOME_PLANO_PYX) {
    achados.push(`a empresa PYX está no plano "${plano}", que não é o inicial nem o de exemplo`);
  }

  const geradores = await contar("select count(*)::int as n from geradores where cnpj is null or cnpj <> all($1::text[])", [
    CNPJS_DE_EXEMPLO,
  ]);
  if (geradores > 0) achados.push(`${geradores} gerador(es) que não é de exemplo`);

  const clientes = await contar(
    `select count(*)::int as n from clientes c
      where not exists (select 1 from leads l where l.id = c.lead_id and l.source = $1)`,
    [MARCA_DE_EXEMPLO],
  );
  if (clientes > 0) achados.push(`${clientes} cliente(s) que não é de exemplo`);
  return achados;
}

/**
 * Carrega os dados de exemplo no banco de `url` (conectando como dono das tabelas). Recusa sem
 * `permitir: "1"` e num banco que tenha qualquer sinal de dado real (veja `dadosReais`).
 */
export async function semear(url: string, opcoes: OpcoesDeSemeadura = {}): Promise<ResumoDaSemeadura> {
  if (opcoes.permitir !== "1") {
    throw new ErroDeSemeadura(
      "Recusado: os dados de exemplo só são carregados quando PERMITIR_DADOS_DE_EXEMPLO=1. " +
        "Use apenas em banco de desenvolvimento ou de homologação, nunca em produção. Nada foi gravado.",
    );
  }
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("begin");
    try {
      const reais = await dadosReais(c);
      if (reais.length > 0) {
        throw new ErroDeSemeadura(
          `Recusado: este banco tem dados reais — ${reais.join("; ")}. ` +
            "Os dados de exemplo só entram em banco sem dados reais. Nada foi gravado.",
        );
      }
      const s = new Semeadora(c);
      const empresas = await s.empresas();
      const membros = await s.usuarios(empresas);

      const entidadePyx = await s.entidadeFaturadora(empresas.pyx, "PYX Energia");
      await s.geradores(empresas.pyx, GERADORES_PYX);
      const leadsPyx = await s.leads(empresas.pyx, membros, LEADS_PYX, 1);
      await s.conteudoDosLeads(empresas.pyx, membros, leadsPyx);
      await s.clientes(empresas.pyx, entidadePyx, leadsPyx, 1);
      await s.fixarMovimentacao(empresas.pyx, leadsPyx);

      const entidadeDemo = await s.entidadeFaturadora(empresas.demonstracao, "Demonstração");
      await s.geradores(empresas.demonstracao, GERADORES_DEMONSTRACAO);
      const leadsDemo = await s.leads(empresas.demonstracao, membros, LEADS_DEMONSTRACAO, 900);
      await s.clientes(empresas.demonstracao, entidadeDemo, leadsDemo, 100);
      await s.fixarMovimentacao(empresas.demonstracao, leadsDemo);

      if (opcoes.muitos) {
        // Sem "Cliente ativo": o plano de exemplo da PYX já está no limite de clientes.
        const muitos = await s.leads(empresas.pyx, membros, leadsMuitos(), 1000);
        await s.fixarMovimentacao(empresas.pyx, muitos);
      }
      await c.query("commit");
      return await contar(c);
    } catch (erro) {
      await c.query("rollback").catch(() => {});
      throw erro;
    }
  } finally {
    await c.end();
  }
}

async function cli(argv: string[]): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new ErroDeSemeadura("Defina DATABASE_URL com o endereço do banco de desenvolvimento.");
  // Só na linha de comando: criptografa como o psql (ver urlDeFerramenta).
  const resumo = await semear(urlDeFerramenta(url), {
    permitir: process.env.PERMITIR_DADOS_DE_EXEMPLO,
    muitos: argv.includes("--muitos"),
  });
  console.log(
    `Dados de exemplo prontos: ${resumo.empresas} empresas, ${resumo.leads} leads, ` +
      `${resumo.clientes} clientes, ${resumo.usuarios} usuários de desenvolvimento.`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli(process.argv.slice(2)).catch((erro) => {
    // O fluxo "Banco" do GitHub roda este comando e o log é público: um erro do driver pode trazer
    // endereço, usuário ou valores de linhas. As recusas escritas aqui saem como estão.
    console.error(erro instanceof ErroDeSemeadura ? erro.message : mensagemSegura(erro));
    process.exit(1);
  });
}
