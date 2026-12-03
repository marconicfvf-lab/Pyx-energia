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

# inicio: limpeza da url
# As conexões coladas pelo dono vêm da Vercel e do Supabase e podem trazer parâmetros que o libpq
# (psql, pg_dump, pg_restore) rejeita por inteiro ("invalid URI query parameter"): supa=...,
# pgbouncer=true, uselibpqcompat=true. As ferramentas em Node as ignoram; aqui só ficam os parâmetros
# de uma lista do libpq e o resto da URL não muda.
PARAMETROS_DO_LIBPQ=" sslmode sslrootcert sslcert sslkey sslcrl sslsni connect_timeout application_name options target_session_attrs channel_binding gssencmode keepalives keepalives_idle keepalives_interval keepalives_count tcp_user_timeout "

# $1: a URL. Escreve a URL só com os parâmetros conhecidos.
url_para_libpq() {
  local url="$1" base parametros parte chave mantidos=""
  case "$url" in
    *\?*) ;;
    *) printf '%s\n' "$url"; return 0 ;;
  esac
  base="${url%%\?*}"
  parametros="${url#*\?}"
  local IFS='&'
  for parte in $parametros; do
    chave="${parte%%=*}"
    case "$PARAMETROS_DO_LIBPQ" in
      *" $chave "*) mantidos="${mantidos:+$mantidos&}$parte" ;;
    esac
  done
  if [ -n "$mantidos" ]; then printf '%s?%s\n' "$base" "$mantidos"; else printf '%s\n' "$base"; fi
}

# $1: a URL. Escreve só os NOMES dos parâmetros que url_para_libpq tira, nunca os valores.
chaves_descartadas() {
  local url="$1" parametros parte chave tiradas=""
  case "$url" in
    *\?*) ;;
    *) return 0 ;;
  esac
  parametros="${url#*\?}"
  local IFS='&'
  for parte in $parametros; do
    chave="${parte%%=*}"
    case "$PARAMETROS_DO_LIBPQ" in
      *" $chave "*) ;;
      *) case "$chave" in *[!A-Za-z0-9_]* | '') ;; *) tiradas="${tiradas:+$tiradas }$chave" ;; esac ;;
    esac
  done
  printf '%s\n' "$tiradas"
}

# $1: o valor como foi colado. Alguns painéis copiam `NOME="valor"` em vez do valor puro, e a
# colagem pelo celular costuma trazer uma quebra de linha: escreve só o valor.
valor_puro() {
  local v="$1"
  v="${v#"${v%%[![:space:]]*}"}"
  v="${v%"${v##*[![:space:]]}"}"
  if [[ "$v" =~ ^[A-Za-z_][A-Za-z0-9_]*=(.*)$ ]]; then v="${BASH_REMATCH[1]}"; fi
  case "$v" in
    \"*\") v="${v#\"}"; v="${v%\"}" ;;
    \'*\') v="${v#\'}"; v="${v%\'}" ;;
  esac
  printf '%s\n' "$v"
}
# fim: limpeza da url

if [ -z "${ORIGEM_URL:-}" ] || [ -z "${DESTINO_URL:-}" ]; then
  echo "Defina ORIGEM_URL (o banco a copiar, só leitura) e DESTINO_URL (um banco vazio e descartável)." >&2
  exit 2
fi

ORIGEM_URL="$(valor_puro "$ORIGEM_URL")"
DESTINO_URL="$(valor_puro "$DESTINO_URL")"
tiradas="$(chaves_descartadas "$ORIGEM_URL") $(chaves_descartadas "$DESTINO_URL")"
ORIGEM_URL="$(url_para_libpq "$ORIGEM_URL")"
DESTINO_URL="$(url_para_libpq "$DESTINO_URL")"
if [ -n "${tiradas// /}" ]; then
  echo "Parâmetros de conexão que o libpq não conhece foram ignorados (só os nomes): ${tiradas}"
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

# Objetos de outro sistema que divide o banco (hoje o Radar, `radar_*`) não vão para o ensaio. A
# migração não toca neles; a estrutura deles usa extensões e papéis que o banco descartável não tem
# (o que faria a restauração falhar); e as linhas não têm por que sair do banco. As tabelas saem já
# na leitura; o que mais tiver o prefixo (funções, por exemplo) sai da lista da restauração, abaixo.
# O prefixo é o mesmo de PREFIXOS_DE_OUTROS_SISTEMAS (src/catalogo-do-banco.ts).
pg_dump --schema=public --exclude-table='public.radar_*' \
  --no-owner --no-privileges --format=custom --lock-wait-timeout=30s \
  --file "$copia" --dbname "$ORIGEM_URL" </dev/null >"$registro" 2>&1
codigo=$?
[ "$codigo" -eq 0 ] || falhou "pg_dump (lê a origem)" "$codigo"

# O banco de destino já tem o esquema public, vazio: a restauração não precisa criá-lo.
pg_restore --list "$copia" </dev/null >"$lista" 2>"$registro"
codigo=$?
[ "$codigo" -eq 0 ] || falhou "pg_restore --list" "$codigo"
# Na lista, o nome do objeto vem depois de um espaço: " radar_" pega tudo o que é do outro sistema.
grep -v -E '^[0-9]+; [0-9]+ [0-9]+ SCHEMA - public |^[0-9]+; [0-9]+ [0-9]+ COMMENT - SCHEMA public |^[0-9]+; [0-9]+ [0-9]+ .* radar_' \
  "$lista" >"$lista.sem-esquema" </dev/null
mv "$lista.sem-esquema" "$lista"

pg_restore --verbose --no-owner --no-privileges --use-list "$lista" --dbname "$DESTINO_URL" "$copia" \
  </dev/null >"$registro" 2>&1
codigo=$?
if [ "$codigo" -ne 0 ]; then
  erros="$(grep -c '^pg_restore: error:' "$registro")"
  echo "FALHOU: pg_restore (escreve o destino) terminou com o código $codigo; erros na restauração: $erros."
  # Só os objetos que falharam, por tipo e nome. Com --verbose o pg_restore escreve a linha
  # "from TOC entry" do objeto logo antes do "pg_restore: error:" dele; guarda-se essa linha, sem o
  # último campo (o dono). Nunca o texto do erro (DETAIL, CONTEXT) nem o do comando ("Command was:"):
  # podem trazer valores de linhas.
  awk '/^pg_restore: from TOC entry/ { toc = $0; next }
       /^pg_restore: error:/ { if (toc != "") print toc; toc = ""; next }' "$registro" \
    </dev/null | sed -E 's/ [^ ]+$//' >"$pasta/objetos.txt"
  if [ -s "$pasta/objetos.txt" ]; then
    echo "Objetos com erro (os 50 primeiros):"
    head -n 50 "$pasta/objetos.txt"
  fi
  exit 1
fi

echo "Cópia para o ensaio concluída: a origem foi lida e o destino restaurado sem erros."
