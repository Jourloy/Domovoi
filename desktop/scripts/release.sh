#!/usr/bin/env bash
# Builds the Windows, macOS and Linux installers and the app for AI assistants on this Mac and puts them into a draft release on
# GitHub, where installed copies look for updates and the site takes its download links. selfhost/release.sh adds the server
# and publishes the draft. Needs `gh auth login`.
set -euo pipefail
cd "$(dirname "$0")/.."

REPO=Jourloy/Domovoi

[[ -z "$(git status --porcelain -- .)" ]] || { echo "Commit the changes in desktop/ first" >&2; exit 1; }

version="$(node -p 'require("./package.json").version')"
feed="$(node -p 'require("./package.json").build.publish.url')"
commit="$(git rev-parse HEAD)"
gh api "repos/$REPO/commits/$commit" --silent || { echo "Push the commit to $REPO first" >&2; exit 1; }
draft="$(gh release view "v$version" -R "$REPO" --json isDraft --jq .isDraft 2>/dev/null || true)"
if [[ "$draft" == false ]]; then
  echo "$version is already published: bump the version in package.json" >&2
  exit 1
fi

rm -rf dist
npm ci
npm run dist
scripts/assistant.sh

# Load the packaged updater before offering any of the builds to installed copies.
app=dist/mac/Domovoi.app
if [[ "$(uname -m)" == arm64 ]]; then app=dist/mac-arm64/Domovoi.app; fi
ELECTRON_RUN_AS_NODE=1 "$app/Contents/MacOS/Domovoi" -e '
  const [expected, ...archives] = process.argv.slice(1);
  for (const archive of archives) {
    const { feed } = require("./" + archive + "/src/updates.js");
    require("node:assert/strict").equal(feed().url, expected);
  }
' "$feed" dist/mac*/Domovoi.app/Contents/Resources/app.asar dist/*-unpacked/resources/app.asar

# Every file a manifest names has to be there: GitHub gives a draft no public links to check later.
for manifest in latest.yml latest-mac.yml latest-linux.yml; do
  for file in $(sed -n 's/^  - url: //p' "dist/$manifest"); do
    [[ -f "dist/$file" ]] || { echo "$manifest names $file, which is not in dist/" >&2; exit 1; }
  done
done

if [[ -z "$draft" ]]; then
  gh release create "v$version" -R "$REPO" --draft --target "$commit" --title "$version" \
    --notes "How to install Domovoi on your own server: [selfhost/README.md](https://github.com/$REPO/blob/v$version/selfhost/README.md)."
else
  gh release edit "v$version" -R "$REPO" --draft --target "$commit"
fi
gh release upload "v$version" "dist/Domovoi-$version-"* dist/latest*.yml dist/assistant/* -R "$REPO" --clobber
echo "The installers of $version are in a draft release. Publish it with selfhost/release.sh"
