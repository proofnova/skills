# skills — 이번 반영

이번 반영 내용은 한 가지입니다.
- **창 맨 위 줄도 테마 색:** Windows 창의 제목 표시줄을 앱이 직접 그려서, 고른 테마의 메뉴(사이드바) 색을 따릅니다. VS Code와 같은 방식입니다.

원본 커밋: snc-skills-client f5c75e4..acefebc · snc-skills-server 변경 없음(ffeaf10, offline 포함) · ai-data-bank 변경 없음(f1fd628)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워진 파일은 없고, 새 파일이 2개 있습니다(`title-bar.mjs`, `test/title-bar.test.mjs`).

## 바뀐 것

### 창 제목 줄 (`snc-skills-client/title-bar.mjs`, `desktop.mjs`)

- **색:** Windows·Linux에서는 Windows 기본 제목 표시줄 대신 앱이 34px 줄을 그립니다.
  - 줄 색은 테마의 메뉴(사이드바) 색입니다. 예: Slack Aubergine은 보라, Dracula는 어두운 회색, GitHub Light는 흰색.
  - 글자색은 줄 색 위에서 읽히는 색으로 고릅니다(대비 4.5 이상).
- **창 단추:** 최소화·최대화·닫기 단추는 Electron이 같은 색으로 그립니다(`titleBarOverlay`).
- **메뉴:** 예전 메뉴 줄(SNC, 편집)은 이 줄 안의 단추가 됐습니다. 메뉴 내용은 같습니다.
- **창 다루기:** 줄을 끌어서 창을 옮기고, 두 번 눌러 최대화합니다.
- **색 저장:** 마지막 색은 앱 데이터 폴더의 `title-bar.json`에 저장합니다. 그래서 다음 실행 때 첫 화면이 뜨기 전부터 같은 색입니다. 라이선스 등록 화면도 같은 줄을 씁니다.
- **macOS:** 원래 제목 표시줄을 그대로 둡니다.

### 화면 (`web/appearance.mjs`, `web/themes.css`, `web/console.css`, `web/activation.css`)

- 테마를 고르면 줄 색과 글자색을 정해 창에 알려 줍니다.
- 다음 화면은 이제 줄 아래부터 시작합니다. 브라우저로 열 때는 줄이 없어 예전과 같습니다.
  - 본문과 사이드바
  - 명령 프롬프트 높이
  - 알림 팝업
  - 라이선스 등록 화면

### 패키지 목록 (`package.json`, `packaging/build.sh`, `packaging/deb_from_zip.py`)

- 새 파일 `title-bar.mjs`를 설치 파일 목록에 넣었습니다.

### 시험 (`test/title-bar.test.mjs`, `scripts/regression-app.mjs`, `README.md`)

- **단위 시험:**
  - 창이 받는 색은 `#rrggbb` 형식만 받습니다.
  - 줄의 모양을 확인합니다.
  - 메뉴 색에서 줄 색과 글자색을 고르는 방식을 확인합니다.
- **앱 회귀 시험:** Slack Aubergine, Dracula, GitHub Light, SNC 다크에서 확인합니다.
  - 줄 색이 메뉴 색과 같습니다.
  - 글자 대비가 4.5 이상입니다.
  - 화면이 줄 아래부터 시작합니다.
  - 창 단추 색이 저장됩니다.
  - 잘못된 메뉴와 잘못된 색 요청은 거절합니다.
  - 재시작한 뒤에도 같은 색입니다.

## 확인

- **테스트:** 클라이언트 단위 시험 229개와 앱 회귀 시험 32개가 모두 통과했습니다(Linux).
- **확인하지 못한 것:**
  - 실제 Windows PC에서 창 단추와 메뉴가 열리는 모습
  - 회사 서버
