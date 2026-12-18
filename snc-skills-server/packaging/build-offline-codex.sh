#!/usr/bin/env bash
# Adds the app's pinned Codex (snc-skills-client/codex-version.json) to snc-skills-server/offline, so an offline PC
# gets it without the npm registry:
#   codex-<version>-linux-x64.tgz   the @openai/codex platform package for Ubuntu, exactly as npm serves it
#   codex-<version>-win32-x64.tgz   the same for Windows
# Split into 45MB parts like the runtimes (GitHub takes no file over 100MB); parts.txt lists their SHA-256 and
# bootstrap.sh / bootstrap.ps1 join this OS's one. The app (codex-install.mjs) unpacks it into its data folder on
# start after checking the SHA-512 in codex-version.json.
#
# Needs curl, node, split, sha256sum and the network once:
#   bash packaging/build-offline-codex.sh
set -euo pipefail

PART_SIZE=45M
server="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
client="$(dirname -- "$server")/snc-skills-client"
out="$server/offline"
pin="$client/codex-version.json"
[[ -f "$pin" ]] || { printf '%s가 없습니다.\n' "$pin" >&2; exit 1; }
version="$(node -p 'require(process.argv[1]).version' "$pin")"
mkdir -p -- "$out"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT

rm -f -- "$out"/codex-*
[[ -f "$out/parts.txt" ]] || printf '# sha256 os size path parts (joined by bootstrap.sh / bootstrap.ps1)\n' > "$out/parts.txt"
[[ -f "$out/.gitignore" ]] || printf '# Joined from parts on first run (see parts.txt).\n' > "$out/.gitignore"
[[ -f "$out/.gitattributes" ]] || printf '* -text -diff\n' > "$out/.gitattributes"
grep -v ' codex-' "$out/parts.txt" > "$work/parts.txt" || true
grep -v '^/codex-' "$out/.gitignore" > "$work/gitignore" || true
for key in linux-x64 win32-x64; do
  archive="codex-$version-$key.tgz"
  os="$([[ $key == win32-* ]] && echo windows || echo linux)"
  curl -fsSL --retry 3 -o "$work/$archive" "https://registry.npmjs.org/@openai/codex/-/$archive"
  want="$(node -p 'require(process.argv[1]).packages[process.argv[2]]' "$pin" "$key")"
  got="sha512-$(openssl dgst -sha512 -binary -- "$work/$archive" | base64 -w0)"
  [[ "$got" == "$want" ]] || { printf 'SHA-512가 codex-version.json과 다릅니다: %s\n' "$archive" >&2; exit 1; }
  sum="$(sha256sum -- "$work/$archive" | cut -d' ' -f1)"
  size="$(stat -c %s -- "$work/$archive")"
  split -b "$PART_SIZE" -d -a 3 --numeric-suffixes=1 -- "$work/$archive" "$out/$archive."
  count="$(find "$out" -maxdepth 1 -name "$archive.[0-9][0-9][0-9]" | wc -l)"
  printf '%s %s %s %s %s\n' "$sum" "$os" "$size" "$archive" "$count" >> "$work/parts.txt"
  printf '/%s\n' "$archive" >> "$work/gitignore"
done
cp -- "$work/parts.txt" "$out/parts.txt"
cp -- "$work/gitignore" "$out/.gitignore"
du -ch -- "$out"/codex-* | tail -1
