# skills — 이번 반영

이번 반영 내용은 두 가지입니다.
- 앱 전용 Codex(고정 버전 0.178.0): Windows는 Windows용, Ubuntu는 Ubuntu용을 자동으로 설치해 씁니다. 오프라인 묶음에 들어 있어 네트워크가 없어도 됩니다.
- 스킬·업무 목록 검색칸에서 글자가 거꾸로 들어가던 문제 수정

원본: snc-skills-client be2c96c 이후 작업본(아직 원본 저장소에 커밋 전) · snc-skills-server 9d53188 이후 작업본(offline 포함, 커밋 전) · ai-data-bank 변경 없음(f1fd628)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워진 파일은 없습니다.

새로 생긴 파일:
- `snc-skills-client/codex-install.mjs`
- `snc-skills-client/codex-version.json`
- `snc-skills-client/scripts/install-codex.mjs`
- `snc-skills-client/test/codex-install.test.mjs`
- `snc-skills-server/packaging/build-offline-codex.sh`
- `snc-skills-server/offline/codex-0.178.0-linux-x64.tgz.001`~`.004`
- `snc-skills-server/offline/codex-0.178.0-win32-x64.tgz.001`~`.004`

## 바뀐 것

### 앱 전용 Codex, OS별 자동 설치 (`codex-install.mjs`, `codex-version.json`, `codex-engine.mjs`, `work-agent.mjs`, `desktop.mjs`)

전에는 Codex 실행 파일을 못 찾아 작업이 시작되지 않는 경우가 있었습니다. 최근 Codex npm 패키지는 실행 파일 위치가 바뀌었는데, 앱은 예전 위치만 보고 있었기 때문입니다.

- **고정 버전:** `codex-version.json`에 적힌 Codex 0.178.0만 씁니다. 플랫폼마다 SHA-512도 함께 적혀 있습니다.
- **OS별 자동 선택:** 앱은 실행 중인 OS 것만 고릅니다(Windows는 `win32-x64`, Ubuntu는 `linux-x64`).
- **오프라인 설치:** 앱이 시작할 때 `snc-skills-server/offline/codex-0.178.0-<OS>.tgz`를 찾아, SHA-512를 확인한 뒤 앱 데이터 폴더에 설치합니다. 네트워크가 없어도 되며, 처음 한 번만 합니다.
  - 파일은 45MB 조각(`.001`~`.004`)으로 나뉘어 있습니다. GitHub가 100MB가 넘는 파일을 받지 않기 때문입니다.
  - bootstrap이 조각을 합쳐 둡니다. 합치기 전이라도 앱이 조각을 그대로 읽습니다.
- **같은 앱 폴더를 두 OS에서:** 앱 폴더의 `codex/win32-x64`와 `codex/linux-x64`를 함께 둘 수 있습니다. `npm run codex:install`이 둘 다 넣습니다(git에는 올리지 않음).
- **설치 파일:** Windows 설치 파일에는 Windows용만, Ubuntu 패키지에는 Ubuntu용만 들어갑니다(`packaging/build.sh`, `packaging/deb_from_zip.py`).
- **고르는 순서:** `SNC_CODEX_BIN` → 앱의 고정 버전 → 이 PC에 이미 있는 Codex
  - 이 PC의 Codex는 새 npm 구조, nvm·fnm, 사용자 셸에서 찾은 경로까지 보고, 찾은 경로를 기억합니다.
  - 고정 버전을 설치하는 동안에는 이 PC의 다른 Codex로 먼저 진행합니다.

### 목록 검색칸 (`web/app.js`)

- **원인:** 한 글자마다 화면을 다시 그리면서 검색칸도 새로 만들었고, 새 칸은 커서가 맨 앞에 있었습니다. 그래서 "abc"가 "cba"로 들어갔고, 한글은 조합 중간에 칸이 바뀌어 깨졌습니다.
- **수정:** 입력 중인 칸은 그대로 두고, 한글은 글자가 완성된 뒤에 목록을 거릅니다.

### 오프라인 묶음 (`snc-skills-server/offline/`, `packaging/build-offline-codex.sh`)

- `parts.txt`와 `.gitignore`에 Codex 두 묶음을 추가했습니다. 실행 환경·검색 묶음은 그대로입니다.
- `build-offline-codex.sh`는 npm에서 고정 버전을 받습니다. `codex-version.json`의 SHA-512로 확인한 뒤 조각으로 나눕니다.

## 확인

- 클라이언트 테스트 183개, 서버 테스트 99개가 통과했습니다.
- 오프라인 조각만으로 네트워크 없이 설치되는 것을 확인했습니다.
  - Ubuntu용은 `codex-cli 0.178.0`으로 실행됐습니다.
  - Windows용은 64비트 Windows 실행 파일(PE32+)인 것을 확인했습니다.
- 실행 중인 앱의 검색칸에 입력해 확인했습니다. "abc"는 "abc"로, 한글 "스킬"은 "스킬"로 들어갔습니다.
- 확인하지 못한 것:
  - 실제 Windows PC에서 실행해 보지는 않았습니다.
  - 설치 파일(.exe/.deb)도 빌드해 보지 않았습니다.
