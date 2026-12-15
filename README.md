# skills — 이번 반영

이번 반영 내용은 두 가지입니다.
- 작업 브라우저를 로컬 Edge 환경 그대로 열기
- 명령 프롬프트 로딩 속도 개선

원본 커밋: snc-skills-client 3156476..ebd5128 · snc-skills-server d91a77e(변경 없음, offline 포함) · ai-data-bank 06c4b4a(변경 없음)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워지거나 새로 생긴 파일은 없습니다.

## 바뀐 것

### 작업 브라우저: 로컬 Edge 환경 그대로 (`agent-browser.mjs`, `desktop.mjs`, `web/browser-view.mjs`)

- **작업용 사본:** 이 컴퓨터 Edge(없으면 Chrome)에서 마지막으로 쓴 프로필을 앱 폴더 `work-browser-profile`에 작업용 사본으로 복사하고, 그 사본으로 Edge를 엽니다.
  - 원래 Edge 폴더는 Edge 정책상 원격 조작이 막히고 켜져 있으면 잠겨 있어 직접 쓰지 않습니다.
- **같은 것:** 로그인(쿠키), 저장된 비밀번호, 자동 완성, 사이트 저장소(Local Storage·IndexedDB), 확장 프로그램, 설정.
- **빼는 것:** 캐시, 충돌 보고, 잠금 파일.
- **사본 관리:** 사본은 보관하고, 열 때마다 바뀐 파일만 다시 가져옵니다. Edge에서 지워진 파일은 사본에서도 지웁니다.
- **Edge가 켜져 있을 때:** 쿠키 같은 파일이 잠겨 새로 복사되지 않으면 지난번 사본으로 열고, 브라우저 작업 화면에 "Edge를 닫고 다시 여세요"라고 표시합니다.
- **여러 개를 동시에 열 때:** 두 번째부터는 임시 사본을 쓰고 닫을 때 지웁니다.
- **끄기:** `SNC_WORK_BROWSER_COPY=0`으로 앱을 시작하면 예전처럼 설정만 옮긴 새 프로필로 엽니다.
- **주의:** Codex가 조작하는 브라우저가 사용자의 로그인 상태 그대로 사이트에 들어갑니다.

### 명령 프롬프트 로딩 속도 (`client-records.mjs`, `web/console-view.mjs`, `codex-engine.mjs`, `work-agent.mjs`)

로딩이 SNC 서버 왕복을 매번 기다리지 않게, 한 번 받은 결과를 다시 씁니다.

- **세션 열기:** 라이선스 확인(`client/authorize`)을 서버가 마지막으로 받아 준 뒤 5분 동안 다시 하지 않습니다. 서버가 401을 주면 바로 다시 확인합니다.
- **세션 목록:** 이 PC의 기록이 바뀔 때까지 같은 목록을 다시 씁니다.
- **보내기:** 새 세션 만들기와 업무 판별을 동시에 합니다. 업무 판별은 기록을 읽기만 하므로 다른 서버 요청 뒤에 줄 서지 않습니다.
- **Codex 시작 전:**
  - `codex login status` 결과를 10분 동안 다시 씁니다.
  - 되돌리기용 작업 폴더 백업은 폴더마다 공유 사본(`backups/.base`)에 하드 링크로 걸고, 바뀐 파일만 복사합니다.
- **측정** (서버 요청마다 0.15초 지연을 준 상태, `SNC_DEBUG_SERVER_DELAY=150`):

  | 동작 | 전 | 후 |
  |---|---|---|
  | 세션 열기 | 0.23초 (서버 1번) | 약 0.08초 (서버 0번) |
  | 명령 프롬프트 탭 다시 열기 | 0.25초 | 약 0.08초 |
  | 보내기 전 단계 | 0.39초 | 0.22초 |

- **진단용:**
  - 작업마다 시작 단계별 시간(`timing`)이 기록됩니다.
  - `SNC_DEBUG_SERVER_DELAY`는 측정용이며 평소에는 꺼져 있습니다.

### 테스트·문서

- 테스트:
  - `test/agent-browser.test.mjs`: 프로필 사본, 바뀐 것만 복사, 잠긴 쿠키, 동시 실행
  - `test/work-history-retention.test.mjs`: 라이선스 확인·세션 목록 재사용
  - `test/codex-engine.test.mjs`: 로그인 확인 재사용
  - `test/work-agent.test.mjs`: 공유 백업 사본, 단계별 시간
- 결과: 클라이언트 172개 통과
- 클라이언트 README 갱신

## 파일

snc-skills-client (12개)
- README.md, agent-browser.mjs, client-records.mjs, codex-engine.mjs, desktop.mjs, work-agent.mjs
- web/browser-view.mjs, web/console-view.mjs
- test/agent-browser.test.mjs, test/codex-engine.test.mjs, test/work-agent.test.mjs, test/work-history-retention.test.mjs

snc-skills-server
- offline/ 전체(런타임·검색 묶음 조각, parts.txt). d91a77e와 같습니다.

## 적용 방법

1. SNC Workspace를 완전히 끕니다.
2. 위 파일을 같은 경로로 덮어씁니다.
3. `start-with-client.cmd`로 다시 실행합니다.

## 확인하지 못한 것

- Windows와 회사 PC에서는 실행하지 않았습니다. 속도는 Linux PC에서 서버 지연을 흉내 내어 잰 값입니다.
- 실제 Edge로는 열어 보지 못했습니다(이 PC에 Edge 없음). 사본 복사는 가짜 Edge 프로필로 만든 테스트로 확인했습니다.
- Chrome 127부터의 앱 고정 쿠키 암호화가 Edge에도 적용돼 있으면, 사본에서 쿠키가 안 읽힐 수 있습니다.
- 업무 판별이 SNC 서버의 AI 모델로 넘어가는 요청(최대 25초)은 이번에 바꾸지 않았습니다.
