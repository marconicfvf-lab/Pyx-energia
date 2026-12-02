// Escreve na saída padrão o SQL que cria o papel de banco da API (ver DEPLOY.md).
//
//   PYX_API_SENHA='...' pnpm --silent --filter @workspace/db run usuario-da-api [nome]
//
// A senha vem só da variável de ambiente (nunca de argumento, que fica no histórico do
// terminal). A saída contém a senha: encaminhe-a direto ao banco e não a guarde.
import {
  NOME_PADRAO_DO_USUARIO_DA_API,
  sqlDoUsuarioDaApi,
} from "../src/usuario-da-api";

const argumentos = process.argv.slice(2).filter((a) => a !== "--");
if (argumentos.length > 1) {
  console.error("Uso: PYX_API_SENHA=... usuario-da-api [nome-do-papel]");
  process.exit(1);
}
try {
  const senha = process.env.PYX_API_SENHA;
  if (!senha) throw new Error("Defina PYX_API_SENHA com a senha do papel da API.");
  process.stdout.write(sqlDoUsuarioDaApi(argumentos[0] ?? NOME_PADRAO_DO_USUARIO_DA_API, senha));
} catch (erro) {
  console.error(erro instanceof Error ? erro.message : "Falha ao montar o SQL.");
  process.exit(1);
}
