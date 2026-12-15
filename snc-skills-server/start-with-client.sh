#!/usr/bin/env bash
# Installs Node.js (nvm) and Python (conda) on first run, then starts the server and app.
set -euo pipefail
server_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
exec bash "$server_dir/bootstrap.sh" "$@"
