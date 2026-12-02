// Faz a cópia de segurança do esquema public antes de migrar (ver DEPLOY.md): cria o esquema
// copia_AAAAMMDD no mesmo banco. Roda antes a conferência de `conferir-banco`, com os mesmos
// argumentos, e recusa se ela não passar.
//
//   DATABASE_URL=... REFERENCIA_URL=... pnpm --filter @workspace/db run copiar-banco --lead-de-teste <nome>
//
// --lead-de-teste é OBRIGATÓRIO aqui: sem a prova de que este é o banco do site (um lead criado por
// ele nas últimas 24 horas) a cópia é recusada. REFERENCIA_URL deve ser um banco de um cluster
// DIFERENTE do que está sendo conferido (migrar a referência cria papéis no cluster dela).
//
// Código de saída 0 só se a cópia foi criada e as contagens bateram. O log é público: a saída tem
// nomes de tabelas e contagens, nunca linhas do banco.
import { copiarBanco, formatarResultadoDaCopia } from "../src/copiar-banco";
import { lerArgumentosDeConferencia, mensagemSegura } from "../src/ferramentas-do-banco";

try {
  const resultado = await copiarBanco(lerArgumentosDeConferencia(process.argv.slice(2)));
  console.log(formatarResultadoDaCopia(resultado));
  process.exitCode = resultado.copiou ? 0 : 1;
} catch (erro) {
  console.error(mensagemSegura(erro));
  process.exitCode = 1;
}
