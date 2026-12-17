# skills — 이번 반영

이번 반영 내용은 다섯 가지입니다.
- **화면 테마·아이콘·글꼴 (설정 › 화면):** 고르면 바로 모든 화면에 적용됩니다. 글꼴은 앱 안에 들어 있어 어느 PC에서나 같게 고를 수 있습니다.
- **긴 세션:** 처음에는 최근 20턴만 읽고, 위로 올리면 20턴씩 이어 읽습니다.
- **Git 속도:** 저장소가 여러 개인 폴더에서 보이는 저장소만 먼저 읽고, 나머지는 고를 때 읽어 남겨 둡니다.
- **명령 프롬프트에서 대상·스킬 선택:** 명령 프롬프트 화면에서만 `@`와 `+` 메뉴로 업무·직원·프로젝트를 고를 수 있고, `@`로 스킬도 고릅니다.
- **파일·폴더 태그:** Codex에 주는 안내를 보강했습니다. 실제 Qwen이 작업 폴더 밖의 태그 파일도 그 경로 그대로 읽는 것을 확인했습니다.

원본 커밋: snc-skills-client c393370..9b1f0eb · snc-skills-server 8e57881..ffeaf10(offline 포함) · ai-data-bank 변경 없음(f1fd628)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워진 파일은 없습니다.

**긴 세션 나눠 읽기는 클라이언트만으로도 적용됩니다.** 서버의 `session`도 `limit`·`before`를 받게 바꿨습니다. 회사 SNC 서버를 이번 서버 코드로 업데이트하면, 서버를 거치는 세션도 필요한 만큼만 주고받습니다. 옛 서버에서는 전체를 받고 그리기만 나눕니다.

새로 생긴 파일:
- 클라이언트
  - `web/appearance.mjs`: 테마·아이콘·글꼴
  - `web/themes.css`: 글꼴 선언, Slack 사이드바, 설정 화면
  - `web/transcript-pages.mjs`: 긴 세션 나눠 읽기
  - `web/assets/fonts/d2codingfont-master/`: 폰트 9개와 OFL 라이선스 4개
  - `test/appearance.test.mjs`, `test/transcript-pages.test.mjs`
- 서버
  - `test/console-paging.test.mjs`

## 바뀐 것

### 화면 테마·아이콘·글꼴 (`web/appearance.mjs`, `web/themes.css`, `web/app.js`, `web/index.html`, `desktop.mjs`, `web/graph3d.js`)

- **테마 19종:**
  - SNC: 라이트(기본), 다크
  - Slack: Aubergine, Ochin, Hoth, Slack Dark. Aubergine·Ochin은 사이드바가 Slack처럼 진한 색입니다.
  - Material Theme: Material, Ocean, Palenight, Darker, Lighter
  - 추가 테마: One Dark Pro, Dracula, Monokai, Nord, GitHub Light, GitHub Dark, Solarized Light, Solarized Dark
- **적용 방식:**
  - 앱 CSS에 직접 적힌 색 400여 곳을 테마 색으로 바꿔 칠합니다(약 15ms). 그래서 사이드바, 대시보드, 지도, 명령 프롬프트, Git 패널, 설정 등 모든 화면이 바뀝니다.
  - 초록·빨강·노랑 같은 상태 색은 그대로 둡니다. PDF 인쇄 양식은 바꾸지 않습니다.
- **아이콘 테마:** 기본(단색)과 Material Icon Theme이 있습니다. Material Icon Theme은 파일 종류·폴더 이름마다 색이 다른 아이콘이고, 명령 프롬프트의 태그·`@` 목록·첨부와 Git 패널 파일 목록에 쓰입니다.
- **글꼴:**
  - 화면 글꼴은 모든 글자에 적용됩니다(제목, 3D 지도 이름표 포함). 기본(SUIT), Pretendard, 나눔고딕, SUITE, D2Coding, 나눔고딕코딩, JetBrains Mono 중에서 고릅니다.
  - 코드 글꼴은 코드·경로·변경점처럼 고정폭이던 곳에만 적용됩니다.
  - 폰트 파일은 모두 SIL Open Font License(OFL)이고, 공식 배포본에서 받았습니다.

    | 글꼴 | 출처 |
    |---|---|
    | D2Coding 1.4.0 | naver/d2codingfont |
    | 나눔고딕코딩·나눔고딕 | google/fonts |
    | Pretendard 1.3.9 | orioncactus/pretendard |
    | JetBrains Mono 2.304 | JetBrains/JetBrainsMono |
- 고른 값은 이 PC에 저장됩니다.

### 긴 세션 나눠 읽기 (`client-records.mjs`, `web/transcript-pages.mjs`, `web/console-view.mjs`, 서버 `scripts/local-command-console.mjs`)

- **원인:** 세션을 열 때 모든 턴(턴당 약 55KB)을 읽고 모두 화면에 그렸습니다.
- **수정:** 최근 20턴만 읽습니다. 대화 맨 위로 올리거나 "이전 대화 더 보기 · N개"를 누르면 이전 20턴을 이어 읽고, 보던 곳은 그대로 둡니다.
- **측정:** 300턴 세션 열기 1.6초 → 0.15초(응답 5.2MB → 350KB).

### 여러 저장소 Git 속도 (`file-changes.mjs`, `web/file-changes-view.mjs`)

- **불러올 때:** 그 세션에서 마지막에 고른 저장소(없으면 폴더 자체 저장소, 그것도 없으면 첫 저장소)만 읽습니다.
- **고를 때:** 나머지 저장소는 고를 때 읽고 결과를 남겨 둡니다. `.git`이 바뀌면(Commit·checkout·Pull·Stash, 커밋을 가져온 Fetch) 그 저장소 결과를 버립니다.
- **새로고침 버튼:** 나머지 저장소를 뒤에서 다시 읽습니다.
- **기다림:** 읽기끼리는 서로 기다리지 않아서, 한 세션의 Fetch·Pull 중에도 다른 세션이 바로 열립니다. 뒤에서 하는 fetch는 3개씩 돌립니다.
- **기본 저장소가 바뀜:** 처음 보이는 저장소가 "변경이 있는 첫 저장소"에서 "첫 저장소"로 바뀌었습니다.
- **측정(저장소 26개, Git 실행이 느린 PC를 흉내 낸 환경):**

  | 항목 | 전 | 후 |
  |---|---|---|
  | 첫 화면 | 2.6초 | 0.5초 |
  | 새로고침 | 1.4초 | 0.24초 |
  | 다른 세션 Fetch 중 세션 열기 | 4.7초 | 0.4초 |

### 명령 프롬프트에서 업무·직원·프로젝트·스킬 선택 (`web/console-view.mjs`, `web/theme.css`)

- **업무·직원·프로젝트:** 명령 프롬프트 화면에서만 고를 수 있습니다. 업무·직원·프로젝트 화면에는 이 선택지가 없습니다.
  - `@` 뒤에 이름을 치거나 **+ › 업무·직원·프로젝트 선택**으로 고르면 태그로 붙습니다.
  - 다음 요청은 업무 자동 판별 대신 고른 대상으로 진행합니다.
- **스킬:** `@` 목록에서도 고를 수 있습니다(최대 4개).

### 파일·폴더 태그 안내 (`work-agent.mjs`)

- 태그는 사용자가 직접 고른 것이니 작업 폴더 밖이어도 그 경로 그대로 읽으라고 안내합니다. 경로는 따옴표로 감쌉니다.

## 확인

- **테스트:** 클라이언트 219개, 서버 101개가 모두 통과했습니다.
- **앱 회귀 시험:** 26개가 모두 통과했습니다.
  - 새 시나리오: 긴 세션 나눠 읽기, 저장소 20개 폴더, 업무·직원·스킬 선택
  - 실제 Qwen 시나리오 2개(대화 이어짐, 태그 읽기)도 통과했습니다.
  - "화면 전환에 로딩 화면 없음"은 기준(200ms) 근처라 가끔 220ms로 실패합니다. 이번 변경 전에도 같은 값으로 실패한 적이 있고, 다시 돌리면 180ms로 통과했습니다.
- **화면 확인:** 테마와 글꼴은 실제 앱 스크린샷으로 확인했습니다.
- **확인하지 못한 것:** 실제 Windows PC, 회사 서버
