# SNC Workspace API 서버

서버는 업무 검증과 처리, 파이프라인 해석, 모델 요청에 필요한 문맥을 담당한다. **설정 → AI API 연동**에서 사용자 모델을 지정하면 Client PC가 모델을 호출한다. 개인 설정이 없으면 운영자가 구성한 서버 모델을 사용할 수 있다. 사용자의 업무·조직·대화 원본과 검색 색인은 Client PC에서 관리한다. 서버와 관리자 도구를 운영자만 접근 가능한 호스트에 두고 사용자 PC에는 `snc-skills-client`만 전달한다. 관리자는 서버에서 기존 `snc-skills` 앱과 관리자 라이선스로 라이선스 발급·원본 관리·Graft·Graphify를 사용한다.

| 폴더 | 역할 |
| --- | --- |
| `snc-skills-server` | 인증된 사용자 앱 API, 일반 라이선스 등록, 업무·파이프라인·모델 처리 코드(`scripts/`), 대시보드 화면(`web/`, `src/`), 설정(`config/`) |
| `snc-skills` | 선택 사항. 관리자 도구(운영자 데스크톱, 라이선스 발급, 스킬 검사·색인, 감사, 품질 평가)만 담으며 서버·클라이언트는 이 저장소 없이 동작한다 |
| `ai-data-bank` | 서버의 지식과 등록·업무·이력 원본 |
| `snc-skills-client` | 사용자 설치용 앱, 조각 스킬 관리 원본과 공개 Wiki, 사용자별 로컬 검색 색인(SQLite) |

## 한 번에 실행하면 열리는 대시보드

필요한 저장소는 `snc-skills-server`, `snc-skills-client`, `ai-data-bank` 세 개뿐이다. 세 저장소를 클론한 뒤 Windows는 `snc-skills-server\start-with-client.cmd`를 더블클릭하고, Ubuntu는 `bash snc-skills-server/start-with-client.sh`를 실행한다. 설치 과정 없이 아래 순서로 대시보드가 열린다.

1. **실행 환경 풀기**: 클론에 들어 있는 [미리 설치된 실행 환경](#클론에-들어-있는-실행-환경설치-없이-바로-실행)(Node.js, Python, Electron)을 처음 한 번 `.snc-tools/runtime`에 푼다. 인터넷도 관리자 권한도 필요 없다.
2. **서버 시작**: `http://127.0.0.1:8897`에서 SNC API 서버가 뜨고, 백그라운드에서 ai-data-bank 전체를 [검색 색인](#서버-검색-색인)에 넣는다. 별도 검색 엔진 프로세스는 없다.
3. **대시보드 열기**: 클라이언트 앱이 열린다. 라이선스가 등록돼 있으면 바로 아래 Workspace 화면, 없으면 라이선스 입력 화면을 거쳐 같은 화면으로 간다.

두 번째 실행부터는 1을 건너뛴다. 통합 EXE([dist](dist/snc-workspace-server-client-1.1.0-windows.exe))는 클론 없이 EXE만 받은 PC용이며, 이때는 인터넷이나 사내 미러에서 설치한다. 아래 화면은 GitHub에서 세 저장소만 새로 받은 Ubuntu 작업 공간에서 이 과정을 거쳐 연 기본 데이터 화면이다.

![Workspace 대시보드](docs/images/dashboard.png)

**Workspace**: 업무·스킬·지식 문서·열린 업무 수와 프로젝트·직원 현황을 한 화면에서 보고, 명령 프롬프트나 업무 목록으로 바로 이동한다.

| 프로젝트 | 직원 |
| --- | --- |
| ![프로젝트](docs/images/projects.png) | ![직원](docs/images/employees.png) |
| 프로젝트별 담당 직원과 단계별 인계 기준, 프로젝트별 직원 지도 | 가상 직원의 역할과 전문 업무 배정, 직원별 업무 지도 |

| 업무 | 명령 프롬프트 |
| --- | --- |
| ![업무](docs/images/workflows.png) | ![명령 프롬프트](docs/images/console.png) |
| 전체 업무 지도. 업무를 고르면 경로를 강조하고 스킬에 마우스를 올리면 설명을 보여 준다 | 파일·이미지·스킬을 첨부해 모델에 지시하고, 브라우저 작업 화면과 Git 변경점을 함께 확인한다 |

## 새 Ubuntu 24.04 PC에서 이전

`snclabs` 저장소에 접근할 수 있는 GitHub 계정에 SSH 키를 먼저 등록한다. 네 저장소는 한 상위 폴더 아래에 둔다. 서버의 스킬 원본은 `snc-skills-client/knowledge/skills`에 있다. 별도 경로에 설치하는 경우 서버·Data Bank를 기동하기 전에 `SNC_SKILLS_SOURCE`에 해당 폴더의 절대 경로를 지정한다. 아래 예제는 Ubuntu 데스크톱 세션의 일반 사용자 계정에서 실행한다.

```bash
sudo apt update
sudo apt install git curl ca-certificates libgtk-3-0t64 libnss3 libnspr4 \
  libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libgbm1 libasound2t64 libxss1 libx11-xcb1
mkdir -p ~/snc
cd ~/snc
git clone git@github.com:snclabs/snc-skills-server.git
bash snc-skills-server/prepare-ubuntu.sh
```

준비 스크립트는 작업 공간의 `.snc-tools`에 nvm으로 Node.js 22를, conda(Miniforge)로 Python을 설치하고, 인접한 `ai-data-bank`, `snc-skills-client`를 받아 클라이언트 앱 메뉴를 준비한다. 관리자 저장소 `snc-skills`가 함께 있으면 그 의존성도 설치하고 작업 공간의 `.agents/skills`에 SNC 스킬을 연결하므로 Codex에서 이 상위 폴더를 열어 작업할 수 있다. 이미 있는 저장소는 그대로 사용하므로 필요하면 먼저 `git pull --ff-only`로 갱신한다. 다운로드가 막힌 곳은 아래 [차단된 네트워크](#차단된-네트워크사내-미러)를 참고한다.

운영 기록을 이어갈 때는 첫 준비 명령을 `bash snc-skills-server/prepare-ubuntu.sh "/안전한/경로/snc-runtime.zip"`로 실행한다. 프로그램을 시작하기 전에 복원한다. 백업은 이전 PC의 데이터 뱅크에서 `python scripts/runtime_transfer.py export "C:/백업/snc-runtime.zip"`로 만든다. 업무·조직·대화·사용자별 기록과 등록 지문이 든 ZIP은 운영자 전용 경로로 옮긴다. 기존 라이선스 파일은 별도로 이동하고 모델 키는 Ubuntu에서 다시 등록한다.

복원 완료 후 설치가 중단됐으면 ZIP 인수 없이 `bash snc-skills-server/prepare-ubuntu.sh`를 다시 실행한다. Node.js, 체크아웃 및 복원한 기록을 재사용하고 부족한 실행 환경을 준비한다.

```bash
# 서버와 클라이언트를 한 번에 실행
bash snc-skills-server/start-with-client.sh --license "/안전한/경로/standard.snc-license"
# 서버만 실행
bash snc-skills-server/start-with-client.sh --server-only
# 관리자 Workspace
bash snc-skills/start.sh
```

별도 Ubuntu 앱에서는 `http://127.0.0.1:8897`과 서버에 등록한 일반 라이선스를 입력한다. 운영자 도구에서 기존 키를 다룰 때는 Ubuntu 계정의 `${XDG_DATA_HOME:-~/.local/share}/SNC-License-Keys`를 사용한다. Ubuntu가 Electron 사용자 네임스페이스를 제한하면 [클라이언트의 앱 설치 안내](../snc-skills-client/README.md#ubuntu-앱-메뉴에-설치)를 확인한다.

## 운영자용 실행 패키지

이 패키지는 기존 SNC 작업 공간을 선택해 실행한다. 서버 파일만 있으면 되고, Node.js(nvm)·Python(conda)은 첫 실행에서 자동으로 준비한다.

| 실행 방식 | Windows | Ubuntu |
| --- | --- | --- |
| 서버만 실행 | `snc-workspace-server-1.1.0-windows.exe` | `snc-workspace-server_1.1.0_all.deb` 설치 후 **SNC Workspace Server** |
| 서버와 클라이언트 함께 실행 | [snc-workspace-server-client-1.1.0-windows.exe](dist/snc-workspace-server-client-1.1.0-windows.exe) | `snc-workspace-server-client_1.1.0_all.deb` 설치 후 **SNC Workspace Server + Client** |

**Windows는 EXE 하나로 설치부터 실행까지 한다.** EXE 안에 `snc-skills-server`, `snc-skills-client`, `ai-data-bank`가 들어 있어 Git이나 미리 받은 저장소가 필요 없다. 관리자 권한도 필요 없다.

1. EXE를 더블클릭하면 설치 폴더를 묻는다. 기본은 `C:\SNC`이고, 다른 폴더를 고르면 그 안의 `SNC` 폴더에 설치한다. 공백·한글이 없는 경로를 권장한다.
2. 세 저장소를 풀고 EXE 사본을 설치 폴더에 두며, 시작 메뉴와 바탕 화면에 바로 가기를 만든다.
3. 서버+클라이언트 EXE는 일반 `.snc-license` 파일을 고르게 한다(이미 등록돼 있으면 묻지 않는다). 파일을 고르면 앱이 바로 대시보드로 열린다. 취소하면 앱이 서버 주소가 채워진 라이선스 입력 화면으로 열리고, 키를 넣으면 대시보드로 넘어간다.
4. 콘솔 창에서 Node.js(nvm)·Python(conda)·Electron을 설치한다. 다운로드가 막히면 이 창에서 사내 미러 주소를 묻는다([차단된 네트워크](#차단된-네트워크사내-미러)). 끝나면 서버와 앱이 열린다.
5. 앱이 열리면 콘솔 창은 닫힌다. 서버와 앱은 창 없이 계속 돌고, SNC Workspace 창을 닫으면 서버도 함께 꺼진다. 실행 기록은 `%APPDATA%\SNC Workspace Client Local\logs\start-local.log`(Ubuntu `~/.config/SNC Workspace Client Local/logs/start-local.log`)에 남는다. 이미 실행 중일 때 다시 실행하면 열린 창을 앞으로 가져온다. 콘솔 창에 출력을 계속 보려면 `SNC_FOREGROUND=1`로 실행한다. `--server-only`는 지금처럼 콘솔 창에서 돈다.

이후에는 바로 가기(또는 같은 EXE)로 실행하며 설치된 것은 건너뛰고 바로 시작한다. 새 버전 EXE를 실행하면 Git 저장소가 아닌 `snc-skills-server`·`snc-skills-client` 코드만 새로 풀고, 사용자 업무·기록이 있는 `ai-data-bank`는 덮어쓰지 않는다. 설치 폴더가 Git 체크아웃이면 코드는 `git pull`로 갱신한다. 이미 `C:\SNC`나 EXE가 있는 폴더에 작업 공간이 있으면 그것을 사용한다. Ubuntu DEB는 준비된 작업 공간을 사용하며 실행 시 같은 자동 설치를 거친다.

Ubuntu에서는 `sudo apt install ./<파일명>.deb`로 설치한다. 다른 경로에 작업 공간이 있으면 `snc-workspace-server --workspace "/경로/snc"` 또는 `snc-workspace-server-client --workspace "/경로/snc"`로 위치를 지정한다.

NSIS가 설치된 환경에서 `python packaging/build.py dist --makensis "<makensis 실행 파일 경로>"`를 실행하면 Windows EXE가 `dist`에 생성된다.

## 클론에 들어 있는 실행 환경(설치 없이 바로 실행)

세 저장소를 클론하면 바로 실행된다. `snc-skills-server/offline`에 각 OS용으로 이미 설치를 마친 실행 환경이 들어 있어서, 첫 실행에 아무것도 설치하거나 내려받지 않는다. 첫 실행은 이 PC용 실행 환경을 `<작업 공간>/.snc-tools/runtime`에 한 번 풀기만 한다. 인터넷을 끊은 Ubuntu에서 새로 받은 세 저장소로 실행하자 13초 만에 앱 창이 열리고 20초 만에 대시보드에 데이터가 표시됐다(풀기 포함). 다운로드를 막은 GitHub Actions Windows(windows-latest)에서는 클론 직후 `start-with-client.cmd`로 64초 만에 창이 열리고 70초 안에 대시보드에 데이터가 표시됐고(풀기 포함), 두 번째 실행은 18초 만에 창이 열렸다.

```bash
git clone git@github.com:snclabs/snc-skills-server.git
git clone git@github.com:snclabs/snc-skills-client.git
git clone git@github.com:snclabs/ai-data-bank.git
bash snc-skills-server/start-with-client.sh      # Windows: snc-skills-server\start-with-client.cmd
```

| 파일 | 내용 | 대상 |
| --- | --- | --- |
| `runtime-linux-x64.tar.gz` | Node.js 22.23.5, Python 3.14.10(python-build-standalone), Electron 45.5.0 | Linux x64(glibc 2.35 이상, Ubuntu 22.04+) |
| `runtime-windows-x64.tar.gz` | 위와 같은 구성의 Windows판 | Windows 10 1803 이상 x64 |

검색은 이제 OpenViking 없이 Node.js에 들어 있는 SQLite로 처리하므로 실행 환경에 OpenViking·llama-cpp-python·임베딩 모델이 필요 없다. 다만 지금 클론에 들어 있는 tarball과 `model/bge-small-zh-v1.5-f16.gguf`는 아직 다시 만들지 않아 이전 구성(OpenViking 0.5.5·llama-cpp-python 0.3.36 설치 완료)을 그대로 담고 있다. 다시 만들 때까지 이 부분은 쓰이지 않는다.

- GitHub는 100MB가 넘는 파일을 받지 않으므로 45MB보다 큰 파일은 `.001`, `.002`… 조각으로 나눠 저장했다. `bootstrap.sh`·`bootstrap.ps1`이 이 PC용 조각만 이어서 `parts.txt`의 SHA-256으로 확인한 뒤 푼다. 푼 결과와 합친 파일은 Git에 올라가지 않으므로 클론의 `git status`는 깨끗하게 유지된다.
- `git pull`로 실행 환경이 바뀌면 다음 실행에서 새 것으로 다시 푼다(`runtime/.archive`의 SHA-256 비교).
- 풀린 실행 환경은 약 2GB다. Windows는 `<작업 공간>\.snc-tools\runtime` 아래 가장 긴 경로가 180자이므로 작업 공간 경로가 75자를 넘지 않게 둔다(Windows 기본 경로 길이 제한 260자).
- `SNC_OFFLINE=0`으로 실행하거나 다른 CPU(예: ARM)에서는 실행 환경을 쓰지 않고 nvm·conda·pip·npm으로 설치한다(아래 [사내 미러](#차단된-네트워크사내-미러) 참고).
- 통합 EXE에는 `offline/`이 들어가지 않는다(약 1GB).
- Node.js, Python, Electron 버전을 바꾸면 인터넷이 되는 Linux PC에서 `UV=<uv> bash packaging/build-offline.sh`로 다시 만든다.

## 로컬에서 서버와 클라이언트 함께 실행

Windows에서는 `start-with-client.cmd`를 열고, Ubuntu에서는 데스크톱 세션의 터미널에서 `bash start-with-client.sh`를 실행한다. Node.js와 Python을 미리 설치할 필요가 없다. 클론에서는 [미리 설치된 실행 환경](#클론에-들어-있는-실행-환경설치-없이-바로-실행)을 쓴다. `snc-skills`는 필요 없다.

실행 환경이 없을 때(EXE만 받은 PC, ARM PC, `SNC_OFFLINE=0`)는 처음 실행에서 아래를 설치한 뒤 서버와 앱을 연다.

1. Node.js 22: Windows는 nvm-windows, Linux는 nvm으로 `<작업 공간>/.snc-tools/nvm`에 설치한다. 관리자 권한이 필요 없고 PC 전체 설정을 바꾸지 않는다.
2. Python: conda(Miniforge)를 `<작업 공간>/.snc-tools/conda`에 설치해 사용한다. 경로에 공백이나 한글이 있으면 사용자 데이터 폴더의 `SNC-Tools/conda`에 설치한다.
3. 없는 `ai-data-bank`, `snc-skills-client` 저장소를 Git으로 받는다.
4. 클라이언트 Electron을 설치한다. 검색 색인은 Node.js에 들어 있는 SQLite를 쓰므로 OpenViking·임베딩 모델은 설치하지 않는다.

실행하지 않고 준비만 하려면 `--prepare-only`를 붙인다(Windows: `start-with-client.cmd --prepare-only`). 준비가 끝난 뒤에는 `npm run start:local`도 사용할 수 있다.

## 차단된 네트워크(사내 미러)

클론의 실행 환경을 쓰지 않는 설치(EXE만 받은 PC, ARM PC, `SNC_OFFLINE=0`)에 적용된다. 기본 다운로드 주소에 연결할 수 없으면 실행 중에 사내 미러 URL이나 로컬 경로를 물어본다. 입력한 값은 실제로 연결되는지 확인한 뒤 `<작업 공간>/.snc-tools/mirrors.env`에 저장하므로 다음 실행부터는 묻지 않는다. 터미널 입력이 없는 실행(예약 작업 등)에서는 묻지 않고, 지정할 변수 이름을 알려 주며 멈춘다. 같은 이름의 환경 변수가 저장값보다 우선한다. 미러 주소의 계정 정보는 화면에 `***`로 가린다. 프록시는 `HTTPS_PROXY`·`HTTP_PROXY` 환경 변수를 그대로 사용한다.

| 변수 | 대상 | 기본 주소 | 로컬 경로 |
| --- | --- | --- | --- |
| `SNC_MIRROR_GIT` | SNC 저장소 Git 주소 앞부분(`<주소>/<저장소>.git`) | `git@github.com:snclabs` | 저장소들이 있는 폴더 |
| `SNC_MIRROR_NVM` | Linux nvm Git 저장소 | `https://github.com/nvm-sh/nvm.git` | nvm 체크아웃 폴더 |
| `SNC_MIRROR_NVM_WINDOWS` | nvm-windows `nvm-noinstall.zip` | GitHub 릴리스 1.1.12 | zip 파일 또는 폴더 |
| `SNC_MIRROR_NODE` | Node.js 배포 서버(`index.json`·`index.tab` 포함) | `https://nodejs.org/dist` | 같은 구조의 폴더 |
| `SNC_MIRROR_CONDA` | Miniforge 설치 파일 폴더 | GitHub 릴리스 26.9.4-2 | 설치 파일 또는 폴더 |
| `SNC_MIRROR_NPM` | npm 레지스트리 | `https://registry.npmjs.org/` | npm 캐시 폴더(`_cacache` 포함) |
| `SNC_MIRROR_ELECTRON` | Electron 실행 파일(버전 앞 `v` 유무 자동 판별) | GitHub 릴리스 | `v<버전>/electron-v<버전>-<OS>-x64.zip`이 있는 폴더 |

OpenViking을 더 설치하지 않으므로 이전의 pip·llama-cpp-python·임베딩 모델 미러(`SNC_MIRROR_PIP`, `SNC_MIRROR_LLAMA`, `SNC_MIRROR_MODEL`)는 설치에 쓰지 않는다.

인터넷이 전혀 없는 PC는 다른 PC에서 받은 파일을 로컬 경로로 지정한다. Windows의 Node.js 로컬 폴더는 `index.json`과 `v22.x.y/node-v22.x.y-win-x64.zip` 구조여야 한다. nvm-windows가 미러를 쓰지 못하면 같은 미러의 Node.js zip을 nvm 폴더 형식으로 직접 설치한다. 미리 정해 두려면 `.snc-tools/mirrors.env`에 한 줄에 하나씩 적는다.

```text
SNC_MIRROR_NPM=https://nexus.example.local/repository/npm/
```

준비가 끝나면 루프백 주소 `http://127.0.0.1:8897`에서 시작하고 앱을 연다. 필요한 Electron 파일이 없으면 운영체제에 맞춰 준비한다. 앱을 닫으면 함께 시작한 SNC API 서버를 종료한다.

새 로컬 저장소에 유효한 기본 일반 라이선스가 있으면 최초 실행에 등록한다. 발급받은 라이선스를 직접 등록하려면 `npm run start:local -- --license "<일반 라이선스.snc-license>"`를 사용한다. 자동으로 등록할 키가 없으면 주소가 입력된 라이선스 등록 화면이 열린다. 통합 실행은 별도 사용자 프로필을 사용하고, WSL에서는 Linux 전용 서버 데이터 폴더를 만든다.

## 서버 시작

`start-with-client.sh --prepare-only --server-only`(Windows `start-with-client.cmd --prepare-only --server-only`)로 Node.js·Python을 준비하거나, 직접 준비한 Node.js 22.13+와 Python 3.10+가 있으면 아래 명령을 바로 실행한다. 서버는 API를 연 뒤 백그라운드에서 [검색 색인](#서버-검색-색인)을 만든다.

```text
npm start
```

기본 바인딩은 `127.0.0.1:8897`이다. 별도 호스트에 연결하는 경우 운영자 환경에 아래 값을 지정해 서버를 시작한다. Windows PowerShell에서는 `$env:SNC_BIND = '0.0.0.0'`, Linux 셸에서는 `export SNC_BIND=0.0.0.0` 형식으로 지정한다.

| 환경 변수 | 값 |
| --- | --- |
| `SNC_BIND`, `SNC_PORT` | 서비스 바인딩 주소와 포트. 기본 `127.0.0.1`, `8897` |
| `SNC_TLS_CERT`, `SNC_TLS_KEY` | HTTPS 인증서 체인과 개인키 경로. 외부 바인딩에 필수 |
| `SNC_DATA_BANK` | 서버 전용 데이터 뱅크. 기본 인접 `ai-data-bank` |
| `SNC_PROVIDER_URL`, `SNC_PROVIDER_MODEL` | OpenAI 호환 모델의 기본 URL과 모델 ID |
| `SNC_PROVIDER_KEY` | 모델 서비스 키 |
| `SNC_PROVIDER_WIRE_API` | 모델 API 형식 `responses` 또는 `chat` |
| `SNC_PROVIDER_REVIEW_MODEL` | 선택. 같은 서버 모델 API에서 체크리스트 작성·검토를 맡을 모델 ID. 비우면 `SNC_PROVIDER_MODEL`이 직접 검토 |
| `SNC_PROVIDER_QUALITY` | 서버 모델 응답 품질 모드. 기본 `enhanced`(요구사항 점검·자동 검사·자체 검토·수정, 최대 17회 호출), `maximum`(독립 초안 3개 비교·통합 후 검토, 최대 32회 호출) 또는 `standard`(1회 응답) |

모델 설정 전에도 대시보드·업무 등록·이력 조회를 사용할 수 있다. 서버는 인증된 앱 요청만 처리하며 웹 화면은 앱 안에서 열린다. 인증을 통과한 앱에 공개 지식·업무 정의를 제공하고, Client가 보낸 작업 범위로 처리한 결과를 반환한다.

## 서버 검색 색인

서버는 OpenViking 대신 Node.js 22.13+에 들어 있는 SQLite(`node:sqlite`, FTS5 전문 검색·BM25 순위)로 ai-data-bank를 색인한다. 별도 프로세스, 포트, 임베딩 모델이 없다. 색인 코드는 클라이언트와 같은 `snc-skills-client/search-index.mjs`를 쓴다. 한국어는 조사가 붙어도 찾도록 두 글자씩 겹친 조각으로 색인하고, 그 밖의 단어는 그대로 두고 어간(porter)으로 맞춘다. 서버 쪽 구현은 `scripts/local-index.mjs`다.

- 서버를 시작하면 지식·스킬·업무·registry·그래프·runtime 기록을 포함한 ai-data-bank 전체를 `ai-data-bank/.local/search.db`의 `bank` 범위에 색인한다. 이후 30초마다 백그라운드에서 바뀐 문서만 다시 색인한다. 전체 379건 색인은 Python 목록 작성을 포함해 약 0.65초 걸렸다.
- 각 Client 계정의 서버 기록(`runtime/client-tenants/<라이선스 ID>/bank`)은 45초마다 같은 파일의 `tenant:<라이선스 ID>` 범위에 색인한다.
- 상태는 `.local/sync-status.json`에 `store: "sqlite"`로 남는다. 색인이 실패하면 그 기록만 남기고 서버는 계속 동작한다(이전에는 OpenViking이 준비되지 않으면 503을 반환했다).
- 자료 목록은 Python으로 만든다. 그래서 서버에도 Python 3.10+가 필요하다. ai-data-bank의 `python3 -X utf8 scripts/bank.py snapshot [--root PATH] [--tenant-records]`가 index.json·corpus를 갱신하고 파일 경로가 있는 기록을 출력한다. 아무것도 업로드하지 않는다.

이 폴더에서 직접 색인하거나 검색할 수 있다.

```text
node scripts/local-index.mjs sync [--bank PATH]
node scripts/local-index.mjs search "검색어" [--bank PATH] [--tenant 라이선스ID]
```

`node scripts/command.mjs`(`npm run command`)의 출력에는 이전 `openviking` 대신 `localIndex`가 들어간다.

이전 버전이 만든 `ai-data-bank/.local/openviking-data`, `models`, `openviking-env-*` 폴더는 더 쓰지 않으므로 지워도 된다. 자동으로 지우지는 않는다.

## 라이선스와 저장 위치

관리자 앱의 **라이선스 관리**에서 사용자별 일반 라이선스를 발급한다. 서버에 사용자용 파일을 등록한 뒤 접속 주소와 해당 파일을 전달한다.

```text
npm run license:register -- "<일반 라이선스.snc-license>"
```

서버는 일반 키의 서명·만료와 `ai-data-bank/.local/client-access/<라이선스 ID>.json`의 등록 지문을 매 요청 확인한다. 회수할 때 해당 등록 파일을 제거하면 다음 요청부터 접근이 종료된다.

Client가 저장한 프로젝트·직원·업무·파이프라인·지시·근거·이력·대화 원본은 Client PC의 `ai-data-bank/runtime/client-records/<계정 해시>/records.json`에 있다. 서버는 Client가 제출한 업무 상태를 메모리에서 처리하고 변경 결과를 돌려준다. 모델 처리에는 현재 지시, 선택한 첨부와 스킬, 대상 구성, 최대 8개의 이전 완료 대화가 사용된다. 처리 중인 모델 결과는 Client가 로컬에 저장한 뒤 확인 요청을 보내면 서버 메모리에서 해제된다. 이 요청을 받지 못한 결과는 최대 25분 후 정리된다.

기존 계정의 서버 기록은 새 Client가 해당 계정으로 처음 연결할 때 `runtime/client-tenants/<라이선스 ID>/bank`에서 읽어 로컬로 복사한다. 서버의 기존 기록과 색인은 운영자가 별도 이관 정책에 따라 관리한다. 새 서버는 이전 저장 방식의 Client에 업데이트를 요청한다.

관리자 키와 발급용 개인키는 운영자 계정의 `SNC-License-Keys`에 있다. Windows의 기본 위치는 `%LOCALAPPDATA%/SNC-License-Keys`이며 Linux는 `${XDG_DATA_HOME:-~/.local/share}/SNC-License-Keys`다.

Client 업무 기록은 해당 PC의 로컬 검색 색인(`search.db`)에서 색인한다. 서버의 검색 색인(`ai-data-bank/.local/search.db`)과 ai-data-bank는 운영자용이다.

## 업데이트와 검증

서버에서 공개 Wiki와 조각 스킬의 색인을 갱신한 뒤 `npm run knowledge:export`를 실행하면 클라이언트에 포함할 원문과 해시가 갱신된다. 앱이 최신 클라이언트를 실행하면 변경된 문서를 새로 색인한다. 일반 사용자에게는 클라이언트 폴더와 해당 일반 라이선스만 전달한다.

`npm test`가 서명과 등록, 계정 간 격리, 일반 사용자의 관리자 경로 거부, 대상별 업무 경로, 파일·스킬이 포함된 모델 요청을 확인한다. 모델 검증은 로컬 테스트 응답으로 수행한다. [사용자 앱 실행 가이드](../snc-skills-client/README.md)

명령 프롬프트에서 이미지를 사용하려면 이 서버 소스를 갱신하고 재시작한 뒤 이미지 입력을 지원하는 모델을 연결한다. OpenAI 호환 Chat Completions와 Responses의 이미지 입력 형식을 각각 사용한다. 첨부 원본은 해당 모델 요청에 사용하며, 대화 기록 및 검색 색인에는 이름·형식·크기·해시만 남긴다.

## 모니터링 데이터 소스

서버의 `ai-data-bank/.local/monitoring-sources.json`에 조회할 데이터 소스를 작성한다. 데이터 소스에는 필요한 읽기 권한만 부여한다. 일반 클라이언트는 `accounts`에 기록한 일반 라이선스의 `claims.id`와 일치하는 소스만 볼 수 있다. 관리자 대시보드에서는 등록된 소스를 조회할 수 있다. `authEnv`는 서버 프로세스에서 읽는 환경 변수 이름이다. 토큰이 필요한 연결은 서버 시작 전에 환경 변수에 값을 설정한다.

아래 값은 구성 예시다. 주소·클러스터 범위·인덱스·Grafana 데이터 소스 UID·계정 ID를 실제 값으로 바꾼다.

```json
{
  "sources": [
    {"id":"app-logs","name":"애플리케이션 로그","type":"loki","url":"https://logs.example.com","labels":{"service":"snc"},"authEnv":"SNC_LOKI_TOKEN","accounts":["00000000-0000-0000-0000-000000000001"]},
    {"id":"app-metrics","name":"애플리케이션 메트릭","type":"prometheus","url":"https://metrics.example.com","labels":{"job":"snc"},"authEnv":"SNC_PROMETHEUS_TOKEN","accounts":["00000000-0000-0000-0000-000000000001"]},
    {"id":"grafana-logs","name":"Grafana 운영 로그","type":"grafana","driver":"loki","url":"https://grafana.example.com","datasourceUid":"loki-main","labels":{"service":"snc"},"authEnv":"SNC_GRAFANA_TOKEN","accounts":["00000000-0000-0000-0000-000000000001"]},
    {"id":"elastic-logs","name":"Elasticsearch 운영 로그","type":"elasticsearch","url":"https://elastic.example.com","index":"snc-logs","authScheme":"ApiKey","authEnv":"SNC_ELASTIC_API_KEY","accounts":["00000000-0000-0000-0000-000000000001"]},
    {"id":"opensearch-logs","name":"OpenSearch 운영 로그","type":"opensearch","url":"https://opensearch.example.com","index":"snc-logs","authScheme":"Basic","authEnv":"SNC_OPENSEARCH_BASIC","accounts":["00000000-0000-0000-0000-000000000001"]}
  ]
}
```

Grafana 연결은 `driver`로 `loki`, `prometheus`, `elasticsearch`, `opensearch`를 지정한다. Loki 직접 연결은 필요하면 `lokiTenant`를 추가한다. Elasticsearch·OpenSearch는 기본 `@timestamp`와 `message`를 사용하며 필요하면 `timeField`, `messageField`를 지정한다. `Basic`의 환경 변수 값은 `사용자:비밀번호`를 Base64로 인코딩한 값이다. HTTPS를 기본으로 사용하고 같은 컴퓨터의 루프백 주소에서만 HTTP를 지원한다.

명령 프롬프트에 `/모니터링 소스`, `/모니터링 로그 app-logs 15 timeout`, `/모니터링 메트릭 app-metrics 60 http_requests_total`을 입력한다. 소스 ID는 등록된 값으로 바꾼다. 결과는 현재 프롬프트에서 확인할 수 있으며 모델 호출이나 대화 저장 없이 조회한다. 로그는 최대 100개, 메트릭은 최대 12개 시계열을 표시하고 일부 응답과 표시 한도를 알려준다. 조회 결과의 원문은 업무 기록에 자동 저장되지 않는다. 필요한 결과를 가려 업무의 증거로 남긴다.
