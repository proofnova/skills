# skills

이번 반영에서 바뀐 파일만 담았습니다. 원래 경로 그대로이며, 오프라인 설치용 아티팩트(`snc-skills-server/offline/`)는 매번 함께 넣습니다.

원본 커밋: snc-skills-client 12ebc6c → 486ddf8 (server 28a32c9, ai-data-bank 06c4b4a는 변경 없음)

## 적용 방법

받은 파일을 기존 작업 폴더의 같은 경로에 덮어씁니다(`web/loading.mjs`는 새 파일). 앱이 켜져 있으면 트레이까지 완전히 끄고 `snc-skills-server\start-with-client.cmd`(Linux는 `start-with-client.sh`)로 다시 실행합니다.

## 주요 변경

- **Codex에 SNC 기능 연결**: 이 PC의 Codex 로그인으로 실행할 때도 SNC 도구(MCP 서버 `snc`: 명령 실행·Git 쓰기, 작업 브라우저, E2E, MCP & API 연결)와 작업 대상(업무·직원·프로젝트), 프로젝트 지도를 함께 전달합니다. 전에는 로그인 모드에서 이 도구들이 빠져 있었습니다.
- **지식 뱅크 도구**: Codex가 `search_knowledge`·`read_knowledge`로 스킬·업무·직원·프로젝트·위키·지난 업무 기록을 찾아 읽습니다.
- **내 업무 기록**: Codex 작업이 요청·답변·업무·직원·프로젝트와 함께 기록에 쌓입니다(전에는 빠져 있었음).
- **대화 표시**: Codex의 경고·오류를 "Codex 알림" 없이 받은 그대로 보여 줍니다.
- **모델 선택**: AI API 연결을 저장하거나 확인하면 모델 목록을 받아 두고, 명령 프롬프트 입력창 오른쪽에서 모델을 고릅니다(목록 끝 "모델 목록 다시 읽기"). Codex 로그인으로 실행하는 Codex는 그 계정의 모델을 씁니다.
- **로딩 표시**: 메뉴·세션·기록 화면을 불러오는 동안 위쪽 진행 막대와 "불러오는 중…"을 보여 줍니다.

## 바뀐 파일

| 파일 | 변경 |
|---|---|
| `snc-skills-client/work-agent.mjs` | 로그인 모드에도 SNC 도구·작업 대상 전달, 지식 뱅크 도구, 업무 기록용 목록, Codex 메시지 그대로 표시 |
| `snc-skills-client/desktop.mjs` | 작업 에이전트에 지식 뱅크 연결, 업무 기록에 Codex 작업 포함, 모델 목록·선택 API, `loading.mjs` 제공 |
| `snc-skills-client/command-history.mjs`, `client-records.mjs` | Codex 작업을 내 업무 기록에 표시 |
| `snc-skills-client/model-provider.mjs` | 모델 목록 저장·다시 읽기·선택 |
| `snc-skills-client/web/console-view.mjs`, `web/console.css` | 명령 프롬프트 모델 선택 |
| `snc-skills-client/web/loading.mjs`(새 파일), `web/app.js`, `web/style.css` | 화면 로딩 표시 |
| `snc-skills-client/test/*.test.mjs` | 위 기능 테스트 |
| `snc-skills-client/README.md` | 설명 |
| `snc-skills-server/offline/*` | 오프라인 실행 환경과 검색 묶음(변경 없음, 매번 포함) |

Codex CLI는 오프라인 묶음에 들어 있지 않습니다. 그 PC에 Codex 실행 파일이 없으면 작업 기록에 이유를 남기고 앱의 기본 에이전트로 진행합니다.
