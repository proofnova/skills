#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname -s)" != Linux || "$EUID" == 0 ]]; then
  printf '%s\n' 'Ubuntu의 일반 사용자 계정에서 설치하세요.' >&2
  exit 1
fi
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  printf '%s\n' 'Linux용 Node.js 22.13 이상과 npm을 설치하세요.' >&2
  exit 1
fi

app_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
data_dir="${XDG_DATA_HOME:-$HOME/.local/share}"
runtime="$data_dir/SNC-Workspace-Client/electron-linux"
applications="$data_dir/applications"
entry="$applications/snc-workspace-client.desktop"
mkdir -p -- "$runtime" "$applications"

if [[ ! -x "$runtime/node_modules/electron/dist/electron" ]] ||
  ! cmp -s -- "$app_dir/package-lock.json" "$runtime/package-lock.json"; then
  cp -- "$app_dir/package.json" "$app_dir/package-lock.json" "$runtime/"
  (
    cd -- "$runtime"
    npm ci --include=dev --no-audit --no-fund
    if [[ ! -x node_modules/electron/dist/electron ]]; then
      node node_modules/electron/install.js
    fi
  )
fi

# Exec is parsed as a desktop entry string first, then as a quoted argument.
launcher="$app_dir/start.sh"
launcher="${launcher//\\/\\\\}"
launcher="${launcher//\"/\\\"}"
launcher="${launcher//\`/\\\`}"
launcher="${launcher//\$/\\\$}"
launcher="${launcher//%/%%}"
launcher="${launcher//\\/\\\\}"

temporary="$(mktemp "$applications/.snc-workspace-client.XXXXXX.desktop")"
trap 'rm -f -- "$temporary"' EXIT
cat > "$temporary" <<EOF
[Desktop Entry]
Type=Application
Name=SNC Workspace Client
Comment=SNC 업무 대시보드
Exec=/bin/bash "$launcher"
Icon=applications-development
Terminal=false
Categories=Office;
StartupNotify=true
StartupWMClass=snc-workspace-client
EOF
if command -v desktop-file-validate >/dev/null; then
  desktop-file-validate "$temporary"
fi
chmod 644 -- "$temporary"
mv -f -- "$temporary" "$entry"
printf '%s\n' "앱 메뉴의 SNC Workspace Client에서 실행하세요." "$entry"
