#!/bin/sh
# Updates Domovoi to the latest version. Saves a copy of the database to backups/ first. The site runs it too, in a
# container without bash and curl: keep to plain sh.
set -eu

SOURCE="${DOMOVOI_SOURCE:-https://github.com/Jourloy/Domovoi/releases/latest/download}"
FILES="compose.yaml Caddyfile garage.toml update.sh"
KEEP=5

download() { # address, file
  if command -v curl >/dev/null; then curl -fsSL "$1" -o "$2"; else wget -qO "$2" "$1"; fi
}

# In a function, so that the shell has read all of it before the file is replaced.
main() {
  cd "$(dirname "$0")"
  [ -f .env ] || { echo "Error: no .env here, install Domovoi first" >&2; exit 1; }

  # Everything new comes first: if something cannot be downloaded, the server goes on as it was.
  new="$(mktemp -d)"
  trap 'rm -rf "$new"' EXIT
  for file in $FILES; do download "$SOURCE/$file" "$new/$file"; done
  docker compose --project-directory . -f "$new/compose.yaml" pull --quiet

  if docker compose ps --services --status running | grep -qx db; then
    (umask 077; mkdir -p backups)
    copy="backups/$(date -u +%Y%m%d-%H%M%S).dump"
    (umask 077; docker compose exec -T db pg_dump -U domovoi -Fc domovoi </dev/null >"$copy.part")
    mv "$copy.part" "$copy"
    echo "The database is saved to $copy"
    # The names sort by time.
    for old in $(ls -r backups/*.dump | tail -n "+$((KEEP + 1))"); do rm -- "$old"; done
  else
    echo "The database is not in this Compose project or is off: no copy is made"
  fi

  for file in $FILES; do cat "$new/$file" >"$file"; done
  docker compose up -d --wait --remove-orphans
  # A changed Caddyfile is not a reason for Compose to start Caddy again.
  docker compose restart caddy
  echo "Domovoi is up to date"
}

# On one line: by the time main ends, the rest of the file is already of the new version.
main; exit
