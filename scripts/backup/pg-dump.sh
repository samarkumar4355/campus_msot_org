#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077

fail() { printf '%s\n' "$1" >&2; exit 1; }
: "${BACKUP_DIR:?BACKUP_DIR}"
: "${BACKUP_AGE_RECIPIENTS_FILE:?BACKUP_AGE_RECIPIENTS_FILE}"
[[ -r "$BACKUP_AGE_RECIPIENTS_FILE" ]] || fail BACKUP_AGE_RECIPIENTS_FILE
command -v age >/dev/null || fail 'age is required'
command -v node >/dev/null || fail 'node is required'
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
node "$script_dir/store.mjs" init
mkdir "$BACKUP_DIR/.lock" 2>/dev/null || fail 'Backup already running or lock needs operator review'
cleanup() { rm -f -- "$BACKUP_DIR/.lock/archive.part" "$BACKUP_DIR/.lock/errors"; rmdir "$BACKUP_DIR/.lock"; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [[ -n "${BACKUP_PG_CONTAINER:-}" ]]; then
  : "${PGUSER:?PGUSER}" "${PGDATABASE:?PGDATABASE}"
  [[ "$PGUSER" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ && "$PGDATABASE" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]] || fail 'PGUSER PGDATABASE'
  dump=(docker exec "$BACKUP_PG_CONTAINER" pg_dump --username="$PGUSER" --dbname="$PGDATABASE")
else
  : "${PGSERVICE:?PGSERVICE}" "${PGSERVICEFILE:?PGSERVICEFILE}"
  [[ -r "$PGSERVICEFILE" ]] || fail PGSERVICEFILE
  command -v pg_dump >/dev/null || fail 'pg_dump is required'
  dump=(pg_dump)
fi
args=(--format=custom --no-password --lock-wait-timeout=10s)
if [[ -n "${BACKUP_SNAPSHOT:-}" ]]; then
  [[ "$BACKUP_SNAPSHOT" =~ ^[0-9A-Fa-f]+-[0-9A-Fa-f]+-[0-9]+$ ]] || fail BACKUP_SNAPSHOT
  args+=(--snapshot="$BACKUP_SNAPSHOT")
fi
if ! "${dump[@]}" "${args[@]}" 2>"$BACKUP_DIR/.lock/errors" |
  age --encrypt --recipients-file "$BACKUP_AGE_RECIPIENTS_FILE" --output "$BACKUP_DIR/.lock/archive.part" 2>>"$BACKUP_DIR/.lock/errors"; then
  fail 'Backup failed; no completed backup replaced and no retention applied'
fi
node "$script_dir/store.mjs" finalize
