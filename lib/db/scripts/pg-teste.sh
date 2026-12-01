#!/bin/bash
set -euo pipefail

DIR="${PG_TESTE_DIR:-/var/lib/postgresql/pyx-teste}"
PORTA=54329
HOST=127.0.0.1

if [ -n "${PG_BIN:-}" ]; then
  BIN="$PG_BIN"
else
  BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1 || true)"
fi
if [ -z "$BIN" ] || [ ! -x "$BIN/pg_ctl" ]; then
  echo "Binários do Postgres não encontrados. Defina PG_BIN." >&2
  exit 1
fi

executar() {
  if [ "$(id -u)" = "0" ]; then
    su postgres -s /bin/bash -c "$(printf '%q ' "$@")"
  else
    "$@"
  fi
}

no_ar() {
  "$BIN/pg_isready" -q -h "$HOST" -p "$PORTA"
}

iniciar() {
  if no_ar; then
    echo "Postgres de teste já está em $HOST:$PORTA"
    return 0
  fi
  if [ ! -f "$DIR/PG_VERSION" ]; then
    if [ "$(id -u)" = "0" ]; then
      mkdir -p "$DIR"
      chown postgres "$DIR"
    fi
    executar "$BIN/initdb" -D "$DIR" -A trust -U postgres >/dev/null
  fi
  executar "$BIN/pg_ctl" -D "$DIR" -o "-p $PORTA -c listen_addresses=$HOST -c unix_socket_directories=/tmp" -l "$DIR/log.txt" -w start >/dev/null
  echo "Postgres de teste em $HOST:$PORTA"
}

parar() {
  if [ -f "$DIR/postmaster.pid" ]; then
    executar "$BIN/pg_ctl" -D "$DIR" -m fast -w stop >/dev/null
    echo "Postgres de teste parado"
  else
    echo "Postgres de teste não está rodando"
  fi
}

[ "${1:-}" = "--" ] && shift

case "${1:-}" in
  iniciar) iniciar ;;
  parar) parar ;;
  *) echo "Uso: pg-teste.sh iniciar|parar" >&2; exit 1 ;;
esac
