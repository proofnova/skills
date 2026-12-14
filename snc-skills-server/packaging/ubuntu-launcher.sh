#!/usr/bin/env bash
set -euo pipefail

settings="${XDG_CONFIG_HOME:-$HOME/.config}/snc-workspace-server/checkout"
server=''

find_server() {
  local dir=$1
  [[ -n "$dir" ]] || return 1
  if [[ -f "$dir/snclabs/snc-skills-server/start-local.mjs" ]]; then
    server="$(cd -- "$dir/snclabs/snc-skills-server" && pwd -P)"
  elif [[ -f "$dir/snc-skills-server/start-local.mjs" ]]; then
    server="$(cd -- "$dir/snc-skills-server" && pwd -P)"
  elif [[ -f "$dir/start-local.mjs" && -f "$dir/server.mjs" ]]; then
    server="$(cd -- "$dir" && pwd -P)"
  else
    return 1
  fi
}

remember=0
if [[ "${1-}" == --workspace ]]; then
  if [[ $# -lt 2 ]] || ! find_server "$2"; then
    printf '%s\n' '올바른 SNC 작업 공간이나 snc-skills-server 폴더를 지정하세요.' >&2
    exit 1
  fi
  remember=1
  shift 2
elif [[ -n "${SNC_WORKSPACE_ROOT:-}" ]]; then
  if ! find_server "$SNC_WORKSPACE_ROOT"; then
    printf '%s\n' 'SNC_WORKSPACE_ROOT가 가리키는 서버 파일을 찾을 수 없습니다.' >&2
    exit 1
  fi
else
  saved=''
  if [[ -r "$settings" ]]; then IFS= read -r saved < "$settings" || :; fi
  for candidate in "$PWD" "$saved" "$HOME/snc" /mnt/c/PRJ/snc; do
    if find_server "$candidate"; then break; fi
  done
fi

if [[ -z "$server" && -t 0 ]]; then
  read -r -e -p 'SNC 작업 공간 또는 snc-skills-server 폴더 경로: ' chosen
  if find_server "$chosen"; then remember=1; fi
fi
if [[ -z "$server" ]]; then
  printf '%s\n' 'SNC 작업 공간을 찾을 수 없습니다. --workspace <폴더>로 지정하세요.' >&2
  exit 1
fi
if (( remember )); then
  install -d -m 700 -- "$(dirname -- "$settings")"
  temporary="$(mktemp "$settings.XXXXXX")"
  trap 'rm -f -- "$temporary"' EXIT
  printf '%s\n' "$server" > "$temporary"
  mv -f -- "$temporary" "$settings"
  trap - EXIT
fi

# bootstrap.sh installs Node.js (nvm) and Python (conda) on first use, asks for mirrors when blocked, then starts.
cd -- "$server"
exec bash "$server/bootstrap.sh" @MODE_ARG@ "$@"
