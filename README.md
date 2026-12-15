# skills

이번 반영에서 바뀐 파일만 담았습니다. 원래 경로 그대로이며, 오프라인 설치용 아티팩트(`snc-skills-server/offline/`)는 매번 함께 넣습니다.

원본 커밋: snc-skills-client 023d16f → ee32aa4, snc-skills-server 28a32c9 → 52d3c59 (ai-data-bank 06c4b4a는 변경 없음)

## 적용 방법

받은 파일을 기존 작업 폴더의 같은 경로에 덮어씁니다(`mouse-swarm.mjs`, `test/mouse-swarm.test.mjs`는 새 파일). 앱이 켜져 있으면 완전히 끄고 `snc-skills-server\start-with-client.cmd`(Linux는 `start-with-client.sh`)로 다시 실행합니다.

## 주요 변경

- **cmd 창 없이 실행**: 첫 설치·압축 풀기는 창에 보이고, 앱이 열리면 cmd 창이 닫힙니다. 서버와 앱은 창 없이 돌고 SNC Workspace를 끄면 서버도 함께 꺼집니다. 이미 실행 중이면 열린 창을 앞으로 가져옵니다. 실행 기록: `%APPDATA%\SNC Workspace Client Local\logs\start-local.log`. 창에 출력을 계속 보려면 `SNC_FOREGROUND=1`.
- **마우스 스웜(멀티 커서 에이전트)**: Codex 도구 `browser_swarm`(작업 에이전트는 `swarm`)으로 독립 작업 2~4개를 브라우저 에이전트가 동시에 합니다. 에이전트마다 작업 브라우저 창과 이름·색 커서를 받고, 명령 프롬프트에 에이전트별 실시간 화면이 격자로 나옵니다.
- **Desktop Agent 단계 적용**: 브라우저 에이전트는 범위 안에서 화면을 다시 읽으며 조작하고, "통과"는 화면에 있는 근거 문구로만 인정하며, 연속 실패 시 다른 방법으로 복구하고 4번이면 멈춥니다.
- **명령 프롬프트**: 보낸 요청이 바로 대화에 보이고(업무 판별은 그 아래에서 진행), 준비·작업 중 지시는 "대기 1…"로 보였다가 끝나면 같은 Codex 대화로 이어집니다. 새 세션은 바로 목록에 나타나고, 답 아래에 "Codex 대화 이어서/새 대화"를 표시합니다.

## 바뀐 파일

| 파일 | 변경 |
|---|---|
| `snc-skills-server/setup-local.mjs`, `start-local.mjs` | 창 없이 실행, 앱 종료 시 서버 종료, 재실행 시 기존 창 |
| `snc-skills-server/README.md` | 설명 |
| `snc-skills-client/mouse-swarm.mjs`(새 파일) | 멀티 커서 스웜 |
| `snc-skills-client/agent-browser.mjs`, `agent-browser-pointer.mjs` | 에이전트별 창·커서, 동시 조작, 화면 캡처 |
| `snc-skills-client/browser-agent.mjs` | 근거 검증·실패 복구, 에이전트별 동시 실행 |
| `snc-skills-client/work-agent.mjs` | `browser_swarm`·`swarm`, Codex 대화 이어짐 기록 |
| `snc-skills-client/web/console-view.mjs`, `web/console.css` | 스웜 화면 격자, 즉시 표시, 준비 중 대기열, 새 세션 바로 표시 |
| `snc-skills-client/test/*.test.mjs` | 위 기능 테스트 |
| `snc-skills-client/README.md` | 설명 |
| `snc-skills-server/offline/*` | 오프라인 실행 환경과 검색 묶음(변경 없음, 매번 포함) |
