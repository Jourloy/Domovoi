#!/bin/sh
# Puts Domovoi for AI assistants on the assistant's own computer (Linux or macOS), into ~/.domovoi-assistant, and starts it. Needs
# no rights of an administrator. On a server of the owner's own: sh -s -- --site https://domovoi.example.com
# scripts/assistant.sh fills in the version and the SHA-256 of the archives.
set -eu

VERSION=__VERSION__
SOURCE="${DOMOVOI_SOURCE:-https://github.com/Jourloy/Domovoi/releases/download/v$VERSION}"
DIR="${DOMOVOI_ASSISTANT_DIR:-$HOME/.domovoi-assistant}"

fail() { echo "Error: $*" >&2; exit 1; }

# The last line calls it, so a script that has not arrived whole does nothing.
main() {
  command -v curl >/dev/null || fail "curl is needed"
  case "$(uname -s)" in
    Linux) system=linux ;;
    Darwin) system=darwin ;;
    *) fail "this works on Linux and macOS" ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) system="$system-x64" ;;
    aarch64 | arm64) system="$system-arm64" ;;
    *) fail "there is no build for $(uname -m)" ;;
  esac
  case "$system" in
    linux-x64) sum=__SHA_linux_x64__ ;;
    linux-arm64) sum=__SHA_linux_arm64__ ;;
    darwin-x64) sum=__SHA_darwin_x64__ ;;
    darwin-arm64) sum=__SHA_darwin_arm64__ ;;
  esac

  mkdir -p "$DIR/versions"
  chmod 700 "$DIR"
  fresh="$(mktemp -d "$DIR/install.XXXXXX")"
  trap 'rm -rf "$fresh"' EXIT
  file="domovoi-assistant-$VERSION-$system.tar.gz"
  echo "Downloading $file"
  curl -fsSL --retry 3 -o "$fresh/$file" "$SOURCE/$file"
  if command -v sha256sum >/dev/null; then got="$(sha256sum "$fresh/$file")"; else got="$(shasum -a 256 "$fresh/$file")"; fi
  [ "${got%% *}" = "$sum" ] || fail "$file did not arrive whole"
  tar -xzf "$fresh/$file" -C "$fresh"
  [ "$("$fresh/domovoi-assistant/domovoi-assistant" version)" = "$VERSION" ] || fail "the app does not start on this computer"

  # An earlier one hands over; its settings stay.
  [ ! -x "$DIR/current/domovoi-assistant" ] || "$DIR/current/domovoi-assistant" stop >/dev/null || true
  rm -rf "$DIR/versions/$VERSION"
  mv "$fresh/domovoi-assistant" "$DIR/versions/$VERSION"
  rm -f "$DIR/current"
  ln -s "versions/$VERSION" "$DIR/current"
  printf '#!/bin/sh\nexport DOMOVOI_ASSISTANT_DIR="$(CDPATH='\'\'' cd -- "$(dirname -- "$0")" && pwd)"\nexec "$DOMOVOI_ASSISTANT_DIR/current/domovoi-assistant" "$@"\n' >"$DIR/domovoi-assistant"
  chmod +x "$DIR/domovoi-assistant"
  "$DIR/domovoi-assistant" start "$@"
  echo
  echo "Domovoi runs. Its command is $DIR/domovoi-assistant"
}
main "$@"
