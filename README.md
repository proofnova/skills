# skills — 이번 반영

작업 폴더 아래에 Git 저장소가 여러 개 있을 때, 목록에서 저장소 하나를 골라 그 저장소의 상태를 볼 수 있게 했습니다. 목록은 스위치 형태로 나옵니다.

원본 커밋: snc-skills-client 74a3725..96c23fb · snc-skills-server 52d3c59(변경 없음, offline 포함) · ai-data-bank 06c4b4a(변경 없음)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워진 파일은 없습니다.

## 바뀐 것

명령 프롬프트 아래 "Git 및 파일 변경점"이 바뀌었습니다(`file-changes.mjs`, `web/file-changes-view.mjs`, `web/console.css`, `web/theme.css`).

**찾는 범위**
- 작업 폴더 아래 3단계 깊이까지 `.git`이 있는 폴더를 찾습니다.
- `node_modules`·빌드 폴더·숨김 폴더·링크는 보지 않으며, 최대 30개까지 찾습니다.

**저장소 스위치**
- 찾은 저장소마다 스위치가 하나씩 나오고, 이름·브랜치·변경 수가 표시됩니다.
- 하나를 고르면 그 저장소의 변경 파일, 브랜치 관리, 커밋이 그 저장소 기준으로 바뀝니다. 커밋은 고른 저장소에만 들어갑니다.
- 작업 폴더 자체가 저장소가 아니면 "폴더 전체"(세션 시작 기준 비교)도 고를 수 있습니다.
- 저장소가 하나뿐이면 스위치 없이 지금과 같습니다.

**처음 보여 주는 저장소와 기억**
- 작업 폴더 자체가 저장소면 그 저장소를, 아니면 변경이 있는 첫 저장소를 보여 줍니다.
- 고른 저장소는 세션마다 기억하며, 앱을 다시 켜도 유지됩니다.

**테스트**
- `test/file-changes.test.mjs`에 여러 저장소 테스트를 추가했습니다. 목록 표시, 저장소 선택, 고른 저장소에만 커밋, 선택 유지, 잘못된 경로 거부를 확인합니다.
- 클라이언트 테스트 141개가 통과합니다.

## 파일

snc-skills-client (6개)
- README.md, file-changes.mjs
- web/file-changes-view.mjs, web/console.css, web/theme.css
- test/file-changes.test.mjs

snc-skills-server
- offline/ 전체(런타임·검색 묶음 조각, parts.txt). 52d3c59와 같습니다.

## 적용 방법

1. SNC Workspace를 완전히 끕니다.
2. 위 파일을 같은 경로로 덮어씁니다.
3. `start-with-client.cmd`로 다시 실행합니다.

확인하지 못한 것: Windows에서는 실행하지 않았습니다. Linux 앱에서는 저장소 4개가 있는 폴더로 확인했습니다.
