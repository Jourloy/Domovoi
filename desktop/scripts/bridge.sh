#!/usr/bin/env bash
# Copies of the app up to 0.7.15 look for updates in the old bucket, not in the releases on GitHub. This puts the manifests
# of the published version there, with links to the files on GitHub. Run it after selfhost/release.sh while such copies are
# still in use. Needs `awscli` and the keys of the bucket in desktop/.env.
set -euo pipefail
cd "$(dirname "$0")/.."

OLD=https://bveu.jourloy.com
source .env
: "${MINIO_ACCESS_KEY_ID:?is empty in desktop/.env}" "${MINIO_SECRET_ACCESS_KEY:?is empty in desktop/.env}"
export AWS_ACCESS_KEY_ID="$MINIO_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$MINIO_SECRET_ACCESS_KEY"
export AWS_DEFAULT_REGION=us-east-1 AWS_EC2_METADATA_DISABLED=true
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

version="$(node -p 'require("./package.json").version')"
files="https://github.com/Jourloy/Domovoi/releases/download/v$version"
out="$(mktemp -d)"
trap 'rm -r "$out"' EXIT
for manifest in latest.yml latest-mac.yml latest-linux.yml; do
  curl -fsSL "$files/$manifest" | sed -E "s#(url|path): Domovoi-#\1: $files/Domovoi-#" >"$out/$manifest"
done
# A copy on a server of one's own asks for the version of that server, the others for the latest.
for place in "versions/$version/" ""; do
  aws s3 cp "$out/" "s3://domovoi/desktop/$place" --endpoint-url "$OLD" --recursive --cache-control no-store --content-type text/yaml
  for manifest in latest.yml latest-mac.yml latest-linux.yml; do
    curl -fsS "$OLD/domovoi/desktop/$place$manifest" | cmp - "$out/$manifest"
  done
done
echo "Copies up to 0.7.15 are offered $version"
