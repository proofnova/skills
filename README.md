# skills — 이번 반영

이번 반영에서 달라진 것은 세 가지입니다.
- Codex 전체 허용 설정을 추가했습니다.
- 로딩 중에는 화면을 조작할 수 없습니다.
- 로딩 표시가 문구 대신 아이콘으로 바뀌었습니다.

원본 커밋: snc-skills-client 541f4f6..74a3725 · snc-skills-server 52d3c59(변경 없음, offline 포함) · ai-data-bank 06c4b4a(변경 없음)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워진 파일은 없습니다.

## 바뀐 것

### Codex 전체 허용 (`model-provider.mjs`, `work-agent.mjs`, `web/model-provider-view.mjs`)

설정 → AI API 연동에 있으며 기본은 꺼짐입니다.
- 켜면 Codex가 샌드박스 없이(`danger-full-access`) 실행되어 네트워크·Git·작업 폴더 밖 파일까지 직접 다룹니다.
- 명령·스크립트·연결 호출의 승인 카드가 뜨지 않습니다.
- `sudo`·디스크 포맷·강제 push 같은 위험 명령은 앱 도구에서 계속 막습니다. 다만 Codex가 자기 셸에서 직접 실행하는 명령은 막지 못합니다.
- 작업 폴더 밖에서 바뀐 파일은 되돌리기에 잡히지 않습니다.
- 다음 작업부터 적용됩니다.
- 쓰지 않게 된 "응답 품질 모드"는 화면에서 뺐습니다.

### 로딩 중 화면 조작 막기 (`web/loading.mjs`, `web/style.css`)

- 화면을 불러오는 동안 덮개가 창 전체를 덮어 클릭·키 입력·붙여넣기를 막습니다.
- 다 불러오면 입력하던 칸에 다시 포커스가 갑니다.

### 로딩 아이콘 (`web/loading.mjs`, `web/style.css`)

- "불러오는 중…" 문구 대신 돌아가는 고리 아이콘만 보입니다.

### 테스트

- `test/loading.test.mjs`를 추가했습니다.
- 전체 허용 테스트를 `test/work-agent.test.mjs`와 `test/model-provider.test.mjs`에 넣었습니다.
- 클라이언트 테스트 140개가 통과합니다.

## 파일

snc-skills-client (9개)
- README.md, model-provider.mjs, work-agent.mjs
- web/loading.mjs, web/model-provider-view.mjs, web/style.css
- test/loading.test.mjs (새 파일), test/model-provider.test.mjs, test/work-agent.test.mjs

snc-skills-server
- offline/ 전체(런타임·검색 묶음 조각, parts.txt). 52d3c59와 같습니다.

## 적용 방법

1. SNC Workspace를 완전히 끕니다.
2. 위 파일을 같은 경로로 덮어씁니다.
3. `start-with-client.cmd`로 다시 실행합니다.

## 확인하지 못한 것

- 전체 허용을 켠 상태의 실제 Codex 작업은 돌려 보지 않았습니다. 샌드박스 해제, 승인 생략, 위험 명령 차단은 테스트로만 확인했습니다.
- Windows에서는 실행하지 않았습니다.
