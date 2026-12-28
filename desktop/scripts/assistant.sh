#!/usr/bin/env bash
# Builds the app for AI assistants (assistant/) for every system into dist/assistant/: an archive with Node.js and the code, the
# installer assistant.sh and assistant.json, by which installed copies update. release.sh puts them into the release.
set -euo pipefail
cd "$(dirname "$0")/.."

NODE=v24.24.0
SYSTEMS=(linux-x64 linux-arm64 darwin-x64 darwin-arm64)
# What assistant/ takes from the desktop app.
SHARED=(agents.js commands.js connect.js domovoi.js free-pictures.js mcp.js pages.js services.js temp.js updates.js ui/language.js)

version="$(node -p 'require("./package.json").version')"
out="$PWD/dist/assistant"
rm -rf "$out"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cache="$PWD/node_modules/.cache/domovoi-assistant"
mkdir -p "$out" "$cache"
sed "s/__VERSION__/$version/" assistant/install.sh >"$out/assistant.sh"

curl -fsSL "https://nodejs.org/dist/$NODE/SHASUMS256.txt" -o "$work/sums"
build() { # the system: its archive and, in the work folder, the sum of it
  local system="$1" node="node-$NODE-$1" app="$work/$1/domovoi-assistant" name="domovoi-assistant-$version-$1.tar.gz" file
  # A download that stalls goes on from where it stopped, and what is here already is not asked for again.
  whole() { (cd "$cache" && grep " $node.tar.gz\$" "$work/sums" | shasum -a 256 -c - >/dev/null 2>&1); }
  whole || curl -fsSL -C - --retry 10 --retry-all-errors --speed-limit 200000 --speed-time 10 "https://nodejs.org/dist/$NODE/$node.tar.gz" -o "$cache/$node.tar.gz"
  whole || { echo "$node.tar.gz is not what nodejs.org says it is" >&2; rm -f "$cache/$node.tar.gz"; return 1; }
  tar -xzf "$cache/$node.tar.gz" -C "$work" "$node/bin/node" "$node/LICENSE"

  mkdir -p "$app/src/ui" "$app/assistant"
  cp "$work/$node/bin/node" "$app/node"
  cp "$work/$node/LICENSE" "$app/LICENSE.node"
  cp ../LICENSE.md "$app/"
  cp assistant/*.js "$app/assistant/"
  cp assistant/domovoi-assistant "$app/"
  for file in "${SHARED[@]}"; do cp "src/$file" "$app/src/$file"; done
  echo "{\"name\": \"domovoi-assistant\", \"version\": \"$version\"}" >"$app/package.json"
  # Its code has to find everything it needs.
  [[ "$(node "$app/assistant/main.js" version)" == "$version" ]]

  COPYFILE_DISABLE=1 tar --uid 0 --gid 0 --no-xattrs -czf "$out/$name" -C "$work/$system" domovoi-assistant
  shasum -a 256 "$out/$name" | cut -d ' ' -f 1 >"$work/$system.sum"
}
jobs=()
for system in "${SYSTEMS[@]}"; do
  (build "$system") &
  jobs+=($!)
done
for job in "${jobs[@]}"; do wait "$job"; done

files=""
for system in "${SYSTEMS[@]}"; do
  sum="$(cat "$work/$system.sum")"
  sed -i.bak "s/__SHA_${system/-/_}__/$sum/" "$out/assistant.sh"
  files+="${files:+,}\"$system\":{\"name\":\"domovoi-assistant-$version-$system.tar.gz\",\"sha256\":\"$sum\"}"
done
rm "$out/assistant.sh.bak"
if grep -n '__' "$out/assistant.sh"; then echo "The installer is not filled in" >&2; exit 1; fi
echo "{\"version\":\"$version\",\"files\":{$files}}" >"$out/assistant.json"
echo "Built the app for AI assistants, $version, into $out"
