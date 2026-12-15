# skills — 이번 반영

이번 반영 내용은 세 가지입니다.
- 공개 테스트(보는 사람 브라우저에서 테스트 진행)와 CDP 원격 브라우저 연결
- 명령 프롬프트 로딩을 그 창에만 걸기, 새 로딩 아이콘
- 업무·직원·프로젝트 통합(적은 종류로 같은 일, 중복 단계 제거)

원본 커밋: snc-skills-client ebd5128..be2c96c · snc-skills-server d91a77e..9d53188(offline 포함) · ai-data-bank 06c4b4a..f1fd628

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워진 파일은 없습니다.

새로 생긴 파일:
- `snc-skills-client/e2e-modules/snc-browser.cjs`
- `snc-skills-client/e2e-modules/snc-cursor.js`
- `snc-skills-client/knowledge/skills/snc-testing-public/SKILL.md`
- `snc-skills-server/test/fixtures/organization-before-consolidation.json`

## 바뀐 것

### 브라우저 원격 디버깅(CDP) 연결 (`integrations.mjs`, `desktop.mjs`, `agent-browser.mjs`, `web/integrations-view.mjs`)

- **MCP & API → 연결 형식 → 브라우저 원격 디버깅 (CDP):** 원격 디버깅 포트를 연 브라우저의 주소를 등록합니다. 예: `msedge.exe --remote-debugging-port=9222 --user-data-dir=C:\edge-debug`로 연 Edge의 `http://127.0.0.1:9222`. 이 PC 주소만 받습니다.
- **작업 브라우저로 사용:** 켜 두면 앱 시작 때, 저장할 때, Codex가 브라우저가 필요할 때 그 브라우저가 작업 브라우저 목록에 연결됩니다. 브라우저 작업과 테스트는 그 브라우저의 로그인 상태에서 진행됩니다.
- **연결 확인:** `/json/version`으로 응답하는 브라우저를 보여 줍니다.
- **끄거나 지울 때:** 작업 브라우저 목록에서만 빠지고 브라우저는 그대로 켜져 있습니다.

### 공개 테스트: 보는 사람 브라우저에서 진행 (`integrations.mjs`, `work-agent.mjs`, `agent-browser.mjs`, `e2e-modules/*`, `playwright-fixture.mjs`)

**연결 등록**
- **MCP & API → 새 연결 → 공개 테스트 (보는 사람 브라우저)**에 보는 사람마다 한 줄씩 `http://IP:포트`를 넣습니다. 최대 20개, IP 주소만 받습니다.
- **보는 사람이 할 일(Windows):**
  1. Edge를 `--remote-debugging-port=9222 --user-data-dir=C:\snc-view`로 엽니다.
  2. 관리자 명령 창에서 `netsh interface portproxy add v4tov4 listenaddress=0.0.0.0 listenport=9223 connectaddress=127.0.0.1 connectport=9222`를 실행합니다.
  3. 방화벽에서 9223 포트를 열고 자기 주소를 알려 줍니다.
  4. 끝나면 portproxy를 지웁니다.
  - 같은 안내가 연결 화면에도 나옵니다.
- **연결 확인:** 주소마다 응답한 브라우저를 "공개 테스트 브라우저 n/m개 응답"으로 보여 줍니다.

**테스트 진행**
- **주소 수만큼 동시 실행:** `e2e_test`는 연결된 공개 브라우저마다 같은 테스트를 동시에 돌립니다. 결과는 "공개 테스트 i/n · 주소 · 통과/실패"로 나눠 보여 줍니다.
- **사람 속도:**
  - Playwright는 `slowMo` 450ms로 진행합니다.
  - `browser_act` 동작은 마우스를 대상까지 부드럽게 옮긴 뒤 누르고, 글자를 한 자씩 입력하고, 동작 사이에 화면을 볼 시간을 둡니다.
- **마우스 표시:** 페이지마다 파란 화살표 커서(`e2e-modules/snc-cursor.js`)가 마우스를 따라갑니다. 누르면 물결이 퍼지고, 페이지가 바뀌어도 다시 붙습니다.
- **담당:** 따로 업무·직원을 두지 않습니다. 테스트 업무의 브라우저 검증 단계(스킬 `snc-testing-public`)와 민서가 맡습니다. 공개 테스트 연결이 없으면 그 조각은 건너뜁니다.

### 명령 프롬프트 로딩 (`web/loading.mjs`, `web/console-view.mjs`, `web/style.css`)

- **덮는 범위:** 명령 프롬프트 창 안에서 한 일(보내기, 세션 고르기 등)은 그 창만 로딩으로 덮습니다. 왼쪽 메뉴와 아래 Git·브라우저 패널은 그동안에도 쓸 수 있습니다.
- **아이콘:** 배경은 투명하고, 꼬리가 흐려지는 고리가 계속 돕니다.

### 업무·직원·프로젝트 통합 (`scripts/organization-defaults.mjs`, `scripts/organization-store.mjs`, `config/workflows.json`)

**적은 종류로 같은 일:** 업무 17개, 직원 12명, 프로젝트 6개입니다.

| 바뀐 것 | 이유 |
|---|---|
| 서윤(기획) → 도윤이 요구 정리부터 맡음 | 개발 업무의 첫 단계가 요구 정리라 같은 일을 두 번 했음 |
| 지후 → 시우가 코드·기술 근거·운영 준비 검토를 함께 맡음 | 둘이 맡은 업무가 똑같았음 |
| 공개 테스트 → 테스트 업무 안의 한 단계 | 앱이 공개 브라우저로 자동 실행하므로 별도 업무가 필요 없음 |

**프로젝트 중복 단계 제거:**
- **제품:** 요구 정리·개발(도윤) → 독립 테스트(민서) → 운영 인계(시우), 3단계
- **분석:** 질문 합의·자료 분석(하은) → 독립 검토(시우·민서) → 결론·권고 인계(하은), 3단계. 실행 단계 48개 → 36개
- **ESH:** 배정 6개 → 5개

**기존 설치:** 서버가 시작할 때 한 번만 옮깁니다.
- 배포한 그대로인 기본 직원·프로젝트는 새 기본으로 바뀝니다.
- 서윤·지후가 배정된 사용자 프로젝트는 도윤·시우가 이어받습니다. 서윤만 맡은 단계는 다음 단계 지시 앞에 합칩니다.
- 사용자가 내용을 바꾼 직원·프로젝트는 그대로 둡니다.
- 이벤트 `organization.consolidated`가 남습니다.

### 업무 자동 식별 (`src/command-router.mjs`)

- **프로젝트 선택:** 줄에 "프로젝트·과제·플젝"이 있을 때만 프로젝트를 고릅니다.
  - 프로젝트 이름이 업무 이름과 겹쳐서, 예전에는 "지난달 데이터 업무 분석 부탁해"가 여러 직원이 이어 가는 무거운 프로젝트로 넘어갔습니다. 이제는 분석 업무 하나로 바로 진행합니다.
- **공개 테스트 지시:** "공개 테스트 진행해줘", "보는 사람 브라우저에서 시연해줘"는 테스트 업무로 갑니다.
- **판별 사례:** 2,148개를 모두 맞힙니다.

### ai-data-bank

- 테스트 업무에 공개 테스트 스킬을 넣은 레지스트리(`registry/*.json`), 업무 문서(`workflows/*.md`), 그래프, 목록을 다시 만들었습니다.

## 확인

- 서버 테스트: 99개 통과.
- 클라이언트 테스트: 176개 통과.
- ai-data-bank: `bank.py check` OK, 단위 테스트 통과.
- 통합 업그레이드: 이 PC의 실제 조직 데이터 사본으로 실행해 위 구성으로 옮겨지는 것을 확인했습니다.
