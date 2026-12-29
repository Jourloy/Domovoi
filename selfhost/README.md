# Domovoi on your own server

The same Domovoi without plans and limits: the site, the API, the files and the database are on your server, and people
sign in with an email and a password. It is a beta: update often and keep copies.

Domovoi is licensed under the [MIT License](../LICENSE.md).

## Install

You need a Linux server on x86-64 with [Docker](https://docs.docker.com/engine/install/) and free ports 80 and 443, and
two DNS names that point at it: `domovoi.example.com` and `files.domovoi.example.com`.

```bash
curl -fsSL https://github.com/Jourloy/Domovoi/releases/latest/download/install.sh | bash
```

The script asks for the domain and your email, whether to send anonymous statistics, puts everything into `~/domovoi`
(`DOMOVOI_DIR` changes that) and prints your password. Open the printed URL, sign in and create a workspace.
Click **Download the app** in the sidebar to download the matching desktop app. Install it, choose
**Use your own server** and enter the full URL printed by the installer.

Other people come by an invite link from **Settings → Workspace**: it lets them make an account. Without an invite
nobody can.

To try it on your computer, answer `domovoi.localhost`: it needs no DNS and no certificate.

## Update

Nothing updates by itself. When a version is out, the site tells the admin; **Settings → Server** has the button. The same by
hand:

```bash
~/domovoi/update.sh
```

It downloads the new version, saves the database to `backups/` (the last five stay) and starts it. If something cannot be
downloaded, the server goes on as it was. The desktop app then offers to move to the version of your server, also only when
you agree.

The button works through the container `updater`, which holds Docker's socket: that is as good as root on the server. It has no
network, and the site can only ask it to run `update.sh`. To do without it, take `updates` out of `COMPOSE_PROFILES` in `.env` and run
`docker compose up -d --remove-orphans`; the site will then show the command instead.

## Copies

`update.sh` copies only the database. For a full copy keep `.env`, `backups/` and the volume `domovoi-server_files`. To bring the
database back:

```bash
cd ~/domovoi && docker compose stop api telegram && docker compose exec -T db pg_restore -U domovoi -d domovoi --clean --if-exists < backups/NAME.dump && docker compose up -d
```

## Your own PostgreSQL or S3

Change `.env` and run `docker compose up -d --remove-orphans`. The data does not move by itself.

- PostgreSQL 18: `DATABASE_DSN=postgres://user:password@host:5432/database`, and take `db` out of `COMPOSE_PROFILES`.
  `update.sh` does not copy such a database.
- S3: `MINIO_ENDPOINT=https://s3.example.com`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, `MINIO_BUCKET`, `MINIO_REGION`, take
  `files` out of `COMPOSE_PROFILES` and delete `FILES_URL` and `FILES_HOST`. Browsers open this address themselves, so it has
  to be public. The key should be able to set the bucket's CORS; otherwise allow `GET` and `PUT` from your site by hand.

Changes to `compose.yaml` are lost on an update: put them into `compose.override.yaml`.

## Passwords

People change theirs in **Settings → Profile**. A forgotten one is replaced from the server, which also signs the person
out everywhere:

```bash
cd ~/domovoi && docker compose exec api domovoi-api account someone@example.com
```

## Anonymous statistics

Once a day the server sends one report about the day before to `domovoi.jourloy.com`: a random number of the
installation, the version, how many people, workspaces, projects, issues and files there are, how many issues were made
and completed, runs by agent, model and kind of work with their tokens and errors, and the systems of the computers. Models
and agents with names of your own go as `other`. There are no names, texts, emails or addresses in it.

Turn it off at the installation, or later in **Settings → Server**, where the whole report is shown. The code is
[`backend/src/telemetry.rs`](../backend/src/telemetry.rs).

## Optional

- A Telegram bot that writes when an issue waits for a person: `TELEGRAM_BOT_TOKEN` in `.env`.
- Statistics of YouTube channels: `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET` of your OAuth client, with the redirect
  address `https://domovoi.example.com/youtube/callback`.
- A blog on the same server or in the same network: if Domovoi says that its address is inside its own network, name its hosts in
  `TRUSTED_HOSTS`, separated by commas: `blog.example.com,example.com`.
- Claude, ChatGPT and other assistants in a browser, with the address from **Settings → Assistants**: nothing to set up, but they come
  from the internet, so the server has to be reachable from there over https on port 443.
