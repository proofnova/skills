# skills

최근 변경된 파일만 원래 경로 그대로 올립니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

| 반영점 | 파일 |
|---|---|
| 에이전트·목표: 작업 폴더에서 파일 읽기·쓰기·수정·삭제, 명령·테스트·E2E·브라우저 실행을 끝날 때까지 반복. 명령 승인(실행/이 세션 모두 허용/거부), 작업 중 추가 지시, 이 작업 되돌리기, AGENTS.md·CLAUDE.md 읽기, 실행 기록 보존 | `snc-skills-client/work-agent.mjs`, `snc-skills-client/web/work-command.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/desktop.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 목표는 `/목표 …` 명령으로만 등록. 입력창 위 목표 목록(🚀 진행 중 · 🔔 승인 필요 · 💤 대기 · 🎉 달성 · 🌧️ 미달성, ✕로 종료), 여러 목표 대기열, 달성하면 자동으로 닫힘. 처리 방식 선택 박스 삭제 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/work-command.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 파일을 바꾼 작업은 마칠 때 프로젝트 테스트(`npm test`)를 다시 실행해 통과해야 완료, 변경 검토(기존 검사·테스트·동작을 지우면 다시 보완), 모델의 빈 응답은 더 기다려 다시 요청. E2E는 제공 중인 폴더 주소를 baseURL로 써서 `page.goto('/index.html')`처럼 상대 경로로 열기 | `snc-skills-client/work-agent.mjs`, `snc-skills-client/e2e-modules/snc-e2e/index.js` |
| Playwright를 공통 필수로: 앱 패키지에 포함, 일반 `@playwright/test` 테스트(ESM·CommonJS)도 브라우저 내려받기 없이 작업 브라우저에서 실행, `npx playwright test` 지원. 필수 공통 업무에 「Playwright E2E 검증」 스킬 추가 | `snc-skills-client/e2e-modules/`, `snc-skills-client/package.json`, `snc-skills-client/package-lock.json`, `snc-skills-client/packaging/build.sh`, `snc-skills-client/packaging/deb_from_zip.py`, `snc-skills-client/knowledge/`, `snc-skills-server/config/catalog.json`, `snc-skills-server/config/workflows.json`, `ai-data-bank/registry/`, `ai-data-bank/graph/graph.json`, `ai-data-bank/inventory.json` |
| Git 패널: 파일별 추가·수정·삭제 표시와 +/− 줄 수, 합계, 커밋(작성자 설정이 없으면 한 번 입력) | `snc-skills-client/file-changes.mjs`, `snc-skills-client/web/file-changes-view.mjs` |
| 업무·직원·프로젝트 답변: 대상의 단계·스킬 기준은 요청에 해당할 때만 적용(관계없는 Nexus 항목 등은 '해당 없음'), 에이전트에게 대상의 단계·배정·완료 기준 전달 | `snc-skills-server/scripts/quality-harness.mjs`, `snc-skills-server/scripts/local-command-console.mjs`, `snc-skills-server/web/console-view.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/work-command.mjs` |
| 느린 모델: 응답이 멈췄을 때만 시간 초과(첫 글자 전 10분 허용), 모든 단계 스트리밍, 모델 전용 연결(5분 헤더 제한 없음), 다시 쓰기 10분 한도, 연결 오류 원인 기록 | `snc-skills-client/model-provider.mjs`, `snc-skills-client/client-records.mjs`, `snc-skills-client/desktop.mjs`, `snc-skills-server/scripts/local-provider.mjs`, `snc-skills-server/scripts/local-command-console.mjs`, `snc-skills-server/scripts/quality-harness.mjs` |
| 시스템 저장소에 직접 추가한 서버 인증서 신뢰(curl과 같게) | `snc-skills-client/desktop.mjs`, `snc-skills-server/scripts/local-provider.mjs` |
| 브라우저: 실제 사이트 검색 → 결과 열기, 새 탭 읽기, 설계·문서 요청은 브라우저 작업으로 보내지 않음 | `snc-skills-client/browser-agent.mjs`, `snc-skills-client/agent-browser.mjs`, `snc-skills-client/web/browser-command.mjs`, `snc-skills-client/web/file-proposals.mjs` |
| 업무 등록 검색: 모든 단어가 맞는 항목만, 이름이 맞는 항목 먼저 | `snc-skills-client/web/app.js`, `snc-skills-server/web/app.js` |
| 업무·직원·프로젝트는 원격 서버로 동기화하지 않음(이 컴퓨터가 아닌 OpenViking에는 공개 지식·스킬만) | `ai-data-bank/scripts/bank.py`, `ai-data-bank/AGENTS.md`, `ai-data-bank/README.md` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/`, `snc-skills-server/test/`, `ai-data-bank/tests/test_bank.py` |

원본 커밋: snc-skills-client a3efd06..af58058 · snc-skills-server d08fdaf..6e4bce8 · ai-data-bank 414867d, 23969ed
