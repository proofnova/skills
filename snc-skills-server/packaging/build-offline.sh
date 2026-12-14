#!/usr/bin/env bash
# Builds snc-skills-server/offline: ready-to-run runtimes for Linux x64 and Windows x64, so a fresh
# clone starts without installing or downloading anything. Each runtime holds Node.js, a portable
# CPython (python-build-standalone, standard library only: ai-data-bank's scripts need no packages), and
# the Electron app shell. Local search uses the SQLite built into Node and Electron (node:sqlite), so no
# OpenViking, llama-cpp-python or embedding model is bundled. bootstrap.sh / bootstrap.ps1 unpack the one for this computer into
# <workspace>/.snc-tools/runtime on first run (about a minute) and use it from then on.
# Files over 45MB are split into .001, .002, ... parts (GitHub refuses files over 100MB);
# offline/parts.txt lists the SHA-256 of each joined file.
#
# Needs internet, curl, tar, gzip, unzip, split, sha256sum and node:
#   bash packaging/build-offline.sh
# Re-run it after changing Node.js, Python or Electron versions.
set -euo pipefail

NODE_VERSION=22.23.5
PYTHON_RELEASE=20261110
PYTHON_VERSION=3.14.10
PART_SIZE=45M

server="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
workspace="$(dirname -- "$server")"
client="$workspace/snc-skills-client"
out="$server/offline"
work="${WORK:-${XDG_CACHE_HOME:-$HOME/.cache}/snc-offline-build}"
electron="$(node -p "require('$client/package.json').devDependencies.electron.replace(/^[^0-9]*/,'')")"
python_minor="${PYTHON_VERSION%.*}"
mkdir -p -- "$work"

get() { # URL FILE: downloads once into the work folder
  if [[ ! -s "$work/$2" ]]; then
    curl -fL --retry 3 -sS -o "$work/$2.part" -- "$1"
    mv -f -- "$work/$2.part" "$work/$2"
  fi
}

pbs="https://github.com/astral-sh/python-build-standalone/releases/download/$PYTHON_RELEASE"
python_linux="cpython-$PYTHON_VERSION+$PYTHON_RELEASE-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz"
python_windows="cpython-$PYTHON_VERSION+$PYTHON_RELEASE-x86_64-pc-windows-msvc-install_only_stripped.tar.gz"
get "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-x64.tar.xz" "node-v$NODE_VERSION-linux-x64.tar.xz"
get "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-win-x64.zip" "node-v$NODE_VERSION-win-x64.zip"
get "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt" node-SHASUMS256.txt
get "$pbs/${python_linux//+/%2B}" "$python_linux"
get "$pbs/${python_windows//+/%2B}" "$python_windows"
get "$pbs/SHA256SUMS" "python-$PYTHON_RELEASE-SHA256SUMS"
get "https://github.com/electron/electron/releases/download/v$electron/electron-v$electron-linux-x64.zip" "electron-v$electron-linux-x64.zip"
get "https://github.com/electron/electron/releases/download/v$electron/electron-v$electron-win32-x64.zip" "electron-v$electron-win32-x64.zip"
get "https://github.com/electron/electron/releases/download/v$electron/SHASUMS256.txt" electron-SHASUMS256.txt
(cd -- "$work" && grep -E " (node-v$NODE_VERSION-linux-x64.tar.xz|node-v$NODE_VERSION-win-x64.zip)\$" node-SHASUMS256.txt | sha256sum -c --quiet -)
(cd -- "$work" && grep -F -e "  $python_linux" -e "  $python_windows" "python-$PYTHON_RELEASE-SHA256SUMS" | sha256sum -c --quiet -)
(cd -- "$work" && grep -E " \*?(electron-v$electron-(linux-x64|win32-x64).zip)\$" electron-SHASUMS256.txt | sed 's/ \*/  /' | sha256sum -c --quiet -)

# ---- Linux runtime: installed with its own Python ----
stage="$work/stage-linux/runtime"
rm -rf -- "$work/stage-linux"
mkdir -p -- "$stage/node" "$stage/electron"
tar -xJf "$work/node-v$NODE_VERSION-linux-x64.tar.xz" -C "$stage/node" --strip-components=1
rm -rf -- "$stage/node/include" "$stage/node/share"
tar -xzf "$work/$python_linux" -C "$stage"
unzip -q "$work/electron-v$electron-linux-x64.zip" -d "$stage/electron"
python="$stage/python/bin/python3"

# ---- Windows runtime ----
wstage="$work/stage-windows/runtime"
rm -rf -- "$work/stage-windows"
mkdir -p -- "$wstage" "$wstage/electron"
unzip -q "$work/node-v$NODE_VERSION-win-x64.zip" -d "$wstage"
mv -- "$wstage/node-v$NODE_VERSION-win-x64" "$wstage/node"
tar -xzf "$work/$python_windows" -C "$wstage"
unzip -q "$work/electron-v$electron-win32-x64.zip" -d "$wstage/electron"

# Bytecode compiled ahead (valid regardless of file times) so the first start does not compile.
for name in linux windows; do
  root="$work/stage-$name/runtime/python/$([[ $name == linux ]] && echo "lib/python$python_minor" || echo Lib)"
  "$python" -m compileall -q -j 0 --invalidation-mode unchecked-hash -s "$work/stage-$name" "$root" >/dev/null || true
done

for name in linux windows; do
  printf 'node %s\npython %s+%s\nelectron %s\n' "$NODE_VERSION" "$PYTHON_VERSION" \
    "$PYTHON_RELEASE" "$electron" > "$work/stage-$name/runtime/VERSIONS.txt"
  tar -C "$work/stage-$name" --sort=name --owner=0 --group=0 --numeric-owner -I 'gzip -6' -cf "$work/runtime-$name-x64.tar.gz" runtime
done
longest="$(cd -- "$work/stage-windows" && find runtime | awk '{ if (length > max) { max = length; path = $0 } } END { print max, path }')"
printf 'Windows 최장 경로(작업 폴더 기준): %s\n' "$longest"

# ---- assemble ----
rm -rf -- "$out"
mkdir -p -- "$out"
cp -- "$work/runtime-linux-x64.tar.gz" "$work/runtime-windows-x64.tar.gz" "$out/"

# Split large files; parts.txt: sha256 os size path parts. The joined files are ignored by Git.
printf '# sha256 os size path parts (joined by bootstrap.sh / bootstrap.ps1)\n' > "$out/parts.txt"
printf '# Joined from parts on first run (see parts.txt).\n' > "$out/.gitignore"
# Byte-exact on every OS: Git for Windows must not convert line endings in the parts.
printf '* -text -diff\n' > "$out/.gitattributes"
while IFS= read -r -d '' file; do
  relative="${file#"$out"/}"
  case "$relative" in
    *[Ll]inux*) os=linux ;;
    *[Ww]in*) os=windows ;;
    *) os=any ;;
  esac
  sum="$(sha256sum -- "$file" | cut -d' ' -f1)"
  size="$(stat -c %s -- "$file")"
  split -b "$PART_SIZE" -d -a 3 --numeric-suffixes=1 -- "$file" "$file."
  count="$(find "$(dirname -- "$file")" -maxdepth 1 -name "$(basename -- "$file").[0-9][0-9][0-9]" | wc -l)"
  rm -f -- "$file"
  printf '%s %s %s %s %s\n' "$sum" "$os" "$size" "$relative" "$count" >> "$out/parts.txt"
  printf '/%s\n' "$relative" >> "$out/.gitignore"
done < <(find "$out" -type f -size +"$PART_SIZE" -print0 | sort -z)
du -sh -- "$out"

# The search bundle (embedding model and ONNX runtime), so meaning search works offline too.
bash "$server/packaging/build-offline-search.sh"
