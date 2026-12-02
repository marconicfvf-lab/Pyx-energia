// Ensaia as migrações da fase 1 numa CÓPIA DESCARTÁVEL dos dados (ver DEPLOY.md): marca a base se
// preciso, migra, e compara contagens e conversões antes e depois.
//
//   DATABASE_URL=<cópia descartável> pnpm --filter @workspace/db run ensaiar-banco -- --copia-descartavel
//
// DATABASE_URL NUNCA é o banco de produção: as migrações são aplicadas nele. Sem --copia-descartavel
// a ferramenta recusa. Código de saída 0 só com as contagens iguais e nenhuma linha sem converter.
// O log é público: a saída tem contagens e nomes, nunca linhas do banco.
import { ensaiarBanco, formatarRelatorioDoEnsaio } from "../src/ensaiar-banco";
import { lerArgumentosDeEnsaio, mensagemSegura } from "../src/ferramentas-do-banco";

try {
  const relatorio = await ensaiarBanco(lerArgumentosDeEnsaio(process.argv.slice(2)));
  console.log(formatarRelatorioDoEnsaio(relatorio));
  process.exitCode = relatorio.passou ? 0 : 1;
} catch (erro) {
  console.error(mensagemSegura(erro));
  process.exitCode = 1;
}
