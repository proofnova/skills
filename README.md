# skills

최근 변경된 파일만 원래 경로 그대로 올립니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 다시 실행하세요(`desktop.mjs`가 바뀌어 새로고침만으로는 반영되지 않습니다).

| 반영점 | 파일 |
|---|---|
| 브라우저 작업·테스트를 모델이 한 단계씩 직접 진행 ("브라우저에서 …", "E2E 테스트 해줘", "주소 들어가서 ○○ 클릭하고 확인해줘"). `wire_api` chat·responses 모두 동작, 중지 가능, 통과/실패·요약·화면 캡처·단계 기록 | `snc-skills-client/browser-agent.mjs`, `snc-skills-client/agent-browser.mjs`, `snc-skills-client/desktop.mjs`, `snc-skills-client/web/browser-command.mjs`, `snc-skills-client/web/browser-view.mjs`, `snc-skills-client/web/console-view.mjs` |
| 진행 화면: 현재 단계를 반짝이는 제목으로, 전체 계획을 처음부터 세로로 한 번에 표시, 단계별 내용이 쌓이는 접기/펼치기 "진행 내용" (클라이언트 모드 포함) | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 답변의 마크다운 표를 실제 표로 표시 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 파일 저장·수정: "파일 추가/변경/삭제 경로: 내용" 명령과 모델 답변의 ` ```js path=… ` 코드 블록을 작업 폴더(Git 및 파일 변경점에서 선택)에 저장. 확인 후 바뀐 파일은 덮어쓰지 않음 | `snc-skills-client/file-changes.mjs`, `snc-skills-client/web/file-proposals.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 앱을 닫아 남은 "진행 중" 요청이 다른 세션의 보내기를 막던 문제 | `snc-skills-client/client-records.mjs` |
| 설치 패키지·문서 | `snc-skills-client/package.json`, `snc-skills-client/packaging/build.sh`, `snc-skills-client/packaging/deb_from_zip.py`, `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/browser-command.test.mjs`, `snc-skills-client/test/file-proposals.test.mjs`, `snc-skills-client/test/stale-running-turn.test.mjs` |

원본 커밋: snc-skills-client 8a8ec2c, e6fbfb8 · snc-skills-server af4b60b
