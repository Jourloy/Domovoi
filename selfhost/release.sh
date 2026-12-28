#!/usr/bin/env bash
# Publishes the version of desktop/package.json: the images go to ghcr.io, the files of the installation to the draft
# release on GitHub that `npm run release` in desktop/ made for the installers, and then the release is published.
# Needs `gh auth login` and `docker login ghcr.io` with the right to write packages.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

PLATFORMS="${PLATFORMS:-linux/amd64}"
FILES=(compose.yaml Caddyfile garage.toml install.sh update.sh)
REPO=Jourloy/Domovoi

[[ -z "$(git status --porcelain -- backend telegram frontend selfhost desktop/package.json LICENSE.md ':!frontend/next-env.d.ts')" ]] || { echo "Commit the changes first" >&2; exit 1; }

version="$(node -p 'require("./desktop/package.json").version')"
commit="$(git rev-parse HEAD)"
gh api "repos/$REPO/commits/$commit" --silent || { echo "Push the commit to $REPO first" >&2; exit 1; }
# The app and the server are one version, so they come out together, from one commit.
case "$(gh release view "v$version" -R "$REPO" --json isDraft,targetCommitish,assets --jq '"\(.isDraft) \(.targetCommitish) \([.assets[].name | select(test("^(latest.*\\.yml|assistant\\.json)$"))] | length)"' 2>/dev/null)" in
  "true $commit 4") ;;
  false*) echo "$version is already published: bump the version in desktop/package.json" >&2; exit 1 ;;
  *) echo "Run npm run release in desktop/ on this commit first: there is no draft release with the installers" >&2; exit 1 ;;
esac

build() { # name, then what docker build takes
  local name="$1"; shift
  docker buildx build --platform "$PLATFORMS" --push -t "ghcr.io/jourloy/domovoi-$name:$version" \
    --label org.opencontainers.image.version="$version" \
    --label org.opencontainers.image.licenses=MIT "$@"
}
build api backend
build telegram -f telegram/Dockerfile .
build web frontend

# A new package on ghcr.io is private, and servers download the images without signing in.
for name in api telegram web; do
  token="$(curl -fsS "https://ghcr.io/token?scope=repository:jourloy/domovoi-$name:pull" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')" || token=""
  curl -fsS -o /dev/null -H "Authorization: Bearer $token" -H 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json' \
    "https://ghcr.io/v2/jourloy/domovoi-$name/manifests/$version" ||
    { echo "Make the package domovoi-$name public in its settings on GitHub and run this again" >&2; exit 1; }
done

out="$(mktemp -d)"
trap 'rm -r "$out"' EXIT
for file in "${FILES[@]}"; do sed "s/__VERSION__/$version/g" "selfhost/$file" >"$out/$file"; done
echo "$version" >"$out/version"

# The release is published last: until then nobody is offered the new version.
gh release upload "v$version" "$out"/* -R "$REPO" --clobber
gh release edit "v$version" -R "$REPO" --draft=false --latest
for file in "${FILES[@]}" version; do
  curl -fsSL "https://github.com/$REPO/releases/download/v$version/$file" | cmp - "$out/$file"
done
for manifest in latest.yml latest-mac.yml latest-linux.yml; do
  for file in $(curl -fsSL "https://github.com/$REPO/releases/latest/download/$manifest" | sed -n 's/^  - url: //p'); do
    curl -fsSLI -o /dev/null "https://github.com/$REPO/releases/download/v$version/$file"
  done
done
# assistant.sh names the same archives as assistant.json.
for file in assistant.sh $(curl -fsSL "https://github.com/$REPO/releases/latest/download/assistant.json" | grep -o 'domovoi-assistant-[^"]*'); do
  curl -fsSLI -o /dev/null "https://github.com/$REPO/releases/download/v$version/$file"
done
echo "Published $version to https://github.com/$REPO/releases/tag/v$version"
