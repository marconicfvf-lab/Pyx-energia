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
# código, quantos erros a restauração teve e, destes, o tipo e o nome do objeto. Sem `set -x`.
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
  # Só o tipo e o nome dos objetos: a primeira linha de cada comando que falhou (DDL, sem dados), o
  # nome da tabela cuja carga falhou e, nas versões que as imprimem, as linhas "from TOC entry" sem
  # o último campo, que é o dono. O texto do erro (DETAIL, CONTEXT) não se imprime.
  {
    grep '^pg_restore: from TOC entry' "$registro" | sed -E 's/ [^ ]+$//'
    sed -n -E 's/^pg_restore: error: (COPY failed for table "[^"]*").*/\1/p' "$registro"
    grep '^Command was: ' "$registro" | cut -c1-90
  } >"$pasta/objetos.txt"
  if [ -s "$pasta/objetos.txt" ]; then
    echo "Objetos com erro (os 50 primeiros):"
    head -n 50 "$pasta/objetos.txt"
  fi
  exit 1
fi

echo "Cópia para o ensaio concluída: a origem foi lida e o destino restaurado sem erros."
