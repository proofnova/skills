#!/usr/bin/env bash
# Adds the search bundle to snc-skills-server/offline, so an offline PC has meaning search too:
#   search-model.tar.gz         the embedding model (multilingual-e5-small, int8 ONNX), any OS
#   search-linux-x64.tar.gz     onnxruntime-node (Linux x64 binaries) and @huggingface/tokenizers
#   search-windows-x64.tar.gz   the same with the Windows x64 binaries
# bootstrap.sh / bootstrap.ps1 unpack them into <workspace>/.snc-tools/search, where
# snc-skills-client/semantic.mjs finds them when the app has no node_modules or model of its own.
# Files over 45MB are split like the runtimes, and parts.txt lists their SHA-256.
#
# Needs the client's node_modules (npm ci) and model (npm run model:install), tar, gzip, split, sha256sum:
#   bash packaging/build-offline-search.sh
# build-offline.sh runs it at its end.
set -euo pipefail

PART_SIZE=45M
server="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
client="$(dirname -- "$server")/snc-skills-client"
out="$server/offline"
model="$client/models/multilingual-e5-small"
[[ -f "$model/model.onnx" ]] || { printf 'snc-skills-client에서 npm run model:install을 먼저 실행하세요.\n' >&2; exit 1; }
modules=(onnxruntime-node onnxruntime-common @huggingface/tokenizers)
for module in "${modules[@]}"; do
  [[ -f "$client/node_modules/$module/package.json" ]] || { printf 'snc-skills-client에서 npm ci를 먼저 실행하세요: %s\n' "$module" >&2; exit 1; }
done
mkdir -p -- "$out"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
pack() { # FOLDER NAME ENTRY: a reproducible tar.gz of FOLDER/ENTRY
  tar -C "$1" --sort=name --owner=0 --group=0 --numeric-owner --mtime=@0 -I 'gzip -6 -n' -cf "$work/$2" "$3"
}

mkdir -p -- "$work/model/models/multilingual-e5-small"
cp -- "$model"/model.onnx "$model"/tokenizer.json "$model"/tokenizer_config.json "$model"/config.json "$work/model/models/multilingual-e5-small/"
pack "$work/model" search-model.tar.gz models
for os in linux windows; do
  keep="$([[ $os == windows ]] && echo win32 || echo linux)"
  stage="$work/$os"
  mkdir -p -- "$stage/node_modules/@huggingface"
  for module in "${modules[@]}"; do cp -r -- "$client/node_modules/$module" "$stage/node_modules/$module"; done
  # Only this OS's x64 binaries (the package carries every platform's).
  for folder in "$stage"/node_modules/onnxruntime-node/bin/napi-v*/*; do
    [[ "$(basename -- "$folder")" == "$keep" ]] || rm -rf -- "$folder"
  done
  rm -rf -- "$stage"/node_modules/onnxruntime-node/bin/napi-v*/"$keep"/arm64
  pack "$stage" "search-$os-x64.tar.gz" node_modules
done

# Replace the previous search parts and their lines in parts.txt / .gitignore.
rm -f -- "$out"/search-*
[[ -f "$out/parts.txt" ]] || printf '# sha256 os size path parts (joined by bootstrap.sh / bootstrap.ps1)\n' > "$out/parts.txt"
[[ -f "$out/.gitignore" ]] || printf '# Joined from parts on first run (see parts.txt).\n' > "$out/.gitignore"
[[ -f "$out/.gitattributes" ]] || printf '* -text -diff\n' > "$out/.gitattributes"
grep -v ' search-' "$out/parts.txt" > "$work/parts.txt" || true
grep -v '^/search-' "$out/.gitignore" > "$work/gitignore" || true
for archive in search-model.tar.gz search-linux-x64.tar.gz search-windows-x64.tar.gz; do
  case "$archive" in *linux*) os=linux ;; *windows*) os=windows ;; *) os=any ;; esac
  sum="$(sha256sum -- "$work/$archive" | cut -d' ' -f1)"
  size="$(stat -c %s -- "$work/$archive")"
  split -b "$PART_SIZE" -d -a 3 --numeric-suffixes=1 -- "$work/$archive" "$out/$archive."
  count="$(find "$out" -maxdepth 1 -name "$archive.[0-9][0-9][0-9]" | wc -l)"
  printf '%s %s %s %s %s\n' "$sum" "$os" "$size" "$archive" "$count" >> "$work/parts.txt"
  printf '/%s\n' "$archive" >> "$work/gitignore"
done
cp -- "$work/parts.txt" "$out/parts.txt"
cp -- "$work/gitignore" "$out/.gitignore"
du -ch -- "$out"/search-* | tail -1
