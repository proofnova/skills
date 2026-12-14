# skills

이번 반영점에서 바뀐 파일만 원래 경로 그대로 올립니다. 이전 반영점의 파일은 지웠습니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

## 2026-12-14 15:20

| 반영점 | 파일 |
|---|---|
| Codex 엔진: 이 PC의 Codex에 로그인돼 있으면 사용자의 Codex 계정·모델·설정(`~/.codex`)과 스레드로 실행합니다(Agent 모드). 앱의 설정·도구·지시는 더하지 않으므로 Codex 앱과 같은 답이 나옵니다. 로그인이 없으면 앱의 AI API 연결로 실행합니다 | `snc-skills-client/codex-engine.mjs`, `snc-skills-client/work-agent.mjs` |
| 작업 폴더가 있는 세션에서는 일반 질문도 Codex로 보냅니다. 앱 자체 답변은 `/대화`로 시작할 때만 씁니다. Codex 실행 위에는 앱의 작업 정보(규모)를 표시하지 않습니다 | `snc-skills-client/web/console-view.mjs` |
| Codex 명령 표시: bash 인용(`'"'"'`)을 풀어 보여 줍니다. `rg --files`는 목록으로 표시하고, `-g` 같은 옵션 값은 대상에서 뺍니다(라벨 깨짐 수정) | `snc-skills-client/codex-engine.mjs` |
| 보내기·중지 버튼을 하나로 합쳤습니다. 답변 중 입력창이 비어 있으면 중지, 입력하면 보내기(대기열)로 바뀝니다. Esc는 항상 중지입니다 | `snc-skills-client/web/console-view.mjs` |
| 테스트 | `snc-skills-client/test/codex-engine.test.mjs` |

원본 커밋: snc-skills-client 8a5fb97..055940f
