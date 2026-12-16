#!/usr/bin/env bash
# Runs the app's own Codex for this PC from its place in the app folder (codex/linux-x64/bin/codex), e.g.
#   bash codex.sh login        sign in (the app then runs Codex with that account and its settings)
#   bash codex.sh --version
# Installs it there first when it is missing or another version (from the offline bundle, else npm).
set -euo pipefail
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
case "$(uname -m)" in
  x86_64|amd64) key=linux-x64 ;;
  aarch64|arm64) key=linux-arm64 ;;
  *) printf '이 CPU(%s)용 Codex는 없습니다.\n' "$(uname -m)" >&2; exit 1 ;;
esac
node="$here/../.snc-tools/runtime/node/bin/node"
[[ -x "$node" ]] || node="$(command -v node || true)"
[[ -n "$node" ]] || { printf 'Node.js가 없습니다. snc-skills-server/bootstrap.sh를 먼저 실행하세요.\n' >&2; exit 1; }
"$node" "$here/scripts/install-codex.mjs" --platform "$key" --quiet
exec "$here/codex/$key/bin/codex" "$@"
