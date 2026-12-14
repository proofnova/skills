# skills

2026-12-07 18:20 「기존꺼 삭제하고 변경점 push」 이후 바뀐 파일을 모두 원래 경로 그대로 올립니다(파일마다 최신 내용). 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

반영점은 최근 것부터 적었습니다.

## 2026-12-14 13:10

| 반영점 | 파일 |
|---|---|
| 명령 프롬프트: 답변 중에도 입력 가능. 보낸 지시는 대기열에 쌓였다가 답변이 끝나면 순서대로 전송(수정·삭제 가능), Esc로 중지. 앱 재시작으로 끊긴 작업은 "중단됨"으로 표시하고, 끊긴 작업에 보낸 지시는 새 요청으로 처리. 대화 화면을 창 높이에 맞추고 수정 내역을 +/- 색 diff로 표시 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/app.js`, `snc-skills-client/work-agent.mjs` |
| Codex 엔진: 사용자가 쓴 말을 그대로 Codex에 전달하고 세션마다 한 Codex 스레드를 이어감. Codex의 메시지(전체)·추론 요약·명령·변경·계획·최종 답을 그대로 표시하고, 앞뒤에 붙던 자체 단계(성공 기준·시간 추정·검토·재요청)를 없앰. 작업 폴더가 있는 세션의 메시지는 모두 Codex로 감(`/대화`만 앱 자체 답변) | `snc-skills-client/work-agent.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/model-provider-view.mjs` |
| MCP & API: Nexus Repository 연결 형식. 주소와 계정만 넣으면 상태·저장소 목록·컴포넌트/자산 검색(continuationToken 페이지)·조회를 조회 전용으로 사용 | `snc-skills-client/integrations.mjs`, `snc-skills-client/integration-discovery.mjs`, `snc-skills-client/web/integrations-view.mjs`, `snc-skills-client/web/integrations.css` |
| 파일 지도·리소스 지도: Java·Kotlin·Go·C#·PHP·SQL·Vue 등과 Docker·compose·k8s·CI·Terraform까지 분석, .gitignore·워크트리 복사본·생성물 제외, 한도로 빠진 항목을 개수로 표시. 분석한 지도 요약을 작업 에이전트와 Codex에 전달 | `snc-skills-client/project_map_scan.py`, `snc-skills-client/project-maps.mjs`, `snc-skills-client/web/project-maps-view.mjs`, `snc-skills-client/desktop.mjs`, `ai-data-bank/scripts/project_map_scan.py` |
| 문서 | `snc-skills-client/README.md`, `snc-skills-client/.gitignore` |
| 테스트 | `snc-skills-client/test/codex-engine.test.mjs`, `snc-skills-client/test/integrations.test.mjs`, `snc-skills-client/test/work-agent.test.mjs`, `snc-skills-client/test/project-map-agent.test.mjs`, `snc-skills-client/test/project-map-scan.test.mjs` |

원본 커밋: snc-skills-client bda98ef..8a5fb97 · ai-data-bank 67d25d1..06c4b4a

## 2026-12-14 01:10

| 반영점 | 파일 |
|---|---|
| 로컬 검색을 OpenViking에서 SQLite(FTS5)로 교체: 별도 프로세스·Python·모델 없이 앱과 서버 안에서 색인·검색. 한글 2글자 조각과 영문·한글 경계 분리, 질문 덮음 재정렬, 동의어 사전, 문서별 예상 요청 | `snc-skills-client/search-index.mjs`, `snc-skills-client/local-search.mjs`, `snc-skills-client/synonyms.json`, `snc-skills-client/knowledge/expansions.json`, `snc-skills-client/desktop.mjs`, `snc-skills-client/web/app.js`, `snc-skills-server/scripts/local-index.mjs`, `snc-skills-server/server.mjs`, `ai-data-bank/scripts/bank.py` |
| 의미 검색: 다국어 임베딩(multilingual-e5-small, int8 ONNX)을 앱·서버 안에서 1스레드로 실행. 번들 문서 벡터는 미리 계산해 포함, 모델은 첫 검색 때 올리고 90초 유휴 시 해제. 상위 결과에 관련 문서 표시. 모델이 없으면 단어 검색만 사용 | `snc-skills-client/semantic.mjs`, `snc-skills-client/knowledge/vectors.json`, `snc-skills-client/knowledge/vectors.bin`, `snc-skills-client/scripts/install-model.mjs`, `snc-skills-client/scripts/embed-knowledge.mjs`, `snc-skills-client/package.json`, `snc-skills-client/package-lock.json`, `snc-skills-client/.gitignore` |
| 효율: 서버는 뱅크가 바뀐 때만 다시 스캔(30초마다 Python 실행하던 것 제거), 유휴 CPU 87%·메모리 46% 감소 | `snc-skills-server/scripts/local-index.mjs`, `snc-skills-server/server.mjs` |
| OpenViking 설치·런타임 제거(서버 setup·bootstrap·미러·오프라인 빌드, ai-data-bank 로컬 런타임 스크립트) | `snc-skills-server/setup-local.mjs`, `snc-skills-server/start-local.mjs`, `snc-skills-server/bootstrap.sh`, `snc-skills-server/bootstrap.ps1`, `snc-skills-server/scripts/mirrors.mjs`, `snc-skills-server/scripts/command.mjs`, `snc-skills-server/scripts/server.mjs`, `snc-skills-server/packaging/build-offline.sh`, `snc-skills-server/packaging/windows-launcher.nsi`, `snc-skills-server/prepare-ubuntu.sh`, `snc-skills-server/web/app.js`, `ai-data-bank/AGENTS.md`, `ai-data-bank/README.md` (삭제: `snc-skills-server/scripts/runtime.mjs`) |
| Codex 엔진 옵션·공통 코드 재사용·패치 적용 등 이전 미반영 변경 | `snc-skills-client/codex-engine.mjs`, `snc-skills-client/codex-instructions.md`, `snc-skills-client/code-reuse.mjs`, `snc-skills-client/patch-text.mjs`, `snc-skills-client/background.mjs`, `snc-skills-client/work-agent.mjs`, `snc-skills-client/model-provider.mjs`, `snc-skills-client/integrations.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/model-provider-view.mjs`, `snc-skills-client/web/work-command.mjs`, `snc-skills-server/scripts/local-command-console.mjs`, `snc-skills-server/scripts/quality-harness.mjs`, `snc-skills-server/web/console-view.mjs` |
| 패키징(설치 파일에 검색 모델과 플랫폼별 런타임 포함) | `snc-skills-client/packaging/build.sh`, `snc-skills-client/packaging/deb_from_zip.py`, `snc-skills-client/packaging/windows.nsi`, `snc-skills-client/packaging/snc-workspace-client` |
| 검색 평가 도구와 질문 세트 | `snc-skills-client/eval/search-eval.mjs`, `snc-skills-client/eval/queries-dev.json`, `snc-skills-client/eval/queries-holdout.json`, `snc-skills-client/eval/queries-holdout2.json` |
| 문서 | `snc-skills-client/README.md`, `snc-skills-server/README.md`, `snc-skills-server/package.json` |
| 테스트 | `snc-skills-client/test/*.test.mjs`, `snc-skills-server/test/*.test.mjs`, `ai-data-bank/scripts/test_knowledge_maps.py` |

덮어쓴 뒤 `snc-skills-client`에서 `npm ci`를 실행하세요(새 의존성 onnxruntime-node, @huggingface/tokenizers). 의미 검색을 쓰려면 이어서 `npm run model:install`을 실행합니다. 모델이 없어도 단어 검색은 동작합니다. 서버 `offline/` 런타임 묶음(Node·Python·Electron, 약 417MB, 조각 파일은 `parts.txt`의 SHA-256으로 확인)도 함께 넣었습니다(`snc-skills-server/offline/`). 새로 clone한 PC는 `bootstrap.sh`/`bootstrap.ps1`이 이 묶음을 풀어 씁니다.

원본 커밋: snc-skills-client 865d658..bda98ef · snc-skills-server de2199d..409e3ff · ai-data-bank 020b239..67d25d1

## 2026-12-09 12:20

| 반영점 | 파일 |
|---|---|
| 대화창 한글 깨짐 수정: 명령·스크립트 출력을 UTF-8로 읽고, 조각 사이에서 잘린 글자도 온전히 표시. Windows에서 UTF-8이 아닌 출력(CP949)은 그 코드 페이지로 읽고, 명령과 cmd 스크립트는 `chcp 65001`로, Python은 UTF-8로 출력 | `snc-skills-client/work-agent.mjs`, `snc-skills-server/scripts/server.mjs`, `snc-skills-server/scripts/knowledge-maps.mjs`, `snc-skills-server/scripts/runtime.mjs` |
| Git 원격 브랜치 Checkout 시 로컬 브랜치 이름 입력(원격 브랜치 이름이 기본값, 이미 있거나 쓸 수 없는 이름은 막음) | `snc-skills-client/file-changes.mjs`, `snc-skills-client/web/file-changes-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| Git 동기화 막힘 해소: 양쪽에 새 커밋이 있으면 Pull이 병합, 작성자 정보가 없으면 브랜치 창에서 입력받아 다시 실행, 충돌 표시를 지운 파일은 Continue가 등록, 미추적 파일이 있어도 Merge 가능, 자주 나는 Git 오류에 한글 설명, 병합 커밋에 브랜치 이름 표시 | `snc-skills-client/file-changes.mjs`, `snc-skills-client/web/file-changes-view.mjs` |
| 테스트 | `snc-skills-client/test/work-agent.test.mjs`, `snc-skills-client/test/file-changes.test.mjs` |

원본 커밋: snc-skills-client f323e35..865d658 · snc-skills-server cabee80..de2199d

## 2026-12-09 07:48

| 반영점 | 파일 |
|---|---|
| 업무 자동 식별 AI 보조: 규칙이 확실히 정하지 못한 요청만 이 PC의 AI 모델에 묻고(생각을 끈 chat 방식, 약 3–4초), 결과를 "자동 선택(AI 판단)"으로 표시. 목록에 없는 대상·요청에 이름이 없는 직원은 받지 않고, 실패하면 규칙의 선택을 사용. 처음 보는 요청 300개에서 85.7% → 98.3% | `snc-skills-server/src/command-router.mjs`, `snc-skills-server/scripts/local-command-console.mjs`, `snc-skills-server/scripts/local-provider.mjs`, `snc-skills-server/scripts/console-operations.mjs`, `snc-skills-server/client-records.mjs`, `snc-skills-server/server.mjs`, `snc-skills-client/client-records.mjs`, `snc-skills-client/model-provider.mjs`, `snc-skills-client/web/console-view.mjs` |
| 에이전트 작업도 세션 대상이 없으면 업무·직원·프로젝트를 식별해 그 업무의 단계·완료 기준을 함께 받음 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/work-command.mjs`, `snc-skills-client/work-agent.mjs` |
| 분석 업무 추가: 분석 직원·프로젝트와 스킬 5개, 매출·이탈·전환율·KPI·실험 결과 등 식별 용어 | `snc-skills-server/config/workflows.json`, `snc-skills-server/config/catalog.json`, `snc-skills-server/config/domains.json`, `snc-skills-server/scripts/organization-defaults.mjs`, `snc-skills-server/scripts/organization-store.mjs`, `snc-skills-client/knowledge/manifest.json`, `snc-skills-client/knowledge/skills/snc-analysis-*/SKILL.md` |
| 작업 규모 1–50: 요청을 보고 규모를 정하고(/규모 N, /단기, /장기) 규모별 한도·계획·검토·재시도를 다르게 둠. 작업이 커지면 규모를 올림 | `snc-skills-client/web/work-command.mjs`, `snc-skills-client/work-agent.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 작은 작업은 삭제·큰 제거가 없으면 검토 생략, 테스트 파일 실행과 부작용 없는 `node -e`·`python -c` 확인은 바로 실행. 슬래시 명령 목록 표시 | `snc-skills-client/work-agent.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css` |
| 품질 강화 검토를 전문가 관점으로 강화(수정 최대 4회), 개념 질문은 폴더 분석 없이 답변, "C:\work\app 폴더에서" 경로 표기 정리 | `snc-skills-server/scripts/quality-harness.mjs`, `snc-skills-server/web/console-view.mjs`, `snc-skills-client/web/file-proposals.mjs`, `snc-skills-client/web/model-provider-view.mjs` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/*.test.mjs`, `snc-skills-server/test/*.test.mjs`, `snc-skills-server/test/fixtures/command-routes.json` |

원본 커밋: snc-skills-client 38a0d53..f323e35 · snc-skills-server 2b43065..cabee80

## 2026-12-08 17:33

| 반영점 | 파일 |
|---|---|
| 답변의 스크립트는 바로 실행: `bash`·`powershell`·`cmd` 블록과 파일로 준 스크립트(저장 후)를 답변이 끝나면 작업 폴더에서 실행하고 출력·종료 코드를 대화에 표시. 읽기만 하는 스크립트는 바로, 파일을 쓰거나 지우거나 설치·다운로드하는 스크립트는 실행·이 세션에서 모두 허용·거부 버튼으로 허용 후, 시스템 명령은 실행하지 않음 | `snc-skills-client/work-agent.mjs`, `snc-skills-client/web/console-view.mjs` |
| 앱이 이 PC의 운영체제를 알려 Windows에서는 PowerShell 스크립트로 답하고 PowerShell로 실행 | `snc-skills-client/web/console-view.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/work-agent.test.mjs`, `snc-skills-server/test/client-quality.test.mjs` |

원본 커밋: snc-skills-client 93f754e..38a0d53 · snc-skills-server cb109ce..2b43065

## 2026-12-08 16:22

| 반영점 | 파일 |
|---|---|
| AI API 연결을 Codex provider 방식으로: 서버 과부하(5xx·408)·끊긴 연결·답변 전에 끊긴 스트림은 점점 길게 기다리며 다시 요청(Retry-After 우선), 거절된 요청(400·401·403·404)은 다시 보내지 않음. 문맥 한도 초과는 따로 알림. 서버가 받지 않는 선택 항목·temperature·max_tokens는 빼거나 바꿔 다시 보내고 기억. `<think>` 생각은 답변에서 제외 | `snc-skills-client/model-provider.mjs`, `snc-skills-server/scripts/local-provider.mjs` |
| 설정에 추론 강도(minimal~xhigh) 추가, 에이전트·대화마다 프롬프트 캐시 키 | `snc-skills-client/web/model-provider-view.mjs`, `snc-skills-client/client-records.mjs`, `snc-skills-server/web/console-view.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 작업 에이전트: Codex 패치 형식(여러 파일 추가·수정·이동·삭제를 한 번에, 하나라도 안 맞으면 변경 없음), 한 파일 여러 곳 수정, 수정 결과에 바뀐 줄 번호 표시, 문맥 한도를 넘으면 앞 단계를 줄여 이어 감 | `snc-skills-client/work-agent.mjs` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/`, `snc-skills-server/test/provider-resilience.test.mjs` |

원본 커밋: snc-skills-client 5f52321..93f754e · snc-skills-server fc7ba0b..cb109ce

## 2026-12-08 14:40

| 반영점 | 파일 |
|---|---|
| 브라우저 지시는 버튼 없이 바로 실행: 「쿠팡에서 노트북 찾아줘」「위키백과에서 서울 검색해서 첫 문단 알려줘」처럼 사이트에서 검색·찾기를 지시하면(주소를 모르는 사이트도) 바로 브라우저 작업. 파일·코드·로그 찾기는 제외 | `snc-skills-client/web/browser-command.mjs`, `snc-skills-client/web/console-view.mjs` |
| 답변에 담긴 브라우저 단계(한 줄 블록 포함)는 답변이 끝나면 바로 실행, 방법만 물은 경우만 ▶ 버튼. 모델에도 앱이 바로 실행한다고 안내 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/file-proposals.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 위키백과 바로 검색, 주소를 모르는 사이트 작업은 빈 브라우저나 새 브라우저에서 시작(사이트마다 브라우저 하나) | `snc-skills-client/web/browser-command.mjs`, `snc-skills-client/web/browser-view.mjs` |
| 버튼 없는 페이지를 읽을 때 4초 만에 「브라우저 탭 연결을 확인하세요」로 실패하던 문제 수정(4초는 연결에만, 명령마다 20초) | `snc-skills-client/agent-browser.mjs` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/browser-command.test.mjs` |

원본 커밋: snc-skills-client b4dbd3d..5f52321 · snc-skills-server c8b4242..fc7ba0b

## 2026-12-08 14:00

| 반영점 | 파일 |
|---|---|
| 지시한 파일 생성·수정·삭제는 바로 실행: 「a.txt 삭제해줘」「파일 추가 경로: 내용」은 보내는 즉시 작업 폴더에 반영, 만들기·수정·삭제를 지시한 답변의 파일도 답변이 끝나면 저장·삭제(묻기만 한 답변은 버튼으로 저장). `/대화` 요청이 전송되지 않던 문제 수정 | `snc-skills-client/web/console-view.mjs` |
| 브라우저는 사이트마다 하나: 그 사이트를 연 브라우저가 있으면 재사용, 없으면 빈 브라우저, 그것도 없으면 새 브라우저. 다른 사이트를 보던 브라우저는 가져다 쓰지 않아 사이트 3곳이면 브라우저 3개(여러 사이트 지시·브라우저 작업 모두 같은 규칙) | `snc-skills-client/web/browser-view.mjs`, `snc-skills-client/web/console-view.mjs` |
| 문서 | `snc-skills-client/README.md` |

원본 커밋: snc-skills-client 8f95ded..b4dbd3d

## 2026-12-08 13:31

| 반영점 | 파일 |
|---|---|
| 고른 작업 폴더를 질문에도 반영: 폴더 버튼으로 고르면 답변 요청마다 폴더 경로와 파일 목록(의존성·빌드 결과·Git 내부·비밀 파일 제외, 최대 400개)이 함께 가고, 「이 폴더/프로젝트 설명해줘」에는 README·package.json 같은 주요 파일도 첨부. 서버는 자기 폴더 대신 그 폴더로 답하고 서버 폴더는 읽지 않음 | `snc-skills-client/file-changes.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/file-proposals.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 명령에 적은 절대 경로 인식(Windows `C:\…`, `C:/…`, `\\서버\공유\…`, 따옴표 경로, 따옴표 없이 공백이 있는 경로, 뒤에 붙은 조사 제외): 그 경로의 폴더가 세션 작업 폴더가 되고 명령은 작업 폴더 기준 경로로 진행. 드라이브 최상위·서로 다른 드라이브는 이유를 보여 주고 거부 | `snc-skills-client/file-changes.mjs`, `snc-skills-client/web/file-proposals.mjs`, `snc-skills-client/web/console-view.mjs` |
| 빠른 답변: 파일을 붙이거나 이름을 적은 짧은 질문도 빠른 답변, 이 PC AI API 모드에서도 「빠른 답변」 단계로 표시 | `snc-skills-server/scripts/local-command-console.mjs`, `snc-skills-client/client-records.mjs` |
| Windows 시작 스크립트: 런타임이 이미 설치된 뒤의 시작 경로에서도 프록시 설정과 이 PC 주소(127.0.0.1·localhost·::1) 예외 적용 | `snc-skills-server/bootstrap.ps1`, `snc-skills-server/bootstrap.sh` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/`, `snc-skills-server/test/` |

원본 커밋: snc-skills-client 53f5632..8f95ded · snc-skills-server 984c009..c8b4242

## 2026-12-08 12:38

| 반영점 | 파일 |
|---|---|
| 브라우저 연결: 회사 프록시(`HTTP_PROXY`, `NODE_USE_ENV_PROXY=1`)가 있어도 이 PC 주소(127.0.0.1·localhost·::1)는 프록시를 거치지 않음(`NO_PROXY`에 자동 추가). 프록시가 작업 브라우저 연결을 가로채 전혀 연결되지 않던 문제 수정 | `snc-skills-client/browser-endpoint.mjs`, `snc-skills-client/desktop.mjs`, `snc-skills-server/setup-local.mjs`, `snc-skills-server/bootstrap.ps1`, `snc-skills-server/bootstrap.sh` |
| 프록시 환경에서도 사내 인증서 신뢰를 모델 연결에 적용(인증서 오류 수정) | `snc-skills-client/desktop.mjs`, `snc-skills-server/scripts/local-provider.mjs` |
| 작업 브라우저: Chrome·Edge·Playwright Chromium이 없거나 회사 정책으로 막히면 앱 내장 브라우저로 열기, 시작 대기 20초, 브라우저별 실패 이유 표시, 한 번 성공한 브라우저 우선. 접힌 브라우저 작업 화면에도 에이전트가 연 브라우저 수 표시 | `snc-skills-client/agent-browser.mjs`, `snc-skills-client/work-browser/`, `snc-skills-client/web/browser-view.mjs` |
| 간단한 업무 빠르게(업무·직원·프로젝트 공통): 짧은 질문·확인은 검토 단계 없이 모델 한 번으로 답변(예: 업무 단계 25초, 직원 담당 28초, 프로젝트 담당자 35초). `/빠르게`·`/꼼꼼히`로 직접 선택. 몇 줄 추가뿐인 작은 에이전트 변경은 추가 검토 생략 | `snc-skills-server/scripts/quality-harness.mjs`, `snc-skills-server/scripts/local-command-console.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/work-agent.mjs` |
| 새 세션 파일 삭제: 마지막 작업 폴더를 기억해 앱 재시작 후 새 세션도 그 폴더로 시작, 폴더 없이 파일 삭제를 요청하면 에이전트가 폴더를 묻고 처리, 삭제 제안은 「삭제 실행」 버튼 | `snc-skills-client/file-changes.mjs`, `snc-skills-client/web/work-command.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css` |
| 설치 패키지: `.deb`에 빠졌던 `model-provider.mjs`·`command-history.mjs`와 `work-browser` 포함, 중복 항목 정리 | `snc-skills-client/packaging/build.sh`, `snc-skills-client/packaging/deb_from_zip.py` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/`, `snc-skills-server/test/` |

원본 커밋: snc-skills-client af58058..53f5632 · snc-skills-server 6e4bce8..984c009

## 2026-12-08 06:05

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

## 2026-12-07 21:04

| 반영점 | 파일 |
|---|---|
| 여러 사이트 한 번에: "네이버, 다음 켜두고 네이버는 test1, 다음은 test2 검색해줘" → 사이트별 검색·브라우저·캡처. "다음"은 다음은/다음에서처럼 쓸 때 Daum | `snc-skills-client/web/browser-command.mjs`, `snc-skills-client/web/browser-view.mjs`, `snc-skills-client/web/console-view.mjs` |
| 실행 중 스크롤 자유롭게(단계 상자 스크롤 위치 유지) | `snc-skills-client/web/console-view.mjs` |
| JSON 내용은 구조대로(표·항목) 표시, 원본 JSON은 접어 둠 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 파일 저장 보완: 코드 위 줄의 파일 이름 인식, 지시의 파일 경로 사용, 모든 코드 박스 "다른 이름으로 저장", 폴더가 없으면 저장 시 폴더 선택 | `snc-skills-client/web/file-proposals.mjs`, `snc-skills-client/web/console-view.mjs` |
| AI 도구: 답변의 ` ```browser ` 블록을 ▶로 실행, 모델에게 작업 폴더·브라우저 도구 사용법 안내 | `snc-skills-client/web/console-view.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 한 세션이 작업 중이어도 다른 세션을 열어 동시에 작업(세션별 요청 처리, 뒤 세션도 계속 진행) | `snc-skills-client/client-records.mjs`, `snc-skills-server/client-records.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 테스트 | `snc-skills-client/test/browser-command.test.mjs`, `snc-skills-client/test/file-proposals.test.mjs`, `snc-skills-client/test/stale-running-turn.test.mjs`, `snc-skills-server/test/console.test.mjs` |

원본 커밋: snc-skills-client 6c922fd, f822326, 4ba23e5 · snc-skills-server 3bd5d78, 19a1027

## 2026-12-07 20:13

| 반영점 | 파일 |
|---|---|
| 진행 단계마다 접기/펼치기, 진행 중 단계는 제목처럼 반짝이는 그라데이션, 단계 안 내용은 마크다운(표·인용·체크리스트 등)으로 표시 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 코드 박스 한 번에 복사, 경로가 붙은 코드 박스는 💾로 바로 저장(삭제 블록은 🗑) | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 프롬프트에서 세션별 작업 폴더 선택, 세션 제목·세션 목록에 폴더 표시, Git 및 파일 변경점이 세션 폴더를 따라감 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/file-changes-view.mjs`, `snc-skills-client/file-changes.mjs` |
| 파일 추가·수정·삭제: "a.txt 삭제해줘" 같은 말로 삭제, 모델의 ` ```delete path=… ` 제안, "a.txt 수정해줘" 시 파일 자동 첨부 | `snc-skills-client/web/file-proposals.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 브라우저 테스트: 실제 모델 답변(생각 과정·다른 필드 이름) 해석, 단계당 대기 시간 단축, "로그인 페이지 테스트해줘" 같은 지시 인식 | `snc-skills-client/browser-agent.mjs`, `snc-skills-client/model-provider.mjs`, `snc-skills-client/web/browser-command.mjs` |
| 관리자 기능 제한 해제 (start-with-client로 실행하는 개인용 로컬 실행) | `snc-skills-server/server.mjs`, `snc-skills-server/start-local.mjs` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/browser-command.test.mjs`, `snc-skills-client/test/file-proposals.test.mjs`, `snc-skills-server/test/client-policy.test.mjs` |

원본 커밋: snc-skills-client 99e1f73 ~ a69ebf5 · snc-skills-server f0fb036, a9019e2

## 2026-12-07 19:35

| 반영점 | 파일 |
|---|---|
| 브라우저 작업·테스트를 모델이 한 단계씩 직접 진행 ("브라우저에서 …", "E2E 테스트 해줘", "주소 들어가서 ○○ 클릭하고 확인해줘"). `wire_api` chat·responses 모두 동작, 중지 가능, 통과/실패·요약·화면 캡처·단계 기록 | `snc-skills-client/browser-agent.mjs`, `snc-skills-client/agent-browser.mjs`, `snc-skills-client/desktop.mjs`, `snc-skills-client/web/browser-command.mjs`, `snc-skills-client/web/browser-view.mjs`, `snc-skills-client/web/console-view.mjs` |
| 진행 화면: 현재 단계를 반짝이는 제목으로, 전체 계획을 처음부터 세로로 한 번에 표시, 단계별 내용이 쌓이는 접기/펼치기 "진행 내용" (클라이언트 모드 포함) | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 답변의 마크다운 표를 실제 표로 표시 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 파일 저장·수정: "파일 추가/변경/삭제 경로: 내용" 명령과 모델 답변의 ` ```js path=… ` 코드 블록을 작업 폴더(Git 및 파일 변경점에서 선택)에 저장. 확인 후 바뀐 파일은 덮어쓰지 않음 | `snc-skills-client/file-changes.mjs`, `snc-skills-client/web/file-proposals.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 앱을 닫아 남은 "진행 중" 요청이 다른 세션의 보내기를 막던 문제 | `snc-skills-client/client-records.mjs` |
| 설치 패키지·문서 | `snc-skills-client/package.json`, `snc-skills-client/packaging/build.sh`, `snc-skills-client/packaging/deb_from_zip.py`, `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/browser-command.test.mjs`, `snc-skills-client/test/file-proposals.test.mjs`, `snc-skills-client/test/stale-running-turn.test.mjs` |

원본 커밋: snc-skills-client 8a8ec2c, e6fbfb8 · snc-skills-server af4b60b

## 2026-12-07 19:00

| 반영점 | 파일 |
|---|---|
| 명령 프롬프트에서 브라우저 열기·검색 ("네이버에 테스트라고 검색해줘", "네이버 열어줘", "주소 열어줘") — 결과 화면 캡처를 대화 창에 표시 | `snc-skills-client/web/browser-command.mjs`, `snc-skills-client/web/browser-view.mjs`, `snc-skills-client/web/console-view.mjs` |
| 브라우저 탭에 "브라우저 1" 대신 페이지 제목 표시 | `snc-skills-client/web/browser-view.mjs` |
| 답변 준비 중에는 단계 흐름(요구사항 정리 › 답변 작성 › 검토 › 보완)과 한 줄 미리보기만 표시 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| Playwright E2E 자동 연결 ("E2E 브라우저 열어줘" 또는 E2E·브라우저 테스트 지시 시 작업 브라우저 자동 실행, `SNC_BROWSER_CDP` 없이 연결), "E2E 연결" 버튼 제거 | `snc-skills-client/browser-endpoint.mjs`, `snc-skills-client/playwright-fixture.mjs`, `snc-skills-client/agent-browser.mjs`, `snc-skills-client/desktop.mjs`, `snc-skills-client/web/browser-view.mjs` |
| 설치 패키지·문서 | `snc-skills-client/package.json`, `snc-skills-client/packaging/build.sh`, `snc-skills-client/packaging/deb_from_zip.py`, `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/browser-command.test.mjs` |

원본 커밋: snc-skills-client 7909750, 6d20483

## 2026-12-07 18:20

| 반영점 | 파일 |
|---|---|
| 명령 프롬프트: 보낸 명령을 입력창에서 지우고, 답변 대기 표시("답변 작성 중")를 밝은 테마에서 잘 보이게 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/theme.css` |

원본 커밋: snc-skills-client e51de02

