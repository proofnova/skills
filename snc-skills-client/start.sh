#!/usr/bin/env bash
set -euo pipefail

app_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
data_dir="${XDG_DATA_HOME:-$HOME/.local/share}/SNC-Workspace-Client"
electron="$data_dir/electron-linux/node_modules/electron/dist/electron"

if [[ ! -x "$electron" ]]; then
  printf '%s\n' '이 Ubuntu 계정에서 bash install-ubuntu.sh를 먼저 실행하세요.' >&2
  exit 1
fi
if [[ -z "${DISPLAY:-}" && -z "${WAYLAND_DISPLAY:-}" ]]; then
  printf '%s\n' 'Ubuntu 데스크톱 세션 또는 WSLg에서 실행하세요.' >&2
  exit 1
fi

exec "$electron" --class=snc-workspace-client "$app_dir" "$@"
