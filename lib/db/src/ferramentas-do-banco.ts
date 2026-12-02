// Peças comuns das ferramentas de linha de comando do banco (`conferir-banco`, `copiar-banco`
// e o executor de migrações). O log do GitHub Actions é público: nada que estas ferramentas
// imprimam pode conter linhas do banco nem a cadeia de conexão.

/**
 * O `pg` trata `sslmode=require` como `verify-full` (exige cadeia verificável), diferente do
 * libpq, que só criptografa. Com `uselibpqcompat=true` o `pg` se comporta como o psql e o
 * pg_dump. Só para as ferramentas de linha de comando: a API usa a conexão como está.
 * `verify-ca`, `verify-full`, `disable` e URLs sem `sslmode` voltam como entraram.
 */
export function urlDeFerramenta(url: string): string {
  const posicao = url.indexOf("?");
  if (posicao < 0) return url;
  const parametros = new URLSearchParams(url.slice(posicao + 1));
  const modo = parametros.get("sslmode");
  if ((modo === "require" || modo === "prefer") && !parametros.has("uselibpqcompat")) {
    return `${url}&uselibpqcompat=true`;
  }
  return url;
}

/** Um erro cuja mensagem foi escrita por nós e pode ser impressa como está. */
export class ErroDaFerramenta extends Error {
  override name = "ErroDaFerramenta";
}

/**
 * O texto que uma ferramenta pode imprimir sobre um erro. A mensagem e o `detail` do driver
 * podem trazer valores de linhas (violação de unicidade), usuário ou endereço: só o código sai.
 */
export function mensagemSegura(erro: unknown): string {
  if (erro instanceof ErroDaFerramenta) return erro.message;
  const codigo = (erro as { code?: unknown } | null)?.code;
  if (typeof codigo === "string" && /^[A-Za-z0-9_]{1,40}$/.test(codigo)) {
    return `Erro do banco de dados (código ${codigo}); os detalhes foram omitidos porque o log é público.`;
  }
  return "Erro inesperado; os detalhes foram omitidos porque o log é público.";
}

export type ArgumentosDeConferencia = { url: string; referenciaUrl: string; leadDeTeste?: string };

/**
 * Os argumentos comuns de `conferir-banco` e `copiar-banco`: `DATABASE_URL` (o banco a conferir),
 * `REFERENCIA_URL` (um banco vazio onde a ferramenta pode escrever) e `--lead-de-teste <nome>`.
 * As URLs já saem prontas para uso em linha de comando (ver urlDeFerramenta).
 */
export function lerArgumentosDeConferencia(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
): ArgumentosDeConferencia {
  const url = env.DATABASE_URL;
  if (!url) throw new ErroDaFerramenta("Defina DATABASE_URL com a conexão do banco a conferir.");
  const referenciaUrl = env.REFERENCIA_URL;
  if (!referenciaUrl) {
    throw new ErroDaFerramenta(
      "Defina REFERENCIA_URL com a conexão de um banco VAZIO que a ferramenta possa escrever (nunca o banco de produção).",
    );
  }
  const args = argv.filter((a) => a !== "--");
  let leadDeTeste: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--lead-de-teste") {
      leadDeTeste = args[++i];
      if (!leadDeTeste || leadDeTeste.startsWith("--")) {
        throw new ErroDaFerramenta("--lead-de-teste exige o nome do lead.");
      }
    } else {
      // Não repete o argumento: um erro de digitação poderia ser a cadeia de conexão, e o log é público.
      throw new ErroDaFerramenta(
        `Argumento desconhecido na posição ${i + 1} (não é repetido aqui). Só se aceita: --lead-de-teste <nome>. As conexões vão em DATABASE_URL e REFERENCIA_URL.`,
      );
    }
  }
  return { url: urlDeFerramenta(url), referenciaUrl: urlDeFerramenta(referenciaUrl), leadDeTeste };
}
