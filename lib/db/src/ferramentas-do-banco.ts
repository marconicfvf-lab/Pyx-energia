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
 * Confere, antes de qualquer conexão, se o valor tem o formato de um endereço de banco, e devolve
 * o valor sem espaços nas pontas (a colagem pelo celular costuma trazer uma quebra de linha). Sem
 * isto, um texto qualquer vira um nome de servidor inexistente e o erro que aparece é de rede. As
 * mensagens dizem o que está errado, nunca o valor.
 */
export function enderecoDeBanco(valor: string, variavel: string): string {
  const naoRepetido = "O valor não é repetido aqui porque o log é público.";
  // Alguns painéis copiam `NOME="valor"` em vez do valor puro; o que interessa é o valor.
  const semAspas = (texto: string): string => texto.trim().replace(/^(["'])(.*)\1$/s, "$2").trim();
  const url = semAspas(semAspas(valor).replace(/^[A-Za-z_][A-Za-z0-9_]*=/, ""));
  if (/^postgres(ql)?:\/\//i.test(url) && /\s/.test(url)) {
    throw new ErroDaFerramenta(
      `${variavel} tem espaço ou quebra de linha no meio do valor: cole o endereço inteiro, numa linha só. ${naoRepetido}`,
    );
  }
  if (!/^postgres(ql)?:\/\//i.test(url)) {
    let tipo = "o valor colado é outro texto";
    if (/^[•●∙·*.\s]+$/u.test(url)) {
      tipo = "o que foi colado é o valor escondido (só bolinhas ou asteriscos), não o valor de verdade";
    } else if (/^https?:\/\//i.test(url)) {
      tipo = "o que foi colado é um endereço de site (http), não o do banco";
    } else if (url.length < 30) {
      tipo = "o valor colado é curto demais para ser um endereço de banco (menos de 30 caracteres)";
    } else if (/postgres(ql)?:\/\//i.test(url)) {
      tipo = "o endereço do banco aparece no meio de outro texto";
    }
    throw new ErroDaFerramenta(
      `${variavel} não tem o formato de um endereço de banco: deveria começar com postgres:// ou postgresql://, e ${tipo}. ${naoRepetido}`,
    );
  }
  let servidor = "";
  try {
    servidor = new URL(url).hostname;
  } catch {
    throw new ErroDaFerramenta(
      `${variavel} começa como um endereço de banco, mas não pôde ser lido até o fim (um caractere especial na senha costuma causar isso). ${naoRepetido}`,
    );
  }
  if (!servidor) {
    throw new ErroDaFerramenta(`${variavel} não diz qual é o servidor do banco. ${naoRepetido}`);
  }
  return url;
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

/**
 * Uma migração que o banco recusou. A mensagem é a de sempre (`Falha ao aplicar <tag>: ...`) e o
 * erro do driver fica em `cause`: o texto do driver pode trazer valores de linhas. Quem imprime
 * usa `textoDeErroDaMigracao`.
 */
export class ErroDeMigracao extends Error {
  override name = "ErroDeMigracao";
  readonly tag: string;
  constructor(tag: string, mensagem: string, causa: unknown) {
    super(mensagem, { cause: causa });
    this.tag = tag;
  }
}

// Os campos do erro do driver que são NOMES de objetos (nunca valores de linhas).
const CAMPOS_DE_NOME = [
  ["schema", "esquema"],
  ["table", "tabela"],
  ["column", "coluna"],
  ["constraint", "restrição"],
  ["dataType", "tipo"],
] as const;
const PADRAO_DE_NOME = /^[\p{L}\p{N}_$.()]{1,128}$/u;

function codigoDe(erro: unknown): string | undefined {
  const codigo = (erro as { code?: unknown } | null)?.code;
  return typeof codigo === "string" && /^[A-Za-z0-9_]{1,40}$/.test(codigo) ? codigo : undefined;
}

function nomesDo(erro: unknown): string[] {
  const partes: string[] = [];
  for (const [campo, rotulo] of CAMPOS_DE_NOME) {
    const valor = (erro as Record<string, unknown> | null)?.[campo];
    if (typeof valor === "string" && PADRAO_DE_NOME.test(valor)) partes.push(`${rotulo}=${valor}`);
  }
  return partes;
}

/**
 * O que a linha de comando das migrações imprime sobre um erro. O log do GitHub Actions é público e a
 * mensagem do driver pode trazer valores de linhas, usuário ou endereço. Por isso:
 *  - uma migração recusada pelo banco: a tag, o código SQLSTATE e os nomes de esquema, tabela, coluna,
 *    restrição e tipo; nunca `message`, `detail`, `where` nem `hint`;
 *  - um erro de conexão ou de servidor sem estar numa migração: só o código;
 *  - os erros escritos por nós (trava, dono das tabelas, tag desconhecida): como são.
 * `MIGRAR_ERRO_COMPLETO=1` devolve a mensagem inteira, só para depurar numa máquina local.
 */
export function textoDeErroDaMigracao(
  erro: unknown,
  env: Record<string, string | undefined> = process.env,
): string {
  const mensagem = erro instanceof Error ? erro.message : String(erro);
  if (env.MIGRAR_ERRO_COMPLETO === "1") return mensagem;
  if (erro instanceof ErroDaFerramenta) return erro.message;
  if (erro instanceof ErroDeMigracao) {
    const causa = erro.cause;
    const codigo = codigoDe(causa);
    const nomes = nomesDo(causa);
    return (
      `Falha ao aplicar ${erro.tag}: o banco recusou a migração` +
      (codigo ? ` (código ${codigo})` : "") +
      (nomes.length > 0 ? `; ${nomes.join(", ")}` : "") +
      ". Os detalhes foram omitidos porque o log é público. Nada desta migração foi aplicado."
    );
  }
  const codigo = codigoDe(erro);
  if (codigo) {
    return `Erro do banco de dados (código ${codigo}); os detalhes foram omitidos porque o log é público.`;
  }
  return mensagem;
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
  if (!env.DATABASE_URL) throw new ErroDaFerramenta("Defina DATABASE_URL com a conexão do banco a conferir.");
  const url = enderecoDeBanco(env.DATABASE_URL, "DATABASE_URL");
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

export type ArgumentosDeEnsaio = { url: string };

/**
 * Os argumentos de `ensaiar-banco`: `DATABASE_URL` é uma CÓPIA DESCARTÁVEL dos dados (nunca o banco
 * de produção: a ferramenta aplica as migrações nela) e `--copia-descartavel` torna essa intenção
 * explícita; sem a bandeira, a ferramenta recusa.
 */
export function lerArgumentosDeEnsaio(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
): ArgumentosDeEnsaio {
  const args = argv.filter((a) => a !== "--");
  let copiaDescartavel = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--copia-descartavel") {
      copiaDescartavel = true;
    } else {
      // Não repete o argumento: um erro de digitação poderia ser a cadeia de conexão, e o log é público.
      throw new ErroDaFerramenta(
        `Argumento desconhecido na posição ${i + 1} (não é repetido aqui). Só se aceita: --copia-descartavel. A conexão vai em DATABASE_URL.`,
      );
    }
  }
  if (!copiaDescartavel) {
    throw new ErroDaFerramenta(
      "Esta ferramenta aplica as migrações no banco de DATABASE_URL. Só use com uma cópia descartável dos dados e confirme com --copia-descartavel. Nada foi feito.",
    );
  }
  if (!env.DATABASE_URL) throw new ErroDaFerramenta("Defina DATABASE_URL com a conexão da cópia descartável.");
  const url = enderecoDeBanco(env.DATABASE_URL, "DATABASE_URL");
  return { url: urlDeFerramenta(url) };
}
