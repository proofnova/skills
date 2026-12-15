# skills — 이번 반영

브라우저 작업을 앱 안 작업 브라우저에서만 실행하고, 멀티 커서 화면에 커서를 표시하고, 모델 선택 위치를 고정합니다.

원본 커밋: snc-skills-client ee32aa4..bbce3b1 · snc-skills-server 52d3c59(변경 없음, offline 포함) · ai-data-bank 06c4b4a(변경 없음)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영(d5ab5df, 전체 묶음)을 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워진 파일은 없습니다.

## 바뀐 것

- **모델 선택 위치 고정** (`web/console.css`): 작업 중 ■ 중지 버튼이 나타나도, 대기열이 떠도 모델 선택이 같은 자리에 있습니다.
- **멀티 커서 화면에 커서 표시** (`mouse-swarm.mjs`, `agent-browser.mjs`, `web/console-view.mjs`, `web/console.css`): 에이전트별 화면 위에 그 에이전트의 커서(색·이름)를 마지막으로 조작한 자리에 크게 그립니다.
- **앱 내장 브라우저에서도 멀티 커서** (`agent-browser.mjs`, `work-browser/main.cjs`): Chrome·Edge를 쓸 수 없는 PC에서 쓰는 앱 내장 브라우저에서도 에이전트마다 숨은 페이지가 열리고 닫힙니다. 전에는 탭이 열리지 않았습니다.
- **브라우저 작업은 앱 안에서만** (`work-agent.mjs`, `e2e-modules/*`)
  - 시스템 브라우저를 여는 명령(`start`, `xdg-open`, `open`, `explorer`, `Start-Process`, `python -m webbrowser`, `chrome`/`msedge` 실행)은 실행하지 않고, 주소는 작업 브라우저에서 엽니다. Playwright `codegen`·`--ui`·`--debug`도 막습니다.
  - 프로젝트의 Playwright(Node ESM·CommonJS, Python 동기·비동기)가 브라우저를 띄우려 하면 작업 브라우저에 연결됩니다. 작업 브라우저가 없으면 다른 브라우저를 띄우지 않고 실패합니다.
  - Codex·작업 에이전트에게 앱 밖 브라우저, Selenium, Puppeteer를 쓰지 않도록 지시합니다.
- **설치판 포장 목록 보완** (`package.json`, `packaging/build.sh`, `packaging/deb_from_zip.py`): 빠져 있던 `mouse-swarm.mjs`, `codex-engine.mjs`, `codex-instructions.md`, `patch-text.mjs`, `background.mjs`, `code-reuse.mjs`를 넣었습니다.
- 테스트: `test/work-browser-only.test.mjs`, `test/packaging-files.test.mjs` 추가, `test/mouse-swarm.test.mjs` 보완. 클라이언트 테스트 190개 통과.

## 파일

snc-skills-client (17개)
- README.md, agent-browser.mjs, mouse-swarm.mjs, package.json, work-agent.mjs, work-browser/main.cjs
- e2e-modules/register.mjs, e2e-modules/resolve-hooks.mjs, e2e-modules/work-browser-only.cjs (새 파일), e2e-modules/python/sitecustomize.py (새 파일)
- web/console-view.mjs, web/console.css
- packaging/build.sh, packaging/deb_from_zip.py
- test/mouse-swarm.test.mjs, test/packaging-files.test.mjs (새 파일), test/work-browser-only.test.mjs (새 파일)

snc-skills-server
- offline/ 전체 (런타임·검색 묶음 조각, parts.txt). 52d3c59와 같습니다.

## 적용 방법

1. SNC Workspace를 완전히 끕니다.
2. 위 파일을 같은 경로로 덮어씁니다.
3. `start-with-client.cmd`로 다시 실행합니다.

확인하지 못한 것: Windows에서의 시스템 브라우저 명령 판별과 앱 내장 브라우저 탭 동작은 Linux에서만 확인했습니다.
