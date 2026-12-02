// O papel de banco com que a API se conecta fora do ambiente do dono (homologação, prévias).
// Ele não é dono de nenhuma tabela: só entra no banco, lê o histórico de migrações para a
// conferência de esquema e assume um dos dois papéis de acesso dentro de cada transação.
// Ver DEPLOY.md.

export const NOME_PADRAO_DO_USUARIO_DA_API = "pyx_api";

/** Os dois papéis de acesso que o papel da API pode assumir (`set local role`), e nada além. */
export const PAPEIS_DE_ACESSO_DA_API = ["app_pyx", "plataforma_pyx"] as const;

/**
 * Valores gravados no próprio papel, para valerem em qualquer conexão dele, inclusive por trás
 * de um pooler. Uma consulta presa por mais de 30 s ou uma transação esquecida aberta não pode
 * segurar conexão nem trava; esperar mais de 5 s por uma trava é sinal de migração em curso.
 */
export const LIMITES_DO_USUARIO_DA_API = {
  statement_timeout: "30s",
  lock_timeout: "5s",
  idle_in_transaction_session_timeout: "30s",
} as const;

const MAXIMO_DO_NOME_EM_BYTES = 63;

function identificador(nome: string): string {
  return `"${nome.replace(/"/g, '""')}"`;
}

// E'...' dobra a barra invertida e a aspa simples, e vale com qualquer standard_conforming_strings.
function literal(valor: string): string {
  return `E'${valor.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;
}

/**
 * O SQL que cria o papel da API, em um texto só (transação explícita): serve a `psql -f` e ao
 * protocolo simples de um driver, sem variáveis nem comandos do psql. Quem o executa precisa
 * poder criar papéis, administrar `app_pyx` e `plataforma_pyx` e ser dono de `migracoes_aplicadas`:
 * o mesmo papel que roda as migrações. Falha, sem criar nada, se o papel já existe.
 *
 * O texto devolvido contém a senha: trate-o como segredo, não o registre nem o guarde.
 */
export function sqlDoUsuarioDaApi(nome: string, senha: string): string {
  if (typeof nome !== "string" || nome.trim() === "" || nome.includes("\0")) {
    throw new Error("O nome do papel da API é obrigatório e não pode ter caractere nulo.");
  }
  if (Buffer.byteLength(nome) > MAXIMO_DO_NOME_EM_BYTES) {
    throw new Error(`O nome do papel da API passa de ${MAXIMO_DO_NOME_EM_BYTES} bytes.`);
  }
  if (typeof senha !== "string" || senha === "" || senha.includes("\0")) {
    throw new Error("A senha do papel da API é obrigatória e não pode ter caractere nulo.");
  }
  const papel = identificador(nome);
  const ajustes = Object.entries(LIMITES_DO_USUARIO_DA_API).map(
    ([parametro, valor]) => `alter role ${papel} set ${parametro} = '${valor}';`,
  );
  return [
    "begin;",
    // noinherit no papel: sem herança, o `grant` abaixo também nasce sem ela (PG 16 em diante),
    // e o papel só ganha os privilégios dos dois papéis de acesso ao fazer `set role`.
    `create role ${papel} login password ${literal(senha)} nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;`,
    `grant ${PAPEIS_DE_ACESSO_DA_API.map(identificador).join(", ")} to ${papel};`,
    `grant select on table public.migracoes_aplicadas to ${papel};`,
    ...ajustes,
    "commit;",
    "",
  ].join("\n");
}
