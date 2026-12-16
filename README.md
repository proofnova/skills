# skills — 이번 반영

이번 반영 내용은 네 가지입니다.
- **Codex 자동 구성:** 원클릭 실행(`start-with-client.cmd`/`.sh`)만으로 Codex가 앱 폴더의 `snc-skills-client/codex/<OS>`에 자동으로 구성됩니다. `SNC_CODEX_BIN` 설정이 필요 없습니다.
- **Git 이력:** Git 패널 맨 아래에 Commit 목록이 보입니다.
  - 스크롤하면 이전 Commit을 이어서 읽습니다.
  - Commit을 열면 작업자와 바뀐 파일이 보입니다.
  - 여기로 돌아가기, 되돌리기, 강제 Push를 할 수 있습니다.
- **전환 속도:** 프로젝트·직원·업무·명령 프롬프트와 세션을 오갈 때 로딩 화면 없이 바로 보입니다.
- **알림 정리:** Codex가 매번 내던 "Using legacy …" 알림을 화면에서 뺐습니다.

원본 커밋: snc-skills-client c6d7513..dd71c44 · snc-skills-server 1a49d60..f54deaa(offline 포함) · ai-data-bank 변경 없음(f1fd628)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워진 파일은 없습니다.

새로 생긴 파일:
- `snc-skills-client/codex.cmd` (Windows)
- `snc-skills-client/codex.sh` (Ubuntu)

## 바뀐 것

### Codex 자동 구성 (`snc-skills-server/start-local.mjs`, `codex-install.mjs`, `codex-engine.mjs`, `work-agent.mjs`)

- **원클릭 실행:** `start-with-client.cmd`(`.sh`)가 앱을 열기 전에 Codex를 준비합니다.
  - 처음 한 번, 클론의 오프라인 묶음(`snc-skills-server/offline/codex-0.178.0-*.tgz.00N`)에서 설치합니다. 네트워크 없이 약 2초 걸립니다.
  - 설치 위치는 `snc-skills-client/codex/<OS>`입니다(앱 폴더 기준 상대 경로).
  - 실패하면 알리고, 앱이 시작할 때 다시 시도합니다.
- **앱 시작 때:** 앱도 같은 자리를 확인하고, 없으면 설치합니다. 앱 데이터 폴더는 앱 폴더에 쓸 수 없을 때만 씁니다(Program Files 등).
- **설정 없이:** `SNC_CODEX_BIN`을 설정할 필요가 없습니다. 예전에 넣어 둔 값이 없는 파일을 가리키면 무시하고 앱의 Codex를 씁니다.
- **직접 실행:** 앱 폴더의 `codex.cmd`(Windows)·`codex.sh`(Ubuntu)로 그 PC의 Codex를 바로 실행합니다. 없으면 먼저 설치합니다.
  - 로그인: `codex.cmd login`. 앱은 그 계정과 설정으로 Codex를 실행합니다.
- **알림 정리:** Codex가 실행할 때마다 내던 "Using legacy `features` requirement …" 알림은 화면과 오류 메시지에 띄우지 않습니다. 이 PC의 Codex 계정이나 관리 정책에 예전 기능 키 이름이 있을 때 나오는 알림이라 작업과는 상관없습니다.

### Git 이력 (`file-changes.mjs`, `web/file-changes-view.mjs`, `web/console.css`, `web/theme.css`)

Git 패널 맨 아래에 현재 브랜치의 Commit이 최신 것부터 보입니다.

- **목록:** 메시지, 짧은 ID, 작성자, 시간이 보입니다. 맨 위 Commit에는 "현재", 아직 원격에 없는 Commit에는 "Push 전"이 붙습니다.
- **이어 읽기:** 40개씩 보여 주고, 목록을 끝까지 내리면 이전 Commit 40개를 이어서 읽습니다.
- **열기·닫기:** Commit 제목을 누르면 아래 내용이 펼쳐집니다.
  - 작성자(이름·이메일·시간). Commit한 사람이 다르면 그 사람도 보입니다.
  - 메시지 본문
  - 바뀐 파일: 추가·수정·삭제·이름 변경 표시, 파일마다 +/− 줄 수
  - 연 Commit은 화면이 새로 그려져도 열린 채로 남습니다.

Commit마다 아래 작업을 할 수 있고, 모두 그 줄에서 한 번 더 확인한 뒤 실행합니다. 그 사이 브랜치에 다른 Commit이 생겼으면 실행하지 않습니다.

| 작업 | 하는 일 |
|---|---|
| **여기로 돌아가기 → 변경 유지** | 그 Commit으로 돌아갑니다. 이후 Commit의 변경은 작업 폴더에 남습니다(`reset --mixed`). |
| **여기로 돌아가기 → 변경 버리기** | Commit하지 않은 변경까지 모두 지웁니다(`reset --hard`). 한 번 더 확인합니다. |
| **되돌리기** | 그 Commit을 거꾸로 적용한 새 Commit을 만듭니다(`revert`). 충돌하면 브랜치 관리에서 Continue나 Abort로 마칩니다. |
| **강제 Push** | 원격 브랜치를 이 브랜치로 덮어씁니다(`--force-with-lease`). 이 PC가 마지막으로 본 뒤 다른 사람이 올린 Commit이 있으면 멈춥니다. |

### 전환 속도 (`web/console-view.mjs`, `web/loading.mjs`, `web/app.js`)

- **원인:** 페이지를 옮길 때마다 요청 6개, 세션을 바꿀 때마다 3개를 다시 보내고, 끝날 때까지 로딩 화면이 덮었습니다.
- **수정:**
  - 한 번 연 세션(최근 30개)과 페이지별 세션 목록은 바로 보여 줍니다.
  - 세션, 목록, 연결, 모델, 파일 변경점, Git 이력은 뒤에서 조용히 다시 읽습니다. 바뀐 것이 있을 때만 다시 그립니다.

## 확인

- **테스트:** 클라이언트 188개, 서버 99개가 통과했습니다.
- **실제 앱에서 확인한 것:** 앱을 다시 시작해서 확인했습니다.
  - Codex 자동 설치: `codex` 폴더를 치운 뒤 앱을 켜자 `codex/linux-x64`에 0.178.0이 스스로 설치되었습니다.
  - Git 이력: Commit 55개짜리 임시 저장소로 아래를 모두 확인했습니다.
    - 처음 40개, 스크롤 후 55개 표시
    - "Push 전" 표시
    - 변경 유지·변경 버리기로 돌아가기
    - 되돌리기
    - 강제 Push
    - Commit 열기·닫기(새로고침 뒤에도 열린 상태 유지)
  - 화면·세션 전환: 로딩 화면이 뜨지 않았습니다(약 40~70ms).
  - 검색칸: "abc"와 한글 "스킬"이 정상으로 입력되었습니다.
- **확인하지 못한 것:** 실제 Windows PC에서는 실행해 보지 않았습니다.
