# skills — 이번 반영

이번 반영 내용은 세 가지입니다.
- 로딩 화면을 처리 시간에 맞춰 표시
- 변경점에 로그 파일 표시
- 로컬·원격 브랜치 검색

원본 커밋: snc-skills-client 42ebcb2..dbeace3 · snc-skills-server 52d3c59(변경 없음, offline 포함) · ai-data-bank 06c4b4a(변경 없음)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워진 파일은 없습니다.

## 바뀐 것

### 로딩 (`web/loading.mjs`, `web/app.js`, `web/console-view.mjs`, `web/style.css`)

처리하는 동안은 덮개가 화면을 바로 막고, 0.15초가 넘으면 로딩 아이콘이 보입니다. 다음 경우에 덮습니다.

- **첫 실행:** 첫 화면이 데이터와 함께 그려질 때까지
- **메뉴·탭·세션 이동, 버튼:** 그 뒤 시작된 요청이 모두 끝나고 화면이 다시 그려질 때까지. 이미 본 화면도 덮습니다.
- **명령 프롬프트에서 Codex로 보내기:** 세션 만들기, 업무 판별, Codex 시작이 끝날 때까지. 그 뒤 진행은 대화에 표시됩니다.

진행 확인 같은 뒤에서 하는 요청에는 덮개가 나타나지 않습니다. 한 번에 최대 60초까지만 막습니다.

### 변경점의 로그 파일 (`file-changes.mjs`, `web/file-changes-view.mjs`)

- **대상:** `*.log`, `.log.1` 같은 파일과 `log`·`logs` 폴더 안의 파일입니다. `.gitignore`로 빠져 있어도 "로그 · 크기" 표시와 함께 보입니다.
- **무시된 다른 폴더:** `node_modules` 같은 무시된 폴더는 들여다보지 않습니다. 로그는 최대 200개까지 보입니다.
- **512KB가 넘는 로그:**
  - 크기로 비교합니다.
  - 열면 마지막 256KB를 줄 단위로, 맨 아래까지 스크롤해 보여 줍니다.
  - 삭제·폐기 버튼이 없습니다.

### 브랜치 검색 (`web/file-changes-view.mjs`)

- **위치:** 브랜치 관리 창의 로컬·원격 목록 위에 각각 검색 칸이 있습니다.
- **찾는 방식:**
  - 입력한 단어가 모두 들어간 이름만 보입니다. 대소문자와 순서는 상관없습니다.
  - 제목에 "찾은 수 / 전체"가 보입니다.
- **검색어 유지:** 창이 다시 그려져도 검색어가 남고, Esc로 지웁니다.

### 스타일과 테스트

- 스타일: `web/console.css`, `web/theme.css`
- 테스트: `test/loading.test.mjs`, `test/file-changes.test.mjs`. 클라이언트 테스트 149개가 통과합니다.

## 파일

snc-skills-client (11개)
- README.md, file-changes.mjs
- web/app.js, web/console-view.mjs, web/console.css, web/file-changes-view.mjs, web/loading.mjs, web/style.css, web/theme.css
- test/file-changes.test.mjs, test/loading.test.mjs

snc-skills-server
- offline/ 전체(런타임·검색 묶음 조각, parts.txt). 52d3c59와 같습니다.

## 적용 방법

1. SNC Workspace를 완전히 끕니다.
2. 위 파일을 같은 경로로 덮어씁니다.
3. `start-with-client.cmd`로 다시 실행합니다.

확인하지 못한 것: Windows에서는 실행하지 않았습니다. Linux 앱에서 모든 응답을 0.7초씩 늦춰 느린 서버를 흉내 내어 확인했습니다.
