# skills — 이번 반영

이번 반영 내용은 다음과 같습니다.
- 브랜치 창 위에도 로딩 화면 표시
- Stash 화면 새로 만들기
- Pull·Push 버튼 항상 표시
- PR(GitHub) / MR(GitLab)
- 무시(.gitignore) 등록
- 명령 프롬프트 ↑↓ 명령 이력
- 왼쪽 메뉴에서 명령 프롬프트 위치 변경

원본 커밋: snc-skills-client dbeace3..1d9e155 · snc-skills-server 52d3c59(변경 없음, offline 포함) · ai-data-bank 06c4b4a(변경 없음)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워진 파일은 없습니다. 새 파일은 `review-requests.mjs`, `web/prompt-history.mjs`와 테스트 두 개입니다.

## 바뀐 것

### 로딩 (`web/loading.mjs`, `web/style.css`)

로딩 화면을 화면 맨 위층(popover)에 띄웁니다. 브랜치 관리 창이 열린 상태에서 작업해도 로딩 화면이 그 창 위를 덮습니다.

### Git 패널 위쪽 버튼 (`file-changes.mjs`, `web/file-changes-view.mjs`)

순서는 브랜치 · Pull · Push · Stash · PR/MR · 무시 · Commit · 새로고침입니다.

- **Pull·Push:**
  - Git 저장소에서는 항상 보입니다. 할 일이 있을 때만 숫자가 붙습니다(Pull은 주황색).
  - 원격에 아직 없는 브랜치는 Push를 누르면 origin(원격이 하나뿐이면 그 원격)에 같은 이름으로 올리고 연결합니다.
- **Stash:**
  - 버튼에 보관 수가 보입니다. 이름(선택)과 "새 파일 포함"(기본 켬)으로 **지금 변경 보관**을 누릅니다.
  - 보관한 것은 카드(이름·브랜치·시간)로 보입니다. 누르면 들어 있는 파일이 펼쳐집니다.
  - 카드마다 **꺼내기 / 적용 / 삭제**가 있고, 삭제는 한 번 더 묻습니다.
  - 저장소를 바꾸면 그 저장소의 목록으로 바뀝니다. 브랜치 창 안에 있던 예전 Stash는 뺐습니다.
- **PR / MR** (`review-requests.mjs`):
  - 원격 주소가 GitHub(github.com, Enterprise)이면 PR, GitLab(gitlab.com, 자체 설치)이면 MR입니다. 이름으로 알 수 없는 주소는 토큰을 저장할 때 종류를 고릅니다.
  - 토큰은 다음 순서로 찾습니다: 앱에 저장한 토큰(OS 키 저장소로 암호화) → `GH_TOKEN`·`GITHUB_TOKEN`·`GITLAB_TOKEN` → 로그인된 `gh`·`glab`. 토큰은 그 사이트에만 보내고 화면으로 돌려주지 않습니다.
  - 패널에서 열린 목록을 봅니다. 누르면 시스템 브라우저에서 열리고, 이 저장소 사이트의 링크만 엽니다.
  - 이 브랜치의 PR/MR을 만듭니다. 대상 브랜치, 제목·설명(Commit으로 미리 채움), 초안 여부를 고릅니다. 원격에 없는 Commit은 먼저 Push합니다.
  - 토큰이 없으면 **브라우저에서 만들기**로 사이트의 만들기 화면을 엽니다.
- **무시:**
  - 입력칸과 **등록** 버튼만 있습니다. 적은 패턴(예: `*.tmp`, `dist/`)이 저장소 맨 위 `.gitignore`에 들어가고, 맞는 새 파일은 변경점에서 빠집니다.
  - Git이 이미 추적 중인 파일은 빠지지 않으며, 그런 파일이 있으면 그 수를 알려 줍니다.

### 명령 프롬프트 (`web/console-view.mjs`, `web/prompt-history.mjs`, `web/index.html`)

- **명령 이력:**
  - 입력창 첫 줄에서 ↑를 누르면 전에 보낸 지시가 최근 것부터 나옵니다.
  - ↓는 다음 것으로 가고, 가장 최근 것을 지나면 쓰던 글로 돌아옵니다.
  - 여러 줄 지시 안에서는 ↑↓가 줄을 옮깁니다.
  - 이 PC에 최근 200개를 모든 세션 공통으로 보관합니다.
- **메뉴 순서:** 왼쪽 메뉴가 Workspace · 프로젝트 · 직원 · 업무 · **명령 프롬프트** · skills · … 순서가 됩니다.

### 그 밖

- `desktop.mjs`: PR/MR 토큰 암호화, 링크를 시스템 브라우저로 열기, 새 화면 모듈 제공
- 설치 목록: `package.json`, `packaging/build.sh`, `packaging/deb_from_zip.py`에 `review-requests.mjs` 추가
- 스타일: `web/console.css`, `web/theme.css`
- README와 테스트 갱신. 클라이언트 테스트 157개가 통과합니다.

## 파일

snc-skills-client (18개)
- README.md, desktop.mjs, file-changes.mjs, review-requests.mjs, package.json
- packaging/build.sh, packaging/deb_from_zip.py
- web/console-view.mjs, web/console.css, web/file-changes-view.mjs, web/index.html, web/loading.mjs, web/prompt-history.mjs, web/style.css, web/theme.css
- test/file-changes.test.mjs, test/prompt-history.test.mjs, test/review-requests.test.mjs

snc-skills-server
- offline/ 전체(런타임·검색 묶음 조각, parts.txt). 52d3c59와 같습니다.

## 적용 방법

1. SNC Workspace를 완전히 끕니다.
2. 위 파일을 같은 경로로 덮어씁니다.
3. `start-with-client.cmd`로 다시 실행합니다.

## 확인하지 못한 것

- Windows에서는 실행하지 않았고, Linux 앱에서 확인했습니다.
- MR은 이 PC에 띄운 가짜 GitLab 서버로 앱에서 만들어 봤습니다. GitHub PR은 실제 서버에 보내지 않고 자동 테스트로만 확인했습니다.
