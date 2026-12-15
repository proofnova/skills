# skills — 이번 반영

이번 반영 내용은 세 가지입니다.
- Git 변경점 목록 속도 개선
- 3D 지식 지도 속도 개선
- MR/PR 만들기 화면 정리(초안 체크 제거, 변경점 표시)

원본 커밋: snc-skills-client 1d9e155..c48728f · snc-skills-server 52d3c59..2277fb2(offline 포함) · ai-data-bank 06c4b4a(변경 없음)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워지거나 새로 생긴 파일은 없습니다.

## 바뀐 것

### Git 변경점 목록 속도 (`file-changes.mjs`)

이 목록은 탭 이동과 버튼마다 다시 읽습니다. 전에는 바뀌지 않은 파일까지 매번 통째로 읽어, 큰 파일이 많은 저장소에서 앱 전체가 느렸습니다.

- **새 방식:** Git이 마지막 Commit과 다르다고 보는 파일만 읽어 비교합니다(`git diff --name-only HEAD`). 줄바꿈(CRLF/LF) 확인도 그 파일만 합니다. 비교 규칙은 같습니다.
- **측정:**
  - 2.6GB 오프라인 묶음이 있는 `snc-skills-server`: 새로고침 3.6초 → 0.1초
  - 파일 1만 개 저장소: 0.9초 → 0.08초
- **고친 문제:** 바뀌지 않은 파일을 1만 개 제한에 세지 않습니다. 큰 저장소에서 새 파일이 목록에서 빠지던 문제가 없어졌습니다.
- **달라지는 점:** Git의 assume-unchanged·skip-worktree로 표시한 파일은 Git처럼 변경점에 나오지 않습니다.

### 3D 지식 지도 속도 (`snc-skills-server/src/graph3d.mjs`, `web/graph3d.js` 서버·클라이언트 둘 다)

- **전:** 가만히 둬도 매 프레임 다시 그려, 지식 뱅크를 열어 두면 CPU 코어 하나의 약 40%를 썼습니다.
- **후:** 돌리기·확대·선택·자동 회전·창 크기 변경·글꼴 로드처럼 화면이 바뀔 때만 그립니다. 가만히 있을 때 3초에 쓰는 시간이 약 1.1초에서 약 5ms로 줄었습니다.
- **번들:** `web/graph3d.js`는 `src/graph3d.mjs`를 esbuild로 다시 만든 것으로, 서버와 클라이언트 파일이 같습니다.

### MR/PR 만들기 화면 (`review-requests.mjs`, `web/file-changes-view.mjs`)

- 초안(Draft) 체크를 뺐습니다.
- 만들기 전에 대상 브랜치에 없는 변경을 보여 줍니다(사이트와 같은 `대상...HEAD` 기준).
  - Commit 수, 파일 수, 늘어나고 줄어든 줄 수
  - 파일별 추가·수정·삭제와 줄 수. 파일을 누르면 바뀐 줄이 펼쳐집니다(파일당 256KB까지).
- 대상 브랜치를 바꾸면 다시 읽습니다.

### 스타일·테스트·문서

- 스타일: `web/console.css`, `web/theme.css`
- 테스트: `test/file-changes.test.mjs`(파일 1만 개 넘는 저장소), `test/review-requests.test.mjs`(변경점·파일 diff)
- 테스트 결과: 클라이언트 158개, 서버 98개가 통과합니다.
- 클라이언트 README도 갱신했습니다.

## 파일

snc-skills-client (9개)
- README.md, file-changes.mjs, review-requests.mjs
- web/console.css, web/file-changes-view.mjs, web/graph3d.js, web/theme.css
- test/file-changes.test.mjs, test/review-requests.test.mjs

snc-skills-server
- src/graph3d.mjs, web/graph3d.js
- offline/ 전체(런타임·검색 묶음 조각, parts.txt). 2277fb2와 같습니다.

## 적용 방법

1. SNC Workspace를 완전히 끕니다.
2. 위 파일을 같은 경로로 덮어씁니다.
3. `start-with-client.cmd`로 다시 실행합니다.

## 확인하지 못한 것

- Windows와 회사 PC에서는 재지 않았습니다. 수치는 이 Linux PC에서 잰 것입니다.
- 다른 탭은 원래 0.15초 안팎이라 손대지 않았습니다.
- 지식 뱅크를 처음 열 때 지도를 만드는 약 0.45초는 그대로입니다.
