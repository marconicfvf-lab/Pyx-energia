// Confere, SEM escrever no banco, se ele está pronto para as migrações da fase 1 (ver DEPLOY.md).
//
//   DATABASE_URL=... REFERENCIA_URL=... pnpm --filter @workspace/db run conferir-banco [--lead-de-teste <nome>]
//
// DATABASE_URL é o banco a conferir; REFERENCIA_URL é um banco VAZIO e descartável, onde a
// estrutura esperada é montada para a comparação. REFERENCIA_URL deve ser um banco de um cluster
// DIFERENTE do que está sendo conferido (migrar a referência cria papéis no cluster dela).
// Código de saída 0 só se todas as condições passam. O log é público: a saída tem contagens e
// nomes de objetos, nunca linhas do banco.
import { conferirBanco, formatarRelatorio } from "../src/conferir-banco";
import { lerArgumentosDeConferencia, mensagemSegura } from "../src/ferramentas-do-banco";

try {
  const relatorio = await conferirBanco(lerArgumentosDeConferencia(process.argv.slice(2)));
  console.log(formatarRelatorio(relatorio));
  process.exitCode = relatorio.passou ? 0 : 1;
} catch (erro) {
  console.error(mensagemSegura(erro));
  process.exitCode = 1;
}
