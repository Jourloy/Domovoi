#!/usr/bin/env bash
# Puts Domovoi on this server with Docker. Asks for a domain and an email, makes up the passwords, starts everything.
# Without a terminal: DOMOVOI_DOMAIN, DOMOVOI_EMAIL and, to turn the statistics off, DOMOVOI_TELEMETRY=off.
set -euo pipefail

SOURCE="${DOMOVOI_SOURCE:-https://github.com/Jourloy/Domovoi/releases/latest/download}"
DIR="${DOMOVOI_DIR:-$HOME/domovoi}"

fail() { echo "Error: $*" >&2; exit 1; }
secret() { head -c "$1" /dev/urandom | od -An -v -tx1 | tr -d ' \n'; }
ask() { # the question; the answer comes from the terminal, as the script itself may come through a pipe
  { : </dev/tty; } 2>/dev/null || fail "there is no terminal to ask in: set DOMOVOI_DOMAIN and DOMOVOI_EMAIL"
  local answer
  read -r -p "$1" answer </dev/tty
  echo "$answer"
}

main() {
  command -v curl >/dev/null || fail "curl is needed"
  command -v docker >/dev/null || fail "Docker is needed: https://docs.docker.com/engine/install/"
  docker compose version >/dev/null 2>&1 || fail "the Docker Compose plugin is needed: https://docs.docker.com/compose/install/"
  docker info >/dev/null 2>&1 || fail "Docker does not answer: start it, or run this as a user who may use it"
  [[ ! -e "$DIR/.env" ]] || fail "Domovoi is already in $DIR. To update it, run $DIR/update.sh"

  # Its database has a password of its own, which was in the .env that is gone.
  if [[ -n "$(docker volume ls -q --filter name='^domovoi-server_')$(docker ps -aq --filter label=com.docker.compose.project=domovoi-server)" ]]; then
    fail "there is an earlier Domovoi in Docker, but no $DIR/.env. Bring its .env back, or remove its containers and the volumes domovoi-server_*"
  fi

  echo "Domovoi is licensed under GNU AGPL version 3. See https://github.com/Jourloy/Domovoi/blob/v__VERSION__/LICENSE.md"
  echo
  local domain="${DOMOVOI_DOMAIN:-}" email="${DOMOVOI_EMAIL:-}" telemetry="${DOMOVOI_TELEMETRY:-}"
  if [[ -z "$domain" ]]; then
    echo "Point two names at this server first: the one you choose and files. before it."
    domain="$(ask 'Domain, such as domovoi.example.com: ')"
  fi
  domain="$(tr '[:upper:]' '[:lower:]' <<<"$domain")"
  [[ "$domain" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ && "$domain" == *.* ]] || fail "'$domain' is not a domain"
  [[ -n "$email" ]] || email="$(ask 'Your email, to sign in with: ')"
  [[ "$email" =~ ^[^[:space:]@]+@[^[:space:]@]+$ ]] || fail "'$email' is not an email"
  if [[ -z "$telemetry" ]]; then
    if [[ -n "${DOMOVOI_DOMAIN:-}" ]]; then
      telemetry=on
    else
      echo "Once a day the server sends anonymous numbers to Domovoi: how many issues were done, by which agents and models."
      echo "No names, texts, emails or addresses. The whole report is in the settings, where you can also turn it off."
      [[ "$(ask 'Send them? [Y/n] ')" =~ ^[nN] ]] && telemetry=off || telemetry=on
    fi
  fi
  [[ "$telemetry" == on || "$telemetry" == off ]] || fail "DOMOVOI_TELEMETRY is on or off"
  # Names under .localhost are for a try on your own computer: they need no DNS and no certificate.
  local scheme=https
  [[ "$domain" == *.localhost ]] && scheme=http

  # The button that updates the server works through this socket; without it update.sh is run by hand.
  local profiles=db,files
  [[ ! -S /var/run/docker.sock ]] || profiles+=,updates

  mkdir -p "$DIR"
  cd "$DIR"
  DIR="$PWD"
  local file
  for file in compose.yaml Caddyfile garage.toml update.sh; do
    curl -fsSL "$SOURCE/$file" -o "$file" || fail "could not download $file"
  done
  chmod +x update.sh
  (
    umask 077
    cat >.env <<ENV
SITE_URL=$scheme://$domain
FILES_URL=$scheme://files.$domain
FILES_HOST=files.$domain
# This folder, for the updates from the site.
HOST_DIR=$DIR
# Anonymous statistics: on or off. What is chosen in the settings of the site comes first.
TELEMETRY=$telemetry

# The PostgreSQL and the S3 storage that come along. To use your own, see README.md.
COMPOSE_PROFILES=$profiles
POSTGRES_PASSWORD=$(secret 24)
MINIO_ACCESS_KEY=GK$(secret 12)
MINIO_SECRET_KEY=$(secret 32)
GARAGE_RPC_SECRET=$(secret 32)

# Encrypts the keys and tokens people save on the site. With another one they have to be entered again.
SECRETS_KEY=$(head -c 32 /dev/urandom | base64 | tr -d '\n')

# Optional: a bot from BotFather that writes when an issue waits for a person.
TELEGRAM_BOT_TOKEN=
# Optional: an OAuth client of Google Cloud for the statistics of YouTube channels.
YOUTUBE_CLIENT_ID=
YOUTUBE_CLIENT_SECRET=
ENV
  )

  echo "Starting Domovoi in ${DIR}…"
  docker compose up -d --wait --quiet-pull || fail "it did not start. See why: cd $DIR && docker compose logs
Then finish the installation: docker compose up -d --wait && docker compose exec api domovoi-api account $email"
  local password
  password="$(docker compose exec -T api domovoi-api account "$email" </dev/null)" || fail "could not make the account"

  cat <<DONE

Domovoi is running: $scheme://$domain
  Email:    $email
  Password: $password
Change the password in the settings. In the app, choose "Use your own server" and enter $scheme://$domain

Update:                in the settings of the site, or $DIR/update.sh
A forgotten password:  cd $DIR && docker compose exec api domovoi-api account <email>
Keep a copy of $DIR/.env: without it the saved keys and the backups are of little use.
DONE
}

main
