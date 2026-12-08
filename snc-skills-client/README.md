# SNC Workspace Client

사용자 PC에는 이 폴더를 설치한다. Electron 앱에서 SNC 서버에 접속해 업무, 프로젝트, 직원, 업무 지도, Wiki, 이력, 명령 프롬프트를 사용한다. 이 폴더에는 화면, API 연결, 로컬 OpenViking 준비 코드, 공개 Wiki 및 조각 스킬 원문이 들어 있다.

## 배포 파일로 설치

- **Windows x64**에서는 `snc-workspace-client-1.0.17-windows-x64.exe`를 열고 **바로 실행** 또는 **설치**를 선택한다. 배포된 EXE는 최초 실행 시 공식 Electron을 내려받아 SHA-256을 확인하므로 인터넷이 필요하다. 바로 실행은 사용자 캐시에 런타임을 준비하고 앱을 연다. 설치하면 시작 메뉴의 **SNC Workspace Client**에서 다시 열 수 있다. 로컬 지식 검색은 같은 메뉴의 **Install OpenViking**에서 준비한다.
- **Ubuntu 24.04 amd64**에서는 `sudo apt install ./snc-workspace-client_1.0.17_amd64.deb`로 설치한 뒤 앱 메뉴에서 **SNC Workspace Client**를 연다. 로컬 지식 검색을 준비하려면 터미널에서 `snc-workspace-client --install-openviking`을 실행한다.

두 배포 파일에는 앱이 사용하는 조각 스킬 및 공개 Wiki가 들어 있다. Ubuntu 패키지는 Electron도 포함한다. 일반 실행 모드에서는 첫 실행 시 SNC 서버 주소와 일반 라이선스를 입력한다.

서버를 준비하기 전 같은 PC에서 확인하는 경우 [서버·클라이언트 통합 실행](../snc-skills-server/README.md#로컬에서-서버와-클라이언트-함께-실행)을 사용한다.

## Ubuntu 앱 메뉴에 설치

Ubuntu 24.04 데스크톱 또는 WSLg의 일반 사용자 계정에서 Linux용 Node.js 22.13 이상과 npm을 준비한다. Ubuntu에 GUI 라이브러리나 Python 가상환경 패키지가 필요한 경우 아래 명령으로 설치한다.

```bash
sudo apt install libgtk-3-0t64 libnss3 libnspr4 libatk1.0-0t64 libatk-bridge2.0-0t64 \
  libgbm1 libasound2t64 libxss1 libx11-xcb1 python3-venv
```

이 폴더에서 Ubuntu용 Electron을 설치하고 앱 메뉴에 등록한다.

```bash
bash install-ubuntu.sh
npm run runtime:install
```

앱 메뉴에서 **SNC Workspace Client**를 연다. 터미널에서는 `bash start.sh`로 같은 앱을 열 수 있다. Ubuntu용 Electron은 `${XDG_DATA_HOME:-~/.local/share}/SNC-Workspace-Client/electron-linux`에 설치한다. Windows와 같은 체크아웃을 사용하는 WSL에서도 Ubuntu용 바이너리를 따로 유지한다. 앱 폴더를 이동하면 새 경로에서 설치 스크립트를 다시 실행해 메뉴 항목을 갱신한다.

Ubuntu가 AppArmor에서 Chromium 사용자 네임스페이스를 제한하는 경우, 운영체제 관리자에게 해당 Electron 실행 경로의 앱별 사용자 네임스페이스 허용을 요청한다.

## 앱 화면

![SNC Workspace Client 대시보드](docs/images/dashboard.png)

앱을 열면 Workspace 대시보드에서 업무·스킬·지식 문서 현황을 보고 프로젝트, 직원, 업무 지도, 명령 프롬프트로 이동한다. 서버와 함께 한 번에 설치·실행하는 방법과 화면별 설명은 [서버 README](../snc-skills-server/README.md#한-번에-실행하면-열리는-대시보드)에 있다.

## Windows 및 npm으로 직접 실행

Node.js 22.13+와 OpenViking 및 llama-cpp-python 공식 바이너리 휠이 있는 Python을 설치한다. Windows에서는 `python`, Linux에서는 `python3`를 사용한다. 다른 Python을 사용할 때는 `SNC_PYTHON`에 실행기 경로를 지정한다. 아래 명령을 이 폴더에서 실행한다.

```text
npm ci
node node_modules/electron/install.js
npm run runtime:install
npm start
```

최초 설치에서 OpenViking 0.5.5, 임베딩 라이브러리와 약 48 MB의 로컬 모델을 설치한다. 세 저장소를 클론해 서버의 `start-with-client`로 실행하면 설치하지 않고 [`snc-skills-server/offline`](../snc-skills-server/README.md#클론에-들어-있는-실행-환경설치-없이-바로-실행)의 미리 설치된 실행 환경(Python, OpenViking, Electron)과 모델을 그대로 쓴다. 이때 앱은 `SNC_CLIENT_OV_PYTHON` 또는 `<작업 공간>/.snc-tools/runtime`의 Python으로 OpenViking을 띄운다. 이 앱만 따로 설치하면서 다운로드가 막힌 곳에서는 `PIP_INDEX_URL`(pip 미러), `SNC_MIRROR_LLAMA`(llama-cpp-python 휠 색인 URL 또는 휠 폴더), `SNC_MIRROR_MODEL`(모델 URL 또는 파일, SHA-256 확인), `npm_config_registry`·`ELECTRON_MIRROR`(npm·Electron 미러)를 지정한다. 서버와 함께 실행하는 [`snc-skills-server/start-with-client`](../snc-skills-server/README.md#차단된-네트워크사내-미러)는 Node.js·Python 설치와 이 값들을 자동으로 묻고 저장한다. 이후에는 `npm start`로 앱을 열 때 이 사용자 전용 OpenViking을 자동으로 기동한다. 서버 접근과 색인 진행은 **설정 → 로컬 OpenViking**에서 확인한다. 색인은 중단한 지점부터 이어진다. OpenViking 기동 로그는 아래 데이터 폴더의 `openviking.log`다.

`knowledge/skills`의 원문은 서버 실행과 Data Bank 검색에 함께 사용된다. 스킬 변경 후 인접 `snc-skills`에서 `node scripts/check.mjs --update`를 실행하고, `python3 ../ai-data-bank/scripts/bank.py refresh --skills-root .`로 Data Bank 목록을 갱신한 다음 `node ../snc-skills-server/export-client-knowledge.mjs`로 앱의 manifest를 갱신한다.

한 번 등록한 뒤 SNC 서버 연결이 끊기면 **로컬 OpenViking 열기**에서 공개 Wiki와 조각 스킬을 검색하고 원문을 열 수 있다.

| 내용 | Windows | Linux |
| --- | --- | --- |
| 일반 라이선스·서버 주소 | `%APPDATA%/SNC Workspace Client/connection.json` | `${XDG_CONFIG_HOME:-~/.config}/SNC Workspace Client/connection.json` |
| Git 체크아웃의 로컬 OpenViking 환경·DB | `snc-skills-client/ai-data-bank` | `snc-skills-client/ai-data-bank` |
| 설치 패키지의 기본 로컬 OpenViking 환경·DB | `%LOCALAPPDATA%/SNC-Workspace-Client/ai-data-bank` | `${XDG_DATA_HOME:-~/.local/share}/SNC-Workspace-Client/ai-data-bank` |
| 조각 스킬 관리 원본 | `knowledge/skills/<id>/SKILL.md` | `knowledge/skills/<id>/SKILL.md` |

Git으로 받은 클라이언트에서 실행하면 앱의 소스 폴더를 기준으로 `./ai-data-bank`를 만들며, 다른 폴더에서 실행해도 같은 경로를 쓴다. 이 폴더는 Git에서 제외된다. WSL에서 Windows 드라이브의 체크아웃을 공유할 때는 Ubuntu가 `./ai-data-bank/linux`를 사용한다. 기존 사용자 폴더의 데이터를 계속 사용하려면 `SNC_CLIENT_DATA_BANK`에 기존 경로를 절대 경로로 지정한다.

`SNC_CLIENT_DATA_BANK`로 개인 저장 경로를 변경할 수 있다. 소스 실행의 상대 경로는 클라이언트 폴더를 기준으로 해석한다. Ubuntu DEB에서 작업 폴더의 `./ai-data-bank`를 사용하려면 원하는 폴더로 이동한 뒤 설치와 실행에 같은 경로를 설정한다.

```bash
export SNC_CLIENT_DATA_BANK=./ai-data-bank
snc-workspace-client --install-openviking
snc-workspace-client
```

기존 SNC 서버의 ai-data-bank와 별도 경로를 사용한다. OpenViking은 이 PC의 루프백 주소에 열리고 앱에서 만든 로컬 접근 키를 사용한다. 이 키는 SNC 라이선스 키와 별개다.

새로 설치할 때는 Python 의존성과 모델을 저장할 디스크 공간이 필요하다. 같은 PC에 호환되는 OpenViking 0.5.5 환경과 임베딩 모델이 이미 있으면 `SNC_CLIENT_OV_PYTHON`과 `SNC_CLIENT_OV_MODEL`에 각각 Python 실행기와 `bge-small-zh-v1.5-f16.gguf`의 절대 경로를 설정한 뒤 `npm start`를 실행할 수 있다. 클라이언트는 이 경우에도 사용자 전용 DB를 사용한다.

첫 실행 화면에 운영자가 제공한 HTTPS 주소와 등록된 일반 `.snc-license` 파일을 입력한다. 같은 PC의 개발 검증 주소는 `http://127.0.0.1:8897`이다. 등록 확인 후 설정을 사용자 폴더에 저장한다. 파일을 삭제하거나 라이선스가 만료·회수되면 등록 화면을 다시 연다. 주소 변경은 **SNC → 서버 연결 변경**에서 한다.

화면 제목 왼쪽의 **메뉴 접기** 버튼을 누르면 본문이 창 너비를 사용한다. 같은 버튼의 **메뉴 펼치기**로 메뉴를 다시 연다. 화면을 옮겨도 앱을 사용하는 동안 선택한 상태가 유지된다.

## Client 원본과 검색 색인

프로젝트·직원·업무·파이프라인, 지시 준비와 완료 근거·이력, 명령 프롬프트 대화·첨부 정보는 이 PC의 `ai-data-bank/runtime/client-records/<계정 해시>/records.json`에 저장한다. 계정을 처음 연결하면 해당 계정의 기존 서버 기록을 복사한다. 다른 PC로 옮길 때는 앱을 닫고 이 로컬 기록 폴더를 백업한다.

SNC 서버는 업무 처리와 명령 프롬프트 문맥을 준비한다. **설정 → AI API 연동**에 OpenAI 호환 URL과 모델 ID를 저장하면 이 PC에서 모델을 호출한다. API 키는 운영체제 암호화 보관소를 사용할 수 있는 경우 이 PC에 저장하고, 그 외에는 실행 중인 세션에 보관한다. 개인 모델 설정이 비어 있으면 운영자가 연결한 서버 모델을 사용한다. **저장된 설정으로 연결 확인**은 모델 목록을 조회하며 업무·대화 기록을 생성하지 않는다.

간단한 요청(120자 이하의 한 줄 질문·확인, 설계·작성·구현·분석·검토·계획·원인·표 같은 작업 단어가 없고 이미지·스킬 선택·연결 호출이 없는 요청. 파일을 붙이거나 이름을 적은 짧은 질문도 포함)은 업무·직원·프로젝트 대상과 관계없이 **빠른 답변** 한 번으로 처리한다. 체크리스트·검토·보완을 건너뛰고, 대상 정보는 이름·단계·담당만 간추려 보내며, 이전 대화는 최근 4개만 붙인다. 앞에 `/빠르게`를 붙이면 긴 요청도 빠른 답변으로, `/꼼꼼히`(또는 `/자세히`)를 붙이면 짧은 요청도 아래 품질 모드로 처리한다. 에이전트 작업에서도 몇 줄을 추가하기만 한 작은 변경(지운 줄·삭제한 파일 없음, 프로젝트 테스트 통과)은 추가 변경 검토 없이 바로 끝낸다.

**설정 → AI API 연동 → 응답 품질 모드**의 기본값은 **품질 강화**다. 요구사항 체크리스트 작성, 초안, 항목별 자체 검토, 최대 2회 전체 수정을 이 PC의 모델로 차례대로 호출한다. 업데이트된 SNC 서버에서만 동작하며, 이전 서버에는 품질 설정을 보내지 않고 1회 응답으로 처리한다. **최고 품질**은 독립 초안 3개를 비교·통합한 뒤 검토하며 최대 32회 호출한다. 최고 품질을 모르는 이전 서버에는 품질 강화로 낮춰 보낸다. 점검 결과는 대화의 **요구사항 점검** 항목에서 확인한다. 항목별 판정은 모델 자체 검토이고, 코드·JSON 구문과 표 형식 같은 자동 검사 결과는 따로 표시한다.

저장된 기록은 이 PC의 OpenViking에서 계정별로 색인하며 **설정 → 로컬 OpenViking**에서 Wiki·스킬과 함께 검색할 수 있다.

## 프로젝트 지도와 로그 캐시

**지식 뱅크 → 파일 지도** 또는 **리소스 지도**에서 프로젝트를 선택하고 **폴더 연결**을 누른다. **프로젝트** 상세의 **프로젝트 지도**에서도 같은 로컬 지도를 열 수 있다. 대상과 범위를 확인하고 **분석 실행**을 누르면 **파일 지도**에 파일·심볼·정적 참조가, **리소스 지도**에 API·패키지·설정 이름·자산이 표시된다. 분석에는 Windows `python` 또는 Ubuntu `python3` 3.10 이상이 필요하다. Python 실행기는 `SNC_PYTHON`으로 지정할 수 있다.

**캐시 지도**는 해당 프로젝트의 실제 지도 미리보기 캐시와 로그 파일 캐시를 표시한다. 지도 미리보기의 객체 이름, 마지막 사용, 재사용 횟수와 만료 시각을 확인할 수 있다. 지도 미리보기는 7일 미사용 시 만료된다.

연결 폴더의 텍스트 로그는 **로그 파일 캐시**에서 선택한다. 파일명·상대 경로·용량과 만료 시각으로 구분한다. 캐시에는 최대 256 KiB의 끝부분을 저장하며, 키를 삭제하거나 저장 후 3일이 지나면 해당 캐시 사본이 함께 제거된다. 기존 원본 로그는 계속 사용할 수 있다. 앱 실행 중에는 주기적으로 만료 항목을 정리한다.

프로젝트 지도 revision과 캐시 사본은 클라이언트 `ai-data-bank` 아래에 계정·프로젝트별로 저장한다.

## PDF 내보내기

**설정 → PDF 양식**에서 **에디토리얼**, **업무 인계**, **검토 기록**, **임원 요약**, **테크 브리프**, **포멀 보고**의 미리보기를 비교해 선택한다. 선택은 현재 PC의 앱 사용자 폴더에 저장된다. 프로젝트·직원 상세, 업무 흐름 상세 또는 업무 기록의 **PDF 저장**에서 A4 문서를 내보낸다. 업무 기록에서 이전 버전을 선택하면 그 시점의 단계와 근거가 저장된다.

## 모니터링

명령 프롬프트에서 `/모니터링 소스`로 연결을 확인한다. `/모니터링 로그 app-logs 15 timeout`이나 `/모니터링 메트릭 app-metrics 60 http_requests_total`로 조회한다. 명령 형식은 `/모니터링 도움말`에서 확인한다. 데이터 소스 접근은 [서버 설정](../snc-skills-server/README.md#모니터링-데이터-소스)에서 계정별로 지정한다. **업무 → 모니터링·장애 개선**에서 원인 분석·수정·복구 검증을 연결하고, **프로젝트 → 서비스 모니터링·장애 개선**에서 담당 순서와 통과 기준을 확인한다.

## 명령 프롬프트

1. **업무**, **프로젝트**, **직원** 탭에서 항목을 선택하면 해당 화면 하단의 명령 프롬프트에 대상이 연결된다.
2. **파일 첨부**와 **스킬 선택**은 각각 최대 4개를 지원한다. 텍스트 파일은 UTF-8 형식이며 파일당 최대 24 KB다. **이미지 첨부**를 선택하거나 입력창에 이미지를 붙여넣으면 PNG·JPG·WebP를 미리보고 제거할 수 있다. 이미지는 최대 4개, 파일당 2 MB, 합계 4 MB까지 가능하다.
3. 지시를 작성해 전송한다. 서버가 선택 대상의 업무 경로, 스킬 원문, 첨부 파일 및 이미지를 모델 요청에 포함한다. 이미지 전송에는 업데이트된 SNC 서버와 이미지를 지원하는 모델이 필요하다. 전달 근거에는 이미지 이름·형식·크기·SHA-256이 남는다. 후속 요청에 원본이 필요하면 다시 첨부한다.
4. **내 업무 기록**에서 최근 14일 동안 보낸 명령과 저장된 요청 경로를 확인한다. 실제 업무를 완료하면 해당 업무 기록에 단계 상태와 근거를 저장한다.

### 에이전트와 목표

입력창 옆 **처리 방식**에서 고른다. 지시 앞에 `/목표`, `/에이전트`, `/대화`를 붙이면 그 지시만 해당 방식으로 처리한다.

| 방식 | 하는 일 |
| --- | --- |
| 자동 | 작업 폴더가 있으면 구현·수정·생성·삭제·실행·테스트·E2E 지시는 에이전트가, 설명·요약·계획·비교 같은 질문은 답변으로 처리한다. |
| 대화 | 답변만 쓴다. 파일은 답변의 저장 카드로 반영한다. |
| 에이전트 | 모델이 작업 폴더에서 직접 일한다: 파일 목록·검색·읽기(여러 파일 한 번에), 작성·부분 수정·삭제, 명령 실행, 백그라운드 개발 서버, 정적 폴더 서버, Playwright E2E, 작업 브라우저 조작을 반복하고 테스트가 통과할 때까지 고친다. |
| 목표 | 먼저 확인 가능한 성공 기준을 정하고, 기준을 모두 충족할 때까지 계획·실행·검증을 반복한다. 끝났다고 보고하면 별도 검토가 기준·변경 내용·실행 결과를 대조하고, 미달이면 이유를 받아 계속한다. |

- 세션의 **업무·직원·프로젝트**가 연결되어 있으면 그 단계·담당 지시·완료 기준이 에이전트에게 전달되고, 완료 보고에 기준별 근거가 적힌다. 프로젝트의 `AGENTS.md`, `CLAUDE.md`, `.snc/instructions.md`도 자동으로 읽는다.
- 읽기·빌드·테스트 명령(`npm test`, `node --test`, `pytest`, `npx playwright test`, `git status` 등)은 바로 실행된다. 설치·삭제·네트워크·연결된 명령 등은 **실행 / 이 세션에서 모두 허용 / 거부** 승인을 기다린다. `sudo`, 디스크 포맷, `rm -rf /`, 강제 푸시는 실행하지 않는다. 명령에는 앱의 API 키 등 환경 변수가 전달되지 않는다.
- E2E는 `import {test, expect} from 'snc-e2e'`로 쓰면 앱의 작업 브라우저에서 실행되어 화면에서 진행을 볼 수 있다. Playwright는 앱에 포함된 것을 쓰고, 프로젝트에 설치된 Playwright가 있으면 그것을 쓴다.
- 작업 중 같은 세션에 보낸 메시지는 에이전트의 다음 단계에 **추가 지시**로 전달된다. **중지**는 실행 중인 명령과 백그라운드 서버까지 종료한다.
- 완료 후 **바뀐 파일**에서 **이 작업 되돌리기**로 작업 전 내용으로 되돌린다. 작업 뒤 다시 바뀐 파일은 건너뛴다. 실행 기록은 세션별로 저장되어 앱을 다시 열어도 보인다.

### 브라우저 작업 화면

- 명령 입력창 아래의 **브라우저 작업 화면**을 펼친다. 상단 **+**를 누를 때마다 Edge, Chrome 또는 Playwright Chromium으로 독립된 작업용 브라우저를 연다. 셋 다 없거나 회사 정책으로 원격 디버깅이 막혀 시작되지 않으면 앱에 포함된 브라우저(Electron, 화면 없이 실행)로 연다. 시작하지 못하면 브라우저별 이유가 표시되고, 한 번 실패한 브라우저는 앱을 다시 켤 때까지 마지막에 시도한다. 접힌 상태에서도 제목 옆에 에이전트가 연 브라우저 수가 표시된다.
- 회사 프록시(`HTTP_PROXY`·`HTTPS_PROXY`)가 설정된 PC에서도 이 PC 주소(127.0.0.1·localhost·::1)는 프록시를 거치지 않는다(`NO_PROXY`에 자동 추가). 프록시가 로컬 연결을 가로채 브라우저에 연결되지 않던 문제를 막는다. 상단 탭을 클릭하거나 방향키로 옮겨 실시간 화면을 전환한다. 탭의 **×**는 해당 브라우저를 닫으며, 외부 브라우저는 연결만 해제한다. 화면을 접으면 캡처가 멈춘다.
- **SNC → 에이전트 브라우저 · Playwright E2E 연결**에서 각 작업용 브라우저의 로컬 주소를 확인해 Playwright나 다른 에이전트에 전달한다. 외부 Chromium을 이미 실행 중이면 같은 메뉴에 로컬 CDP 포트 또는 `http://127.0.0.1:포트`를 입력한다. 선택한 브라우저에 새 웹페이지가 열리면 그 화면이 표시된다.
- 앱에서 보는 화면은 이 PC에서 현재 탭을 캡처한다. 에이전트가 일반 Playwright 마우스 명령을 쓰는 경우 페이지 변경은 표시되며, 포인터의 이름과 위치를 각각 표시하려면 에이전트에서 아래의 포인터 도구를 사용한다. 도구는 Playwright와 Puppeteer의 `Page`를 지원한다.

```js
import { chromium } from 'playwright';
import { createAgentPointer } from './agent-browser-pointer.mjs';

const browser = await chromium.connectOverCDP(process.env.SNC_BROWSER_CDP);
const context = browser.contexts()[0];
const page = context.pages()[0] ?? await context.newPage();
const reviewer = createAgentPointer(page, { name: 'Reviewer', color: '#398cff' });
const tester = createAgentPointer(page, { name: 'QA', color: '#ef8354' });
await reviewer.move(240, 140);
await tester.move(400, 220);
```

`SNC_BROWSER_CDP`에는 연결 메뉴에 표시된 주소를 넣는다. `agent-browser-pointer.mjs`는 클라이언트 소스 폴더와 앱의 `resources/app`에 포함된다. 각 에이전트는 `move`·`click`으로 이름표와 브라우저 입력을 함께 보내거나 기존 자동화 코드에서 `mark`로 이름표만 갱신할 수 있다. 같은 웹페이지의 포인터를 여러 개 표시해도 Chromium의 실제 마우스 입력은 공유되므로, 독립적인 동시 작업은 에이전트별 브라우저 또는 웹페이지를 사용한다.

#### 명령 프롬프트에서 브라우저 작업·테스트

- "네이버에 테스트라고 검색해줘", "네이버 열어줘", "www.example.com 열어줘"는 모델을 거치지 않고 작업 브라우저에서 바로 열거나 검색하고, 열린 화면의 캡처를 대화에 붙인다.
- "브라우저에서 …", "로그인 화면 E2E 테스트 해줘", "https://… 들어가서 ○○ 클릭하고 확인해줘"처럼 브라우저에서 할 일이나 테스트는 설정한 AI API가 한 단계씩 진행한다. 모델이 페이지의 주소·제목·보이는 글·번호가 붙은 입력 요소를 보고 이동·클릭·입력·키 입력·스크롤·완료 중 하나를 JSON으로 답하면 앱이 작업 브라우저에서 실행한다. 도구 호출 기능을 쓰지 않으므로 `wire_api`가 chat이든 responses든 동작한다. 최대 15단계이며 진행 중 **중지**할 수 있고, 끝나면 통과·실패와 요약, 마지막 화면 캡처, 단계별 진행 내용을 보여 준다. 비밀번호·결제·개인 정보는 입력하지 않는다.

#### 명령 프롬프트에서 파일 저장·수정

**Git 및 파일 변경점 → 작업 폴더 선택**으로 고른 이 PC의 폴더에 저장한다(관리자가 아니어도 된다).

- "파일 추가 경로: 내용", "파일 변경 경로: 내용", "파일 삭제 경로"를 입력하면 저장할 파일 카드가 표시되고 **저장**을 눌러야 반영된다.
- "a.txt 삭제해줘", "src/old.js 파일 지워줘"처럼 말해도 삭제 카드가 표시된다. 지시에 작업 폴더의 파일 경로(예: "src/app.js 수정해줘")가 있으면 그 파일 내용이 자동으로 함께 보내져 모델이 현재 내용을 고친다(최대 4개, 파일당 24KB).
- 모델은 삭제를 ` ```delete path=old.js ` 블록으로 제안하고, 코드 박스의 🗑 버튼으로 삭제한다. 경로가 붙은 코드 박스는 💾 버튼으로 바로 저장한다.
- 모델이 답변에 ` ```js path=src/app.js `처럼 경로를 붙인 코드 블록으로 파일 전체 내용을 주면 답변 아래에 같은 카드가 생긴다. 여러 파일은 **모두 저장**으로 한 번에 저장한다.
- 확인한 뒤 파일이 바뀌었으면 덮어쓰지 않는다. 작업 폴더 밖, `..` 경로, 링크된 폴더, 512KB를 넘는 파일, 텍스트가 아닌 파일은 저장하지 않는다. 저장한 변경은 Git 및 파일 변경점에 바로 표시된다.

#### 내장 브라우저에서 Playwright E2E 실행

1. 명령 프롬프트에 "E2E 브라우저 열어줘"를 입력하거나, E2E·Playwright·브라우저 테스트를 지시한다. 작업 브라우저가 자동으로 열리고, 앱이 그 주소를 이 PC의 기록 파일(Windows `%LOCALAPPDATA%\SNC-Workspace\browser-cdp.json`, Linux `${XDG_STATE_HOME:-~/.local/state}/SNC-Workspace/browser-cdp.json`)에 남긴다. 브라우저를 모두 닫거나 앱을 종료하면 기록이 지워진다.
2. 테스트 프로젝트의 공통 fixture에서 `withSNCBrowser`를 적용한다. [playwright-fixture.mjs](playwright-fixture.mjs)는 이 저장소 또는 설치된 앱의 `resources/app`에서 가져올 수 있다(같은 폴더의 `browser-endpoint.mjs`를 함께 사용한다). 기존 공통 fixture가 있다면 그 `test`를 전달하고 테스트 코드의 `page`·`context` 및 `expect`를 그대로 사용한다. `browserName: 'chromium'`인 Playwright 프로젝트를 선택한다.

```js
// tests/fixtures.mjs
import { test as base } from '@playwright/test';
import { withSNCBrowser } from './playwright-fixture.mjs';
export { expect } from '@playwright/test';
export const test = withSNCBrowser(base);
```

3. 프로젝트 터미널에서 테스트를 실행한다. 주소를 따로 넣지 않아도 앱이 연 작업 브라우저에 자동으로 연결되고, 작업 화면에서 진행을 확인할 수 있다.

```bash
npx playwright test --workers=1
```

다른 브라우저를 쓰려면 `SNC_BROWSER_CDP=http://127.0.0.1:포트`를 설정하면 그 값이 우선한다. 빠른 화면 전환을 관찰할 때는 선택적으로 `SNC_E2E_SLOW_MO=200`을 설정한다. 테스트별 브라우저 컨텍스트는 Playwright가 종료하고 SNC 작업용 브라우저는 계속 실행된다. 열린 작업 브라우저가 없으면 연결 오류가 표시된다. 브라우저 연결은 현재 PC의 루프백 주소를 사용한다.

### 파일 변경점

- 명령 입력창 아래의 **작업 폴더 선택**에서 이 PC의 프로젝트 폴더를 고른다. Git이 설치되어 있고 폴더가 Git 저장소 아래에 있으면 현재 `HEAD`와 선택한 폴더의 작업 파일을 비교한다. 스테이징한 변경과 무시 규칙에 해당하지 않는 새 파일도 포함한다.
- 마지막으로 고른 작업 폴더를 기억해, 앱을 다시 켠 뒤의 새 세션도 그 폴더로 시작한다.
- 작업 폴더를 고르면 질문·답변에도 그 폴더가 쓰인다. 답변 요청마다 폴더 경로와 파일 목록(의존성·빌드 결과·Git 내부·비밀 정보 파일 제외, 최대 400개)이 함께 가고, 「이 폴더/프로젝트 설명해줘」 같은 질문에는 README·package.json 같은 주요 파일 내용도 함께 보낸다. 서버의 폴더는 읽지 않는다.
- 명령에 절대 경로를 적으면(Windows `C:\work\app\a.txt`, `C:/work/app`, `\\서버\공유\…`, 공백이 있으면 `"C:\My Docs\a.txt"` 또는 그대로 `C:\Users\me\바탕 화면\app`) 그 경로가 있는 폴더가 세션의 작업 폴더가 되고, 명령은 작업 폴더 기준 경로로 바뀌어 진행된다(예: `C:\work\app\a.txt 삭제해줘` → 작업 폴더 `C:\work\app`, `a.txt 삭제해줘`). 이미 고른 작업 폴더 안의 경로면 폴더는 그대로다. 뒤에 붙은 조사(에서·의·를 등)는 경로에서 뺀다. 드라이브 최상위(`C:\`)와 서로 다른 드라이브의 경로를 한 번에 쓰는 것은 받지 않는다.
- 폴더가 없을 때의 파일 삭제 요청은 에이전트가 먼저 작업 폴더를 묻는다. 파일 하나를 지우는 「a.txt 삭제해줘」는 **삭제 실행** 버튼을 눌러야 지운다.
- Git을 사용할 수 없는 새 세션은 첫 명령 전의 파일을 기준으로 삼는다. 이미 시작한 세션에 폴더를 처음 연결하면 연결 시점이 기준이다. 이 기준은 현재 PC의 앱 사용자 폴더 아래 `file-changes`에 저장된다.
- 파일 목록은 처음에 모두 접혀 있다. 이름을 눌러 전체 텍스트를 열면 추가된 줄은 녹색 `+`, 삭제된 줄은 붉은색 `−`로 보인다. 응답 완료 후 목록이 갱신되며, 앱 밖에서 파일을 수정한 뒤에는 **새로고침**을 누른다.
- 각 파일에 **추가·수정·삭제** 표시와 추가/삭제 줄 수가 보이고, 상단에 합계가 표시된다.
- **커밋**은 작업 폴더의 변경 전체를 메시지와 함께 커밋한다(커밋 훅 적용). 저장소에 작성자가 없으면 이름·이메일을 한 번 물어 그 저장소 설정에 저장한다.
- 검색은 **전체**, **파일명**, **변경 코드** 중 선택한다. 변경 코드 검색은 추가·삭제된 줄을 찾고 파일을 펼치면 일치하는 부분을 강조한다.
- 변경 블록 옆 **Undo**는 해당 블록만 되돌린다. 열린 뒤 파일이나 Git 기준이 바뀌면 새로고침부터 해야 한다. 스테이징된 블록은 작업 파일과 인덱스의 내용이 일치할 때 함께 되돌린다. 작업 파일에 추가 수정이 섞인 스테이징 블록은 해당 변경을 언스테이지한 뒤 다시 시도한다.
- 비교 대상은 선택한 폴더 안의 실제 파일이다. 파일 첨부나 모델 답변만으로 변경 목록이 만들어지지 않는다. 비교와 본문 읽기는 이 PC에서 처리한다. 일반 UTF-8 텍스트는 파일당 최대 512 KiB까지 펼칠 수 있다. 의존성·빌드·일반 키 파일 경로는 제외하며, Git 없는 세션의 기준은 최대 16 MiB까지 기록한다.

### Git 브랜치

- **Git · 현재 브랜치**를 누르면 로컬 브랜치와 선택한 원격의 브랜치 목록이 열린다. **Fetch**로 등록된 원격의 브랜치를 갱신한다. 로컬 브랜치로 전환하거나 원격 브랜치를 로컬 추적 브랜치로 체크아웃할 수 있다.
- **Pull**은 화면에 표시된 원격 브랜치에서 fast-forward로 가져온다. **Push**는 현재 브랜치에 커밋된 내용을 화면에 표시된 원격과 브랜치에 전송한다. 원격 인증은 PC의 Git 자격 증명 설정 또는 SSH 에이전트를 사용한다.
- **Delete**를 누르면 로컬과 원격 중 어느 브랜치가 대상인지 확인할 수 있다. 로컬 삭제는 Git의 병합 여부 검사를 거치며, 원격 삭제는 Fetch 이후 해당 원격 브랜치가 바뀌면 거절한다. 브랜치 전환과 Pull은 작업 폴더가 속한 Git 저장소 전체에 적용된다.
- 원본 브랜치 옆 **Commits**에서 적용 대상을 확인한다. **Merge**는 브랜치 전체를 병합한다. **Merge Selected**는 제외할 커밋을 해제하고 나머지를 원래 순서대로 새 커밋으로 적용한다. 병합 커밋이 포함된 범위는 전체 **Merge** 또는 일반 커밋 **Cherry-pick**을 사용한다. 충돌을 해결하고 `git add`로 등록한 뒤 **Continue**를 누르거나 **Abort**로 취소한다.
- **Stash**에서 **Save Stash**로 보관하고 미추적 파일 포함 여부를 선택한다. **Apply**는 보관 항목을 유지하며 작업 파일에 적용한다. **Pop**은 적용이 성공하면 항목을 제거한다. **Drop**은 확인 후 보관 항목을 삭제한다. Apply와 Pop에서 스테이징 복원 여부를 선택할 수 있다.

작업 전 시스템 분석이 필요하면 운영자에게 요청한다. 현재 버전의 서버 구성과 배포 범위는 [서버 운영 가이드](../snc-skills-server/README.md)에서 확인한다.
