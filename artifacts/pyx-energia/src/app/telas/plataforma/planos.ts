// Planos: formulário (limite vazio = sem limite), o que mudou e o destino das recusas. Arquivo puro
// (sem React): testado com `node --test`.

export const CAMPOS_VAZIOS_DO_PLANO = { nome: "", limiteUsuarios: "", limiteClientes: "", limiteMensagensMes: "" };
export type CamposDoPlano = typeof CAMPOS_VAZIOS_DO_PLANO;
export type ErrosDoPlano = Partial<Record<keyof CamposDoPlano, string>>;

export interface DadosDoPlano {
  nome: string;
  limiteUsuarios: number | null;
  limiteClientes: number | null;
  limiteMensagensMes: number | null;
}

/** O maior inteiro que o banco guarda (o contrato da API usa o mesmo). */
const MAIOR_LIMITE = 2_147_483_647;
const LIMITES = ["limiteUsuarios", "limiteClientes", "limiteMensagensMes"] as const;

/** Vazio = sem limite (nulo). Senão, só inteiro de 0 até o máximo: nada de decimal, sinal ou texto. */
export function lerLimite(texto: string): { valor: number | null } | { erro: string } {
  const t = texto.trim();
  if (t === "") return { valor: null };
  if (!/^\d+$/.test(t)) return { erro: "Use um número inteiro, 0 ou maior, ou deixe vazio para sem limite." };
  const n = Number(t);
  if (n > MAIOR_LIMITE) return { erro: "O limite pode ir até 2.147.483.647." };
  return { valor: n };
}

export function validarPlano(campos: CamposDoPlano): { erros: ErrosDoPlano; dados?: DadosDoPlano } {
  const erros: ErrosDoPlano = {};
  const nome = campos.nome.trim();
  if (nome.length < 2 || nome.length > 80) erros.nome = "O nome precisa ter de 2 a 80 caracteres.";
  const valores: Record<(typeof LIMITES)[number], number | null> = { limiteUsuarios: null, limiteClientes: null, limiteMensagensMes: null };
  for (const chave of LIMITES) {
    const lido = lerLimite(campos[chave]);
    if ("erro" in lido) erros[chave] = lido.erro;
    else valores[chave] = lido.valor;
  }
  if (Object.keys(erros).length > 0) return { erros };
  return { erros, dados: { nome, ...valores } };
}

/** Os campos de texto do formulário a partir de um plano (nulo vira campo vazio). */
export function camposDoPlano(plano: DadosDoPlano): CamposDoPlano {
  const texto = (n: number | null) => (n === null ? "" : String(n));
  return {
    nome: plano.nome,
    limiteUsuarios: texto(plano.limiteUsuarios),
    limiteClientes: texto(plano.limiteClientes),
    limiteMensagensMes: texto(plano.limiteMensagensMes),
  };
}

/** Só o que mudou (o servidor grava na auditoria o que recebe). Objeto vazio = nada mudou. */
export function mudancasDoPlano(atual: DadosDoPlano, novos: DadosDoPlano): Partial<DadosDoPlano> {
  const mudancas: Partial<DadosDoPlano> = {};
  if (novos.nome !== atual.nome) mudancas.nome = novos.nome;
  for (const chave of LIMITES) {
    if (novos[chave] !== atual[chave]) mudancas[chave] = novos[chave];
  }
  return mudancas;
}

const numero = new Intl.NumberFormat("pt-BR");

export function textoDoLimite(limite: number | null): string {
  return limite === null ? "Sem limite" : numero.format(limite);
}

export type AlvoDoPlano = "nome" | "geral";

export function alvoDaRecusaDoPlano(codigo: string | null): AlvoDoPlano {
  return codigo === "nome_em_uso" ? "nome" : "geral";
}

export function empresasNoPlano(empresas: readonly { plano: { id: number } }[], planoId: number): number {
  return empresas.filter((e) => e.plano.id === planoId).length;
}
