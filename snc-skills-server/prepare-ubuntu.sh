#!/usr/bin/env bash
# Prepares a new Ubuntu account without starting anything: Node.js through nvm, Python through
# conda, sibling repositories and the client app. An optional data backup ZIP is restored first.
# Blocked download sources are asked once.
set -euo pipefail

if [[ "$#" -gt 1 ]]; then
  printf '%s\n' '사용법: bash prepare-ubuntu.sh [데이터 백업 ZIP]' >&2
  exit 2
fi
server="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
if [[ "$#" == 1 ]]; then
  exec bash "$server/bootstrap.sh" --prepare-only --restore "$1"
fi
exec bash "$server/bootstrap.sh" --prepare-only
