# skills — 이번 반영

이번 반영에서 바뀐 것은 다섯 가지입니다.
- Git 패널 정리
- 로딩 규칙
- Codex의 PDF 양식 연동
- 명령 프롬프트의 화면별 태그
- 새로고침 아이콘

원본 커밋: snc-skills-client 96c23fb..42ebcb2 · snc-skills-server 52d3c59(변경 없음, offline 포함) · ai-data-bank 06c4b4a(변경 없음)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워진 파일은 없습니다.

## 바뀐 것

### Git 패널 (`file-changes.mjs`, `web/file-changes-view.mjs`, `web/console.css`, `web/theme.css`)

- **Commit 표기:** 한글 "커밋"을 모두 "Commit"으로 바꿨습니다. "변경 전체 커밋" 버튼은 "Commit"입니다.
- **Pull/Push 버튼:**
  - 원격에 새 Commit이 있으면 Pull 버튼과 그 수를, Push하지 않은 Commit이 있으면 Push 버튼과 그 수를 보여 줍니다.
  - 누르면 그 브랜치의 upstream으로 바로 실행합니다.
  - 저장소마다 최대 3분에 한 번 뒤에서 fetch합니다. 이때 로그인 창은 띄우지 않습니다.
- **삭제·폐기 버튼:**
  - 변경 목록 각 줄의 오른쪽 끝에 있습니다. 추가된 파일은 "삭제", 변경된 파일은 "폐기"(마지막 Commit 상태로 되돌림)입니다.
  - 누르면 한 번 더 확인합니다.
  - 목록을 읽은 뒤 파일이 다시 바뀌었으면 처리하지 않습니다.
  - 삭제된 파일을 되살리는 버튼은 없습니다.
- **변경점만 / 전체 파일:**
  - 기본은 바뀐 줄과 앞뒤 3줄만 보여 줍니다.
  - 나머지는 "같은 줄 N개 · 펼치기"로 접힙니다.
- **이미지:** PNG·JPG·GIF·WebP·SVG 등(8MB까지)은 이전·이후 그림을 나란히 보여 줍니다.
- **목록 높이:** 최대 높이를 10배(2,350px)로 늘렸고, 내용이 짧으면 내용 높이에 맞춥니다.
- **화면 구성:**
  - 작업 폴더 선택 버튼을 뺐습니다. 폴더는 명령 프롬프트의 폴더 버튼으로 고릅니다.
  - 헤더와 상태 칩 디자인을 정리했습니다.
  - 새로고침·뒤로·앞으로 버튼을 선 아이콘으로 바꿨습니다(`web/browser-view.mjs` 포함).

### 로딩 (`web/loading.mjs`)

- 버튼을 누른 처리는 매번 로딩을 띄웁니다.
- 메뉴·탭 이동은 처음 읽는 화면만 로딩을 띄우고, 이미 본 화면은 바로 보여 준 뒤 뒤에서 새로 읽습니다.
- 한 번에 최대 60초까지만 화면을 막습니다.

### PDF 양식과 Codex (`pdf-report.mjs`, `desktop.mjs`, `work-agent.mjs`)

- **원인:** 앱의 PDF 저장 버튼은 원래 정상이었습니다. Codex에게 PDF를 요청하면 Codex가 자체 PDF 스킬로 만들어 양식이 빠졌습니다.
- **save_pdf 도구:** Codex에 `save_pdf` 도구를 넣었습니다. 설정 → PDF 양식에서 고른 양식으로 작업 폴더에 저장합니다(기본 `reports/<제목>.pdf`).
- **지시 추가:** Codex에게 PDF를 직접 만들지 말라고 지시했습니다.
- **이전 대화:** 업데이트 전에 시작된 대화에는 바뀐 규칙을 다음 요청 때 한 번 함께 보냅니다.
- **답변 표시:** Codex 답변의 `:codex-file-citation{…}` 표시는 파일 경로로 보여 줍니다.

### 명령 프롬프트 태그 (`web/app.js`, `web/console-view.mjs`)

- **프로젝트·직원·업무 화면:**
  - 각 화면의 종류만 태그로 붙습니다. 고른 대상이 없으면 첫 번째 대상이 붙습니다.
  - 태그를 뗄 수 없습니다.
- **명령 프롬프트 화면:**
  - 다른 화면의 태그를 가져오지 않습니다.
  - 모든 세션을 보여 줍니다. 나머지 화면은 각 대상의 세션만 보여 줍니다.

### 테스트

- loading, pdf-report, work-agent, file-changes 테스트를 추가하고 보완했습니다.
- 클라이언트 테스트 148개가 통과합니다.

## 파일

snc-skills-client (17개)
- README.md, desktop.mjs, file-changes.mjs, pdf-report.mjs, work-agent.mjs
- web/app.js, web/browser-view.mjs, web/console-view.mjs, web/console.css, web/file-changes-view.mjs, web/loading.mjs, web/theme.css
- test/codex-engine.test.mjs, test/file-changes.test.mjs, test/loading.test.mjs, test/pdf-report.test.mjs, test/work-agent.test.mjs

snc-skills-server
- offline/ 전체(런타임·검색 묶음 조각, parts.txt). 52d3c59와 같습니다.

## 적용 방법

1. SNC Workspace를 완전히 끕니다.
2. 위 파일을 같은 경로로 덮어씁니다.
3. `start-with-client.cmd`로 다시 실행합니다.

## 확인하지 못한 것

- Windows에서는 실행하지 않았습니다.
- "폐기" 버튼은 테스트로만 확인했습니다.
- 브라우저 화면의 아이콘은 브라우저를 열지 않아 화면으로 보지 못했습니다.
