# skills — 이번 반영

이번 반영 내용은 네 가지입니다.
- 이미 만든 결과를 다시 써서 속도 개선
- Edge를 먼저 쓰는 작업 브라우저
- 토큰 없는 PR/MR
- MR 변경점 보기

원본 커밋: snc-skills-client c48728f..3156476 · snc-skills-server 2277fb2..d91a77e(offline 포함) · ai-data-bank 06c4b4a(변경 없음)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워지거나 새로 생긴 파일은 없습니다.

## 바뀐 것

### 속도: 이미 만든 결과 다시 쓰기

| 항목 | 전 | 후 |
|---|---|---|
| 프로젝트·직원·업무·명령 프롬프트 탭 이동 | 약 0.15초 | 약 0.07초 |
| 지식 뱅크 다시 열기 | 약 0.4초 | 약 0.07초 |
| 탭 18번 이동하는 동안 앱 내부 작업량 | 816ms | 258ms |

- **Git** (`file-changes.mjs`, `review-requests.mjs`)
  - 새로고침마다 Git 프로그램을 8번쯤 실행하던 것을 `git status --porcelain=v2` 한 번으로 줄였습니다. 변경 파일, 새 파일, 브랜치, 앞섬/뒤처짐, Stash 수를 한꺼번에 읽습니다.
  - Git이 오래돼(`--show-stash`는 2.35, `status --no-renames`는 2.18부터) 이 방식이 안 되면 예전처럼 하나씩 읽습니다.
  - 저장소 스위치는 저장소마다 Git을 한 번만 실행합니다.
  - PR/MR 버튼 표시는 그 저장소의 `.git/config`가 바뀔 때까지 다시 씁니다.
- **기록** (`client-records.mjs`)
  - 이 PC의 기록 검색 색인은 기록이 바뀔 때만 다시 만듭니다(전에는 요청마다).
  - SNC 서버 요청마다 하던 전체 기록(약 1.8MB) 깊은 복사를 없애고, 바뀐 부분만 비교합니다.
- **3D 지식 지도** (`web/app.js`, 서버 `src/graph3d.mjs`와 서버·클라이언트 `web/graph3d.js`)
  - 화면을 옮겨도 지도를 버리지 않고 멈춰서 보관합니다.
  - 같은 지도 데이터·범위·테마로 돌아오면 그대로 다시 붙입니다.

### 작업 브라우저: Edge 먼저 (`agent-browser.mjs`)

- **순서:** 설치된 Edge → Chrome → (둘 다 없을 때만) Playwright Chromium → 앱 내장 브라우저.
- **옮기는 설정:** 이 컴퓨터 Edge(없으면 Chrome)에서 마지막으로 쓴 프로필의 언어(`--lang`, `--accept-lang`), 글꼴, 기본 확대 비율, 사이트 권한 기본값을 새 프로필에 옮깁니다.
- **옮기지 않는 것:** 로그인, 쿠키, 비밀번호, 방문 기록, 확장 프로그램.
- 프록시, 인증서, 회사 정책은 설치된 Edge/Chrome이 이 컴퓨터 설정을 그대로 씁니다.

### PR/MR: 토큰 없이 (`review-requests.mjs`, `file-changes.mjs`, `web/file-changes-view.mjs`, `desktop.mjs`)

- **토큰:** 받지도 보관하지도 않습니다. 예전 버전이 저장한 토큰은 지웁니다.
- **인증:** 이 PC 사용자의 Git 로그인(`git credential fill`: Git Credential Manager 등)을 씁니다. 그다음은 `GH_TOKEN`·`GITHUB_TOKEN`·`GITLAB_TOKEN`, 로그인된 `gh`·`glab`입니다.
  - 로그인 창은 띄우지 않습니다.
  - 그 사이트에만 보내고, 화면이나 앱 파일에 남기지 않습니다.
- **로그인 정보가 없을 때(SSH 포함):**
  - GitLab: Push하면서 MR을 만듭니다(`git push -o merge_request.create …`).
  - GitHub: Push한 뒤 사이트의 PR 만들기 화면을 제목·설명을 채워서 엽니다.
- **알 수 없는 주소:** GitHub/GitLab 종류만 한 번 고릅니다.

### MR 변경점 보기 (`review-requests.mjs`, `web/file-changes-view.mjs`)

- **어디서:** MR 만들기 화면과, 열린 MR 카드의 **변경점** 버튼.
  - 카드는 이 PC에 받아 둔 원격 브랜치로 계산하므로 로그인이 필요 없습니다.
- **모양:** 상자 없이 줄로 보이고, ›로 목록과 파일을 열고 닫습니다.
- **보기 방식:** 파일 내용은 Git 패널과 같은 비교 화면입니다. 제목 줄 오른쪽 아이콘 하나로 **변경점만 ↔ 전체 파일**을 바꿉니다.
- 초안 체크는 이전 반영에서 뺐습니다.

### 스타일·테스트·문서

- 스타일: `web/console.css`, `web/theme.css`
- 테스트:
  - `test/file-changes.test.mjs`: 빠른 Git 읽기와 예전 방식이 같은 파일을 찾는지
  - `test/agent-browser.test.mjs`: Edge 우선, 설정 옮기기
  - `test/review-requests.test.mjs`: OS 로그인, SSH, Push 옵션, MR 변경점
  - `test/work-history-retention.test.mjs`: 색인 재사용
- 결과: 클라이언트 167개, 서버 98개 통과
- 클라이언트 README 갱신

## 파일

snc-skills-client (15개)
- README.md, agent-browser.mjs, client-records.mjs, desktop.mjs, file-changes.mjs, review-requests.mjs
- web/app.js, web/console.css, web/file-changes-view.mjs, web/graph3d.js, web/theme.css
- test/agent-browser.test.mjs, test/file-changes.test.mjs, test/review-requests.test.mjs, test/work-history-retention.test.mjs

snc-skills-server
- src/graph3d.mjs, web/graph3d.js
- offline/ 전체(런타임·검색 묶음 조각, parts.txt). d91a77e와 같습니다.

## 적용 방법

1. SNC Workspace를 완전히 끕니다.
2. 위 파일을 같은 경로로 덮어씁니다.
3. `start-with-client.cmd`로 다시 실행합니다.

## 확인하지 못한 것

- Windows와 회사 PC에서는 실행하지 않았습니다. 수치는 Linux PC에서 잰 것입니다.
- Edge/Chrome 설정 옮기기는 이 PC에 둘 다 없어 테스트로만 확인했습니다.
- 실제 GitHub·GitLab 서버로는 보내 보지 않았습니다. 가짜 서버와 테스트로 확인했습니다.
