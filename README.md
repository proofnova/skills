# skills — 이번 반영

명령 프롬프트의 모든 요청을 Codex로 처리하고, SNC 엔진(앱 채팅 엔진·SNC 브라우저 에이전트·SNC 작업 루프·연결 플래너)을 삭제합니다.

원본 커밋: snc-skills-client bbce3b1..541f4f6 · snc-skills-server 52d3c59(변경 없음, offline 포함) · ai-data-bank 06c4b4a(변경 없음)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰고, **아래 "지울 파일"을 직접 지우세요**.

## 바뀐 것

- **모든 요청이 Codex로**(`web/console-view.mjs`, `work-agent.mjs`): `/모니터링 …`을 뺀 모든 메시지가 세션의 Codex 대화로 갑니다.
  - `@연결`(Nexus·MCP·API), 첨부 파일·이미지·스킬, `/대화`, 파일 명령, 브라우저 지시가 모두 포함됩니다.
  - 첨부 파일·이미지는 작업 동안 저장해 Codex에 경로를 알리고, 이미지는 `--image`로 함께 보냅니다.
- **연결 호출을 Codex가 직접**(`integrations.mjs`, `integration-discovery.mjs`): 자동 연결(Nexus·OpenAPI·Elasticsearch·MCP)은 Codex가 먼저 작업 목록을 받은 뒤, 고른 작업과 인자로 호출합니다. 앱 모델이 대신 정하던 SNC 플래너는 없앴습니다.
- **브라우저를 Codex가 직접**(`work-agent.mjs`, `mouse-swarm.mjs`):
  - Codex가 `browser_open`·`browser_read`·`browser_act`로 작업 브라우저를 조작합니다.
  - 멀티 커서는 에이전트마다 자기 탭의 브라우저 도구만 가진 별도 Codex 실행입니다.
- **SNC 엔진 삭제**:
  - SNC 작업 루프·검토·성공 기준·예상 시간 모델 호출을 지웠습니다. Codex를 실행할 수 없으면 다른 엔진으로 넘어가지 않고 이유와 함께 실패합니다.
  - 앱 모델 채팅과 업무 판별 질문(`client-records.mjs`)을 지웠습니다. 업무 판별은 서버 규칙만 씁니다.
  - `model-provider.mjs`의 send·step·agent·review·route·plan을 지웠습니다.
- 테스트: 지운 기능의 테스트는 삭제하고, E2E·로컬 서버·명령 승인·연결·멀티 커서 테스트는 Codex 경로로 옮겼습니다. 클라이언트 테스트 136개가 통과합니다.

## 지울 파일 (이번에 삭제됨)

`snc-skills-client` 안에서 다음 파일을 지우세요.

- browser-agent.mjs
- code-reuse.mjs
- web/browser-command.mjs
- test/browser-command.test.mjs
- test/client-quality-steps.test.mjs
- test/code-reuse.test.mjs
- test/stale-running-turn.test.mjs

## 파일

snc-skills-client (21개)
- README.md, client-records.mjs, desktop.mjs, integration-discovery.mjs, integrations.mjs, model-provider.mjs, mouse-swarm.mjs, package.json, work-agent.mjs
- web/console-view.mjs, web/loading.mjs
- packaging/build.sh, packaging/deb_from_zip.py
- test/agent-browser-e2e.test.mjs, test/client-route.test.mjs, test/codex-engine.test.mjs, test/integrations.test.mjs, test/model-provider.test.mjs, test/mouse-swarm.test.mjs, test/project-map-agent.test.mjs, test/work-agent.test.mjs

snc-skills-server
- offline/ 전체(런타임·검색 묶음 조각, parts.txt). 52d3c59와 같습니다.

## 적용 방법

1. SNC Workspace를 완전히 끕니다.
2. 위 파일을 같은 경로로 덮어쓰고, "지울 파일"을 지웁니다.
3. `start-with-client.cmd`로 다시 실행합니다.

확인하지 못한 것: Windows에서는 실행하지 않았습니다(Linux에서 실제 Codex로 Nexus 조회와 멀티 커서를 확인했습니다). 서버의 예전 채팅 엔진(`scripts/local-command-console.mjs`)은 그대로 있지만, 앱은 더 이상 이 엔진을 호출하지 않습니다.
