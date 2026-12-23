#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 3 || ( "$1" != windows && "$1" != ubuntu ) ]]; then
  printf 'Usage: bash packaging/build.sh windows|ubuntu ELECTRON_DIST OUTPUT_DIR\n' >&2
  exit 2
fi
platform="$1"
electron="$(realpath -- "$2")"
mkdir -p -- "$3"
output="$(realpath -- "$3")"
packaging="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
client="$(dirname -- "$packaging")"
version="$(node -p 'require(process.argv[1]).version' "$client/package.json")"
expected="$(node -p 'require(process.argv[1]).devDependencies.electron' "$client/package.json")"
actual="$(tr -d '\r\n' < "$electron/version")"
[[ "${actual#v}" == "$expected" ]] || { printf 'Expected Electron %s.\n' "$expected" >&2; exit 1; }

stage="$(mktemp -d)"
result=''
cleanup() {
  if [[ -n "$result" ]]; then rm -f -- "$result.partial"; fi
  rm -rf -- "$stage"
}
trap cleanup EXIT
app="$stage/app"
mkdir -p -- "$app"
cp -r -- "$client/package.json" "$client/desktop.mjs" "$client/title-bar.mjs" "$client/knowledge-blog.mjs" "$client/knowledge-blog-service.mjs" "$client/task-board.mjs" "$client/blog-recipes.mjs" "$client/blog-reader.mjs" "$client/client-records.mjs" "$client/command-history.mjs" "$client/model-provider.mjs" "$client/integrations.mjs" "$client/integration-discovery.mjs" "$client/agent-browser.mjs" "$client/browser-endpoint.mjs" "$client/work-agent.mjs" "$client/e2e-modules" "$client/work-browser" "$client/agent-browser-pointer.mjs" "$client/playwright-fixture.mjs" "$client/file-changes.mjs" "$client/review-requests.mjs" "$client/pdf-report.mjs" "$client/local-search.mjs" "$client/search-index.mjs" "$client/synonyms.json" "$client/semantic.mjs" \
  "$client/project-maps.mjs" "$client/project_map_scan.py" "$client/codex-engine.mjs" "$client/claude-engine.mjs" "$client/claude-version.json" "$client/codex-install.mjs" "$client/lessons.mjs" "$client/git-program.mjs" "$client/plain-error.mjs" "$client/codex-version.json" "$client/codex-instructions.md" "$client/patch-text.mjs" "$client/background.mjs" "$client/mouse-swarm.mjs" "$client/web" "$client/knowledge" "$app/"
# The pinned Codex (codex-version.json) for the target OS only comes with the app (codex/win32-x64 in the Windows
# installer, codex/linux-x64 in the Ubuntu package): the installed app runs it without downloading anything. The
# client's own codex/<platform> is reused when it holds the pinned version.
codex_platform="$([[ "$platform" == windows ]] && echo win32-x64 || echo linux-x64)"
mkdir -p -- "$app/codex"
if [[ -f "$client/codex/$codex_platform/VERSION" ]] && node -e 'const [pin,stamp,target]=[require(process.argv[1]),require(process.argv[2]),process.argv[3]];process.exit(stamp.version===pin.version&&`${stamp.platform}-${stamp.arch}`===target?0:1)' "$client/codex-version.json" "$client/codex/$codex_platform/VERSION" "$codex_platform"; then
  cp -a -- "$client/codex/$codex_platform" "$app/codex/$codex_platform"
else
  node "$client/scripts/install-codex.mjs" --platform "$codex_platform" --app "$app"
fi
# Playwright Test comes with the app (common required tool): E2E runs in the work browser, nothing is downloaded.
for module in @playwright/test playwright playwright-core; do
  [[ -f "$client/node_modules/$module/package.json" ]] || { printf 'Missing node_modules/%s: run npm ci first.\n' "$module" >&2; exit 1; }
  mkdir -p -- "$app/node_modules/$(dirname -- "$module")"
  cp -r -- "$client/node_modules/$module" "$app/node_modules/$module"
done
# Meaning search (semantic.mjs): the model (npm run model:install) and the ONNX runtime for this platform only.
[[ -f "$client/models/multilingual-e5-small/model.onnx" ]] || { printf 'Run npm run model:install first: the search model is missing.\n' >&2; exit 1; }
mkdir -p -- "$app/models"
cp -r -- "$client/models/multilingual-e5-small" "$app/models/"
for module in onnxruntime-node onnxruntime-common @huggingface/tokenizers; do
  [[ -f "$client/node_modules/$module/package.json" ]] || { printf 'Run npm ci first: node_modules/%s is missing.\n' "$module" >&2; exit 1; }
  mkdir -p -- "$app/node_modules/$(dirname -- "$module")"
  cp -r -- "$client/node_modules/$module" "$app/node_modules/$module"
done
keep="$([[ "$platform" == windows ]] && echo win32 || echo linux)"
for folder in "$app"/node_modules/onnxruntime-node/bin/napi-v*/*; do
  [[ "$(basename -- "$folder")" == "$keep" ]] || rm -rf -- "$folder"
done
rm -rf -- "$app"/node_modules/onnxruntime-node/bin/napi-v*/"$keep"/arm64

if [[ "$platform" == windows ]]; then
  [[ -f "$electron/electron.exe" ]]
  result="$output/snc-workspace-client-${version}-windows-x64.exe"
  makensis -V2 "-DVERSION=$version" "-DELECTRON=$electron" "-DAPP=$app" \
    "-DPACKAGING=$packaging" "-DOUTPUT=$result.partial" "$packaging/windows.nsi"
else
  [[ -x "$electron/electron" && -f "$electron/chrome-sandbox" ]]
  result="$output/snc-workspace-client_${version}_amd64.deb"
  root="$stage/deb"
  runtime="$root/opt/snc-workspace-client"
  mkdir -p -- "$runtime" "$root/DEBIAN" "$root/usr/bin" "$root/usr/share/applications"
  # The staging directory and local Linux Electron installation usually share a filesystem.
  cp -al -- "$electron/." "$runtime/"
  install -m 4755 -- "$electron/chrome-sandbox" "$stage/chrome-sandbox"
  mv -f -- "$stage/chrome-sandbox" "$runtime/chrome-sandbox"
  mkdir -p -- "$runtime/resources"
  mv -- "$app" "$runtime/resources/app"
  install -m 0755 -- "$packaging/snc-workspace-client" "$root/usr/bin/snc-workspace-client"
  install -m 0644 -- "$packaging/snc-workspace-client.desktop" "$root/usr/share/applications/"
  sed -e "s/@VERSION@/$version/g" -e "s/@INSTALLED_SIZE@/$(du -sk "$root" | cut -f1)/g" \
    "$packaging/control.in" > "$root/DEBIAN/control"
  dpkg-deb --root-owner-group -Zzstd -z12 --build "$root" "$result.partial"
fi
mv -f -- "$result.partial" "$result"
printf '%s\n' "$result"
