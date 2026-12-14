#!/usr/bin/env bash
# Uses the ready-made runtime a clone carries in offline/, or else installs Node.js with nvm and
# Python with conda (Miniforge) inside <workspace>/.snc-tools; then hands over to setup-local.mjs.
# Nothing is installed system-wide and no root is needed.
# A blocked download source can be replaced by an internal mirror URL or a local file/folder:
# the value is asked once on a terminal (or read from SNC_MIRROR_* variables) and saved in
# <workspace>/.snc-tools/mirrors.env.
set -euo pipefail

if [[ "$(uname -s)" != Linux || "$EUID" == 0 ]]; then
  printf '%s\n' 'Linux의 일반 사용자 계정에서 실행하세요.' >&2
  exit 1
fi

server="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
workspace="$(dirname -- "$server")"
tools="$workspace/.snc-tools"
mirrors="$tools/mirrors.env"
node_major=22
node_minimum=22.13
nvm_version=v0.40.3
mkdir -p -- "$tools"

# A clone carries ready-made runtimes in snc-skills-server/offline (see packaging/build-offline.sh):
# Node.js, Python (standard library only) and Electron. The one for this computer is
# unpacked once into <workspace>/.snc-tools/runtime and used as it is, so nothing is installed or
# downloaded. SNC_OFFLINE=0 skips it and installs with nvm and conda instead.
offline="$server/offline"
runtime="$tools/runtime"
runtime_sum=
if [[ "${SNC_OFFLINE:-1}" != 0 && -f "$offline/parts.txt" ]]; then
  while read -r sum os size file count; do
    if [[ -z "$sum" || "$sum" == \#* || ( "$os" != linux && "$os" != any ) ]]; then continue; fi
    target="$offline/$file"
    parts=()
    for ((index = 1; index <= count; index++)); do parts+=("$(printf '%s.%03d' "$target" "$index")"); done
    if [[ "$file" == runtime-linux-x64.* ]]; then
      if [[ "$(uname -m)" != x86_64 ]]; then continue; fi
      runtime_sum="$sum"
      if [[ "$(cat -- "$runtime/.archive" 2>/dev/null)" == "$sum" ]]; then continue; fi
      printf '[SNC] 클론에 들어 있는 실행 환경을 풉니다(처음 한 번, 1분 이내).\n'
      if [[ "$(cat -- "${parts[@]}" | sha256sum | cut -d' ' -f1)" != "$sum" ]]; then
        printf '실행 환경 파일이 손상되었습니다: %s (git pull 또는 다시 클론하세요)\n' "$file" >&2
        exit 1
      fi
      rm -rf -- "$runtime.new"
      mkdir -p -- "$runtime.new"
      cat -- "${parts[@]}" | tar -xzf - -C "$runtime.new" --strip-components=1
      printf '%s\n' "$sum" > "$runtime.new/.archive"
      rm -rf -- "$runtime"
      mv -- "$runtime.new" "$runtime"
      continue
    fi
    # The search bundle (embedding model, ONNX runtime): unpacked into .snc-tools/search, where the app and the
    # server load it when they have no node_modules or model of their own (snc-skills-client/semantic.mjs).
    if [[ "$file" == search-* ]]; then
      if [[ "$file" == *-x64.* && "$(uname -m)" != x86_64 ]]; then continue; fi
      search="$tools/search"
      mark="$search/.archives/${file%.tar.gz}"
      if [[ "$(cat -- "$mark" 2>/dev/null)" == "$sum" ]]; then continue; fi
      printf '[SNC] 검색 모델·런타임을 풉니다: %s\n' "$file"
      if [[ "$(cat -- "${parts[@]}" | sha256sum | cut -d' ' -f1)" != "$sum" ]]; then
        printf '검색 묶음 파일이 손상되었습니다: %s (git pull 또는 다시 클론하세요)\n' "$file" >&2
        exit 1
      fi
      mkdir -p -- "$search/.archives"
      if [[ "$file" == search-model* ]]; then rm -rf -- "$search/models"; else rm -rf -- "$search/node_modules"; fi
      cat -- "${parts[@]}" | tar -xzf - -C "$search"
      printf '%s\n' "$sum" > "$mark"
      continue
    fi
    if [[ -f "$target" && "$(stat -c %s -- "$target")" == "$size" ]]; then continue; fi
    printf '[SNC] 오프라인 파일을 합칩니다: %s\n' "$file"
    cat -- "${parts[@]}" > "$target.joining"
    if ! printf '%s  %s\n' "$sum" "$target.joining" | sha256sum -c --quiet - >/dev/null 2>&1; then
      rm -f -- "$target.joining"
      printf '오프라인 파일이 손상되었습니다: %s (git pull 또는 다시 클론하세요)\n' "$file" >&2
      exit 1
    fi
    mv -f -- "$target.joining" "$target"
  done < "$offline/parts.txt"
fi
# Both start paths: Node's fetch uses HTTP(S)_PROXY only when asked to; curl, git, npm and pip read them already.
if [[ -n "${HTTPS_PROXY:-${https_proxy:-${HTTP_PROXY:-${http_proxy:-}}}}" ]]; then
  export NODE_USE_ENV_PROXY=1
  # This computer's own addresses (server, app, work browser) never go through the proxy.
  NO_PROXY="${no_proxy:-${NO_PROXY:-}}"; NO_PROXY="${NO_PROXY:+$NO_PROXY,}127.0.0.1,localhost,::1"; export NO_PROXY no_proxy="$NO_PROXY"
fi
if [[ -n "$runtime_sum" ]]; then
  export PATH="$runtime/node/bin:$PATH" SNC_PYTHON="$runtime/python/bin/python3" SNC_ELECTRON="$runtime/electron/electron"
  exec node "$server/setup-local.mjs" "$@"
fi

for command in git curl tar; do
  command -v "$command" >/dev/null || { printf '필수 명령을 설치하세요: %s\n' "$command" >&2; exit 1; }
done

# Saved answers fill only variables the caller did not set.
if [[ -f "$mirrors" ]]; then
  while IFS='=' read -r key value; do
    if [[ "$key" =~ ^SNC_MIRROR_[A-Z_]+$ && -n "$value" && -z "${!key:-}" ]]; then export "$key=$value"; fi
  done < "$mirrors"
fi

masked() { sed -E 's#//[^/@[:space:]]+@#//***@#' <<< "$1"; }

save_mirror() {
  local temporary
  temporary="$(mktemp "$tools/.mirrors.XXXXXX")"
  { [[ -f "$mirrors" ]] && grep -v "^$1=" "$mirrors" || true; printf '%s=%s\n' "$1" "$2"; } > "$temporary"
  chmod 600 -- "$temporary"
  mv -f -- "$temporary" "$mirrors"
}

is_url() { [[ "$1" =~ ^[A-Za-z][A-Za-z0-9+.-]*:// || "$1" =~ ^[A-Za-z0-9_.-]+@[A-Za-z0-9_.-]+: ]]; }

url_ok() {
  curl --fail --silent --location --output /dev/null --range 0-0 --connect-timeout 10 --max-time 30 -- "$1"
}

# resolve KEY DEFAULT LABEL PROBE — exports KEY with the first source PROBE accepts.
resolve() {
  local key="$1" fallback="$2" label="$3" probe="$4" value answer
  value="${!key:-$fallback}"
  while ! "$probe" "$value"; do
    printf '%s에 연결할 수 없습니다: %s\n' "$label" "$(masked "$value")" >&2
    if [[ ! -t 0 ]]; then
      printf '사내 미러 URL 또는 로컬 경로를 환경 변수 %s 또는 %s에 %s=<주소> 형식으로 지정하세요.\n' "$key" "$mirrors" "$key" >&2
      exit 1
    fi
    read -r -p '사내 미러 URL 또는 로컬 경로를 입력하세요 (Enter=다시 시도, q=중단): ' answer
    if [[ "$answer" == q ]]; then printf '%s 준비를 중단했습니다.\n' "$label" >&2; exit 1; fi
    if [[ -n "$answer" ]]; then value="$answer"; fi
  done
  if [[ "$value" != "$fallback" && "${!key:-}" != "$value" ]]; then save_mirror "$key" "$value"; fi
  export "$key=$value"
}

# ---- Node.js through nvm ----
probe_nvm() {
  if is_url "$1"; then GIT_TERMINAL_PROMPT=0 timeout 30 git ls-remote --tags "$1" "$nvm_version" 2>/dev/null | grep -q .; else [[ -f "$1/nvm.sh" || -d "$1/.git" ]]; fi
}
probe_node() { if is_url "$1"; then url_ok "${1%/}/index.tab"; else [[ -f "$1/index.tab" ]]; fi; }

export NVM_DIR="$tools/nvm"
if [[ ! -s "$NVM_DIR/nvm.sh" ]]; then
  resolve SNC_MIRROR_NVM https://github.com/nvm-sh/nvm.git 'nvm 저장소' probe_nvm
  rm -rf -- "$NVM_DIR"
  if is_url "$SNC_MIRROR_NVM" || [[ -d "$SNC_MIRROR_NVM/.git" ]]; then
    git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$nvm_version" -- "$SNC_MIRROR_NVM" "$NVM_DIR"
  else
    cp -R -- "$SNC_MIRROR_NVM" "$NVM_DIR"
  fi
fi
set +u
# shellcheck source=/dev/null
. "$NVM_DIR/nvm.sh" --no-use
installed="$(nvm version "$node_major" 2>/dev/null || true)"
set -u
if [[ ! "$installed" =~ ^v ]] || ! printf '%s\n%s\n' "$node_minimum" "${installed#v}" | sort -V -C; then
  resolve SNC_MIRROR_NODE https://nodejs.org/dist 'Node.js 배포 서버' probe_node
  if is_url "$SNC_MIRROR_NODE"; then export NVM_NODEJS_ORG_MIRROR="${SNC_MIRROR_NODE%/}"; else export NVM_NODEJS_ORG_MIRROR="file://$(cd -- "$SNC_MIRROR_NODE" && pwd -P)"; fi
  set +u
  nvm install --no-progress -b "$node_major"
  set -u
fi
set +u
nvm use --silent "$node_major" >/dev/null
set -u
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" || {
  printf 'Node.js %s 이상을 준비하지 못했습니다: %s\n' "$node_minimum" "$(node -v)" >&2; exit 1; }

# ---- Python through conda (Miniforge) ----
probe_conda() {
  if is_url "$1"; then url_ok "${1%/}/$conda_file"; else [[ -f "$1" || -f "$1/$conda_file" ]]; fi
}
case "$(uname -m)" in
  x86_64) conda_file=Miniforge3-Linux-x86_64.sh ;;
  aarch64) conda_file=Miniforge3-Linux-aarch64.sh ;;
  *) printf '이 CPU용 conda 설치 파일이 없습니다: %s\n' "$(uname -m)" >&2; exit 1 ;;
esac
conda_home="$tools/conda"
# conda cannot install into a path with spaces or non-ASCII characters.
if [[ "$conda_home" =~ [^A-Za-z0-9_./-] ]]; then conda_home="${XDG_DATA_HOME:-$HOME/.local/share}/SNC-Tools/conda"; fi
python="$conda_home/bin/python"
if [[ ! -x "$python" ]]; then
  resolve SNC_MIRROR_CONDA https://github.com/conda-forge/miniforge/releases/download/26.9.4-2 'conda(Miniforge) 설치 파일' probe_conda
  installer="$tools/$conda_file"
  if [[ -f "$SNC_MIRROR_CONDA" ]]; then cp -- "$SNC_MIRROR_CONDA" "$installer.part"
  elif [[ -f "$SNC_MIRROR_CONDA/$conda_file" ]]; then cp -- "$SNC_MIRROR_CONDA/$conda_file" "$installer.part"
  else curl --fail --location --show-error --connect-timeout 20 -o "$installer.part" -- "${SNC_MIRROR_CONDA%/}/$conda_file"; fi
  mv -f -- "$installer.part" "$installer"
  mkdir -p -- "$(dirname -- "$conda_home")"
  bash "$installer" -b -p "$conda_home"
  rm -f -- "$installer"
fi
"$python" -c 'import sys, venv, ensurepip; sys.exit(sys.version_info < (3, 10))' || {
  printf 'conda Python 3.10 이상을 확인하지 못했습니다: %s\n' "$python" >&2; exit 1; }

export SNC_PYTHON="$python"
exec node "$server/setup-local.mjs" "$@"
