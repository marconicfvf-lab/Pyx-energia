#!/bin/bash
# Copia o esquema public de ORIGEM_URL (só leitura) para DESTINO_URL (um banco VAZIO e descartável),
# para o ensaio das migrações (ver DEPLOY.md). O fluxo do GitHub roda este arquivo DENTRO do
# contêiner do Postgres 17 (`docker exec -i ... bash -s < copia-para-ensaio.sh`), então as
# ferramentas são da versão 17 e o arquivo de cópia nunca chega ao disco do executor.
#
#   ORIGEM_URL=... DESTINO_URL=... bash copia-para-ensaio.sh
#
# O log do GitHub Actions é público: o que pg_dump, pg_restore e grep dizem NUNCA vai para a saída
# (mensagens de conexão trazem endereço e usuário; as de carga trazem o valor da linha). Tudo é
# guardado em arquivos temporários, apagados ao sair, e só se imprime: qual passo falhou e com que
# código, quantos erros a restauração teve e, destes, o tipo e o nome do objeto (linhas "from TOC entry"). Sem `set -x`.
set -u

if [ -z "${ORIGEM_URL:-}" ] || [ -z "${DESTINO_URL:-}" ]; then
  echo "Defina ORIGEM_URL (o banco a copiar, só leitura) e DESTINO_URL (um banco vazio e descartável)." >&2
  exit 2
fi

pasta="$(mktemp -d)" || {
  echo "FALHOU: não foi possível criar a pasta temporária." >&2
  exit 1
}
trap 'rm -rf "$pasta"' EXIT
copia="$pasta/copia.dump"
registro="$pasta/registro.txt"
lista="$pasta/lista.txt"

# Uma origem ou um destino fora do ar não deve prender o fluxo.
export PGCONNECT_TIMEOUT="${PGCONNECT_TIMEOUT:-15}"

falhou() {
  echo "FALHOU: $1 terminou com o código $2."
  exit 1
}

# Todo comando abaixo lê /dev/null: quando o arquivo chega por `bash -s`, o próprio script vem
# da entrada padrão e um comando que a lesse comeria o resto dele.

# As ferramentas de cliente (pg_dump, pg_restore) têm de ser da MESMA versão principal do servidor
# de destino (um dump de versão mais nova traz comandos que o servidor mais velho recusa) e não
# podem ser mais antigas que o servidor de origem (o pg_dump recusa). Melhor dizer isso de antemão
# do que mostrar um erro obscuro de uma restauração pela metade.
versao_principal_do_servidor() {
  local numero
  numero="$(psql "$1" -X -t -A -c 'show server_version_num' </dev/null 2>"$registro")" || return 1
  echo $((numero / 10000))
}

versao_do_cliente="$(pg_dump --version </dev/null 2>/dev/null | sed -E 's/^[^0-9]*([0-9]+).*/\1/')"
case "$versao_do_cliente" in
  '' | *[!0-9]*) falhou "pg_dump --version (não deu para ler a versão das ferramentas)" 1 ;;
esac
versao_da_origem="$(versao_principal_do_servidor "$ORIGEM_URL")"
codigo=$?
[ "$codigo" -eq 0 ] || falhou "psql (lê a versão da origem)" "$codigo"
versao_do_destino="$(versao_principal_do_servidor "$DESTINO_URL")"
codigo=$?
[ "$codigo" -eq 0 ] || falhou "psql (lê a versão do destino)" "$codigo"
if [ "$versao_do_cliente" -ne "$versao_do_destino" ]; then
  echo "FALHOU: versões incompatíveis: as ferramentas de cliente são da versão $versao_do_cliente e o servidor de destino é da versão $versao_do_destino; elas têm de ser iguais. Nada foi copiado."
  exit 1
fi
if [ "$versao_do_cliente" -lt "$versao_da_origem" ]; then
  echo "FALHOU: versões incompatíveis: as ferramentas de cliente são da versão $versao_do_cliente e o servidor de origem é da versão $versao_da_origem, mais nova. Nada foi copiado."
  exit 1
fi

pg_dump --schema=public --no-owner --no-privileges --format=custom --lock-wait-timeout=30s \
  --file "$copia" --dbname "$ORIGEM_URL" </dev/null >"$registro" 2>&1
codigo=$?
[ "$codigo" -eq 0 ] || falhou "pg_dump (lê a origem)" "$codigo"

# O banco de destino já tem o esquema public, vazio: a restauração não precisa criá-lo.
pg_restore --list "$copia" </dev/null >"$lista" 2>"$registro"
codigo=$?
[ "$codigo" -eq 0 ] || falhou "pg_restore --list" "$codigo"
grep -v -E '^[0-9]+; [0-9]+ [0-9]+ SCHEMA - public |^[0-9]+; [0-9]+ [0-9]+ COMMENT - SCHEMA public ' \
  "$lista" >"$lista.sem-esquema" </dev/null
mv "$lista.sem-esquema" "$lista"

pg_restore --no-owner --no-privileges --use-list "$lista" --dbname "$DESTINO_URL" "$copia" \
  </dev/null >"$registro" 2>&1
codigo=$?
if [ "$codigo" -ne 0 ]; then
  erros="$(grep -c '^pg_restore: error:' "$registro")"
  echo "FALHOU: pg_restore (escreve o destino) terminou com o código $codigo; erros na restauração: $erros."
  # Só as linhas "from TOC entry" (tipo e nome do objeto), sem o último campo, que é o dono. Nunca o
  # texto do comando que falhou nem o do erro (DETAIL, CONTEXT): podem trazer valores de linhas.
  # Sem essas linhas (versões novas do pg_restore não as imprimem), só a contagem acima.
  if grep -q '^pg_restore: from TOC entry' "$registro"; then
    echo "Objetos com erro (os 50 primeiros):"
    grep '^pg_restore: from TOC entry' "$registro" | sed -E 's/ [^ ]+$//' | head -n 50
  fi
  exit 1
fi

echo "Cópia para o ensaio concluída: a origem foi lida e o destino restaurado sem erros."
