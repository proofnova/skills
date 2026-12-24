# skills — 변경된 파일만 (changed 브랜치)

원본 커밋: snc-skills-client c0e3abb..a3a83ff (2026-12-24) · snc-skills-server e87098f · ai-data-bank c64ec55 (변경 없음)

## 이 브랜치

- **전체 소스 반영(client c0e3abb) 뒤로 바뀐 파일만 들어 있습니다.** 회사 PC의 기존 폴더(예: `C:\SNC\snc-skills-client`)에 같은 경로로 덮어쓰고 앱을 다시 시작하세요.
- 바뀐 파일(`snc-skills-client`, 27개):
  - 엔진·작업: `work-agent.mjs`, `codex-engine.mjs`, `claude-engine.mjs`(새 파일), `claude-version.json`(새 파일), `model-provider.mjs`, `desktop.mjs`
  - 지식 블로그: `knowledge-blog.mjs`, `knowledge-blog-service.mjs`, `blog-reader.mjs`, `blog-recipes.mjs`
  - 화면: `web/console-view.mjs`, `web/console.css`, `web/model-provider-view.mjs`, `web/knowledge-blog-view.mjs`, `web/blog-progress.mjs`
  - 설정·패키징: `.gitignore`, `package.json`, `packaging/build.sh`, `packaging/deb_from_zip.py`, `README.md`
  - 시험: `scripts/regression-app.mjs`, `scripts/fake-knowledge-blog.mjs`, `test/claude-engine.test.mjs`(새 파일), `test/codex-engine.test.mjs`, `test/knowledge-blog.test.mjs`, `test/model-provider.test.mjs`, `test/work-agent.test.mjs`
- 서버와 ai-data-bank는 바뀐 것이 없습니다.

## 바뀐 내용 (12-23 ~ 12-24)

- **지식 지도 블로그 중복 방지·정리 (12-24)**
  - 목록에서 못 읽은 글을 "블로그에 없음"으로 보고 다시 올려 중복 글이 쌓이던 문제를 고쳤습니다.
  - **올린 글의 주소를 남깁니다:** 앱이 올린 글, Codex가 올린 글(올리기 폴더의 `posted.json`), 비교 때 찾은 글의 주소를 게시판마다 `knowledge-blog/posted.json`에 기록합니다.
  - **올리기 전에 확인합니다:** 목록에 안 보이는 글은 기록한 주소로 열어 보고, 없으면 게시판 검색으로 제목을 찾습니다. 같은 `[SNC id=…]` 글이 있으면 올리지 않습니다. 검색 방법은 Codex가 화면 규격을 익힐 때 함께 익힙니다(`searchUrl`, 또는 `searchInput`·`searchButton`).
  - **중복은 1개만 남기고 지웁니다:** 남길 글은 마지막에 바뀐 글 → 기록한 주소의 글 → 먼저 올린 글 순서로 고릅니다. "블로그와 비교"는 중복 수만 보여 주고, "블로그에 올리기" 때 지웁니다.
    - 학습한 삭제 방법이 있으면 앱이 지웁니다. 지우기 전에 그 글에 같은 `[SNC id=…]` 줄이 있는지 확인하고, 없으면 지우지 않습니다.
    - 삭제 방법이 없으면 지울 글·남길 글 주소를 붙여 Codex에 맡기고, Codex가 삭제 방법을 저장합니다.
  - 시험: 사내 블로그 같은 가짜 블로그(iframe 목록, 확인 창이 뜨는 삭제 단추)에서 기록한 주소로 1개·검색으로 1개 찾아 다시 안 올림, 중복 2개 삭제(원래 글 남김), 다시 비교하면 중복 0.
- **지식 지도 블로그 비교 고침 (블로그마다 다른 조회 방법)**
  - 올렸는데도 비교하면 전부 "블로그에 없음"으로 나오던 문제를 고쳤습니다. 앱은 평범한 링크만 따라가서, 목록·본문이 iframe이거나 글이 `javascript:goView('123')` 같은 스크립트로만 열리는 사내 블로그의 글을 하나도 읽지 못했습니다.
  - Codex가 익히는 화면 규격에 그 블로그의 조회 방법을 함께 남깁니다: 목록·글 iframe, 글 번호를 뽑아 글 주소 만들기, 스크립트 다음 단추, 페이지 주소 규칙. 주소가 없는 글은 목록에서 눌러 엽니다. 본문 선택자가 빗나가도 `[SNC id=…]` 줄이 있는 부분을 본문으로 읽습니다.
  - 앱이 올린 글을 못 찾으면 "블로그에 없음"만 띄우지 않고, 이유를 붙여 Codex가 조회 방법을 다시 익힌 뒤 앱이 이어서 비교합니다.
  - 편집기가 바꾼 공백·줄바꿈·마크다운 기호·목록 번호 차이는 같은 글로 봅니다.
  - 시험: 사내 블로그 같은 가짜 블로그(iframe, goView, 스크립트 다음 단추, HTML 본문)에서 앱의 글 317개를 못 찾음 → 조회 방법 다시 익힘 → 같음 317.
- **Claude Code를 작업 엔진으로 (설정 › AI API 연동 › 작업 엔진)**
  - Codex처럼 늘 앱의 게이트웨이를 거쳐 이 AI API(내부 모델)로 실행합니다. 이 PC의 Claude 로그인·키는 쓰지 않습니다.
  - 명령 승인 카드, 앱 도구, 대화 이어 가기, 되돌리기, 429 바로 팝업, 세션 진단 모두 Codex와 같습니다.
  - Claude Code 실행 파일은 라이선스상 저장소에 넣지 않습니다. 처음 쓸 때 고정 버전 2.1.357을 npm 저장소(`SNC_MIRROR_NPM`이 있으면 사내 미러)에서 받아 SHA-512로 확인한 뒤 설치합니다. 인터넷이 없는 PC는 운영자가 `snc-skills-server/offline/claude-code-2.1.357-win32-x64.tgz`를 넣어 두면 됩니다.
  - Windows에서는 Git for Windows의 Git Bash를 씁니다.
- **429는 다시 보내지 않고 바로 "다시 이어서 하기"**: 작업이 바로 멈추고 팝업이 뜹니다.
- **리바인드 이력이 쌓입니다**: 이어서 하기를 여러 번 해도 처음 요청부터의 단계가 팝업 목록에 모두 나옵니다.
- **과거 단계로 되돌아가 다시 하기**: 단계를 고르면 그 단계부터 바뀐 파일을 그 직전 내용으로 되돌리고, 새 대화가 그 단계 전까지의 이력만 가지고 다시 합니다.
- **세션 진단**(세션 이름 옆 벌레 단추): 작업마다 상태·오류, 대화 이어짐, 대화 기록 파일, 429 횟수, 찾은 문제를 보여 주고 파일로 저장합니다.

## 확인

- 클라이언트 단위 시험 263개, 앱 회귀 시험 45개가 모두 통과했습니다(Linux, CPU·메모리 제한). Claude Code는 실제 2.1.357로 앱 안에서 확인했습니다.
- **확인하지 못한 것:** 실제 사내 블로그·메신저, 실제 GLM 서버, 실제 Windows PC
