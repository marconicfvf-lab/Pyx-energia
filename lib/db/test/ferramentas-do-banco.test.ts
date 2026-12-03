import { describe, expect, it } from "vitest";
import { ErroDaFerramenta, lerArgumentosDeConferencia, mensagemSegura, urlDeFerramenta } from "../src/ferramentas-do-banco";

describe("urlDeFerramenta", () => {
  it("sslmode=require ganha uselibpqcompat=true: criptografa sem verificar a cadeia, como o psql", () => {
    expect(urlDeFerramenta("postgresql://u:p@h:5432/db?sslmode=require")).toBe(
      "postgresql://u:p@h:5432/db?sslmode=require&uselibpqcompat=true",
    );
  });

  it("sslmode=prefer também", () => {
    expect(urlDeFerramenta("postgresql://u:p@h/db?sslmode=prefer")).toBe(
      "postgresql://u:p@h/db?sslmode=prefer&uselibpqcompat=true",
    );
  });

  it("mantém os outros parâmetros e a ordem, e não reescreve a senha", () => {
    expect(urlDeFerramenta("postgresql://u:p%40ss%2Fw@h/db?application_name=x&sslmode=require")).toBe(
      "postgresql://u:p%40ss%2Fw@h/db?application_name=x&sslmode=require&uselibpqcompat=true",
    );
  });

  it("não mexe quando uselibpqcompat já foi dito, nem em verify-ca, verify-full, disable ou sem sslmode", () => {
    for (const url of [
      "postgresql://u:p@h/db?sslmode=require&uselibpqcompat=false",
      "postgresql://u:p@h/db?uselibpqcompat=true&sslmode=prefer",
      "postgresql://u:p@h/db?sslmode=verify-ca",
      "postgresql://u:p@h/db?sslmode=verify-full",
      "postgresql://u:p@h/db?sslmode=disable",
      "postgresql://u:p@h/db",
      "postgresql://u:p@h/db?ssl=true",
    ]) {
      expect(urlDeFerramenta(url)).toBe(url);
    }
  });

  it("sslmode só vale no texto de consulta, não na senha", () => {
    const url = "postgresql://u:sslmode=require@h/db";
    expect(urlDeFerramenta(url)).toBe(url);
  });
});

describe("mensagemSegura", () => {
  it("mostra a mensagem das próprias ferramentas", () => {
    expect(mensagemSegura(new ErroDaFerramenta("faltou algo"))).toBe("faltou algo");
  });

  it("de um erro do driver mostra só o código, sem mensagem, detalhe, host nem usuário", () => {
    const erro = Object.assign(
      new Error('password authentication failed for user "usuario_secreto" at 10.1.2.3'),
      { code: "28P01", detail: "Key (phone)=(+5581987654321) already exists." },
    );
    const texto = mensagemSegura(erro);
    expect(texto).toContain("28P01");
    expect(texto).not.toContain("usuario_secreto");
    expect(texto).not.toContain("10.1.2.3");
    expect(texto).not.toContain("5581987654321");
  });

  it("de qualquer outra coisa não mostra nada do conteúdo", () => {
    expect(mensagemSegura(new Error("tem 127.0.0.1 aqui"))).not.toContain("127.0.0.1");
    expect(mensagemSegura("texto solto com senha")).not.toContain("senha");
  });
});

describe("lerArgumentosDeConferencia", () => {
  const env = { DATABASE_URL: "postgres://a@h/db", REFERENCIA_URL: "postgres://b@h2/ref" };

  it("um argumento desconhecido não é repetido na mensagem (poderia ser a cadeia de conexão)", () => {
    const segredo = "postgresql://usuario_secreto:senha_secreta@db.exemplo.test:5432/producao";
    let mensagem = "";
    try {
      lerArgumentosDeConferencia(["--lead-de-teste", "X", segredo], env);
    } catch (erro) {
      mensagem = mensagemSegura(erro);
    }
    expect(mensagem).toMatch(/desconhecido/i);
    expect(mensagem).toMatch(/--lead-de-teste/);
    for (const pedaco of ["usuario_secreto", "senha_secreta", "db.exemplo.test", "producao", "postgresql://"]) {
      expect(mensagem).not.toContain(pedaco);
    }
  });
});

describe("formato de DATABASE_URL", () => {
  const referencia = { REFERENCIA_URL: "postgres://b@h2/ref" };
  const mensagemDe = (valor: string): string => {
    try {
      lerArgumentosDeConferencia([], { DATABASE_URL: valor, ...referencia });
    } catch (erro) {
      return mensagemSegura(erro);
    }
    return "";
  };

  it("um texto que não é endereço de banco é recusado antes de qualquer conexão, sem ser repetido", () => {
    const mensagem = mensagemDe("TEXTO_COLADO_POR_ENGANO");
    expect(mensagem).toMatch(/DATABASE_URL/);
    expect(mensagem).toMatch(/postgres:\/\//);
    expect(mensagem).not.toContain("TEXTO_COLADO_POR_ENGANO");
  });

  it("um endereço de outro tipo (https) também é recusado", () => {
    const mensagem = mensagemDe("https://usuario_secreto:senha_secreta@exemplo.test/x");
    expect(mensagem).toMatch(/postgres:\/\//);
    for (const pedaco of ["usuario_secreto", "senha_secreta", "exemplo.test"]) {
      expect(mensagem).not.toContain(pedaco);
    }
  });

  it("espaço ou quebra de linha no meio do valor é recusado, sem repetir o valor", () => {
    const mensagem = mensagemDe("postgres://usuario_secreto:senha_secreta@db.exemplo.test/db\noutra linha");
    expect(mensagem).toMatch(/espaço|quebra de linha/i);
    for (const pedaco of ["usuario_secreto", "senha_secreta", "db.exemplo.test"]) {
      expect(mensagem).not.toContain(pedaco);
    }
  });

  it("espaço ou quebra de linha só nas pontas (colagem pelo celular) é aparado", () => {
    const lido = lerArgumentosDeConferencia([], {
      DATABASE_URL: "  postgres://a:b@h:5432/db?sslmode=require\n",
      ...referencia,
    });
    expect(lido.url).toBe("postgres://a:b@h:5432/db?sslmode=require&uselibpqcompat=true");
  });

  it("endereço sem servidor é recusado", () => {
    expect(mensagemDe("postgres:///db")).toMatch(/servidor/i);
  });

  it("um endereço válido passa como está", () => {
    expect(lerArgumentosDeConferencia([], { DATABASE_URL: "postgresql://a:b@h/db", ...referencia }).url).toBe(
      "postgresql://a:b@h/db",
    );
  });

  it("aceita o formato NOME=valor e aspas em volta, como alguns painéis copiam", () => {
    const ler = (valor: string) => lerArgumentosDeConferencia([], { DATABASE_URL: valor, ...referencia }).url;
    expect(ler('POSTGRES_URL_NON_POOLING="postgres://a:b@h/db"')).toBe("postgres://a:b@h/db");
    expect(ler("POSTGRES_URL_NON_POOLING=postgres://a:b@h/db")).toBe("postgres://a:b@h/db");
    expect(ler('"postgres://a:b@h/db"')).toBe("postgres://a:b@h/db");
    expect(ler("'postgres://a:b@h/db'")).toBe("postgres://a:b@h/db");
  });

  it("diz que tipo de coisa foi colada, sem repetir o valor", () => {
    expect(mensagemDe("••••••••••••••••••••••••••••••••••••")).toMatch(/escondido/i);
    expect(mensagemDe("************************************")).toMatch(/escondido/i);
    const site = mensagemDe("https://vercel.com/time-secreto/projeto/settings/environment-variables");
    expect(site).toMatch(/endereço de site/i);
    expect(site).not.toContain("time-secreto");
    expect(mensagemDe("DATABASE_URL_DONO")).toMatch(/curto/i);
    const noMeio = mensagemDe("texto antes postgres://usuario_secreto:senha_secreta@h/db");
    expect(noMeio).not.toContain("senha_secreta");
  });
});
