# skills

최근 변경된 파일만 원래 경로 그대로 올립니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

| 반영점 | 파일 |
|---|---|
| 여러 사이트 한 번에: "네이버, 다음 켜두고 네이버는 test1, 다음은 test2 검색해줘" → 사이트별 검색·브라우저·캡처. "다음"은 다음은/다음에서처럼 쓸 때 Daum | `snc-skills-client/web/browser-command.mjs`, `snc-skills-client/web/browser-view.mjs`, `snc-skills-client/web/console-view.mjs` |
| 실행 중 스크롤 자유롭게(단계 상자 스크롤 위치 유지) | `snc-skills-client/web/console-view.mjs` |
| JSON 내용은 구조대로(표·항목) 표시, 원본 JSON은 접어 둠 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 파일 저장 보완: 코드 위 줄의 파일 이름 인식, 지시의 파일 경로 사용, 모든 코드 박스 "다른 이름으로 저장", 폴더가 없으면 저장 시 폴더 선택 | `snc-skills-client/web/file-proposals.mjs`, `snc-skills-client/web/console-view.mjs` |
| AI 도구: 답변의 ` ```browser ` 블록을 ▶로 실행, 모델에게 작업 폴더·브라우저 도구 사용법 안내 | `snc-skills-client/web/console-view.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 한 세션이 작업 중이어도 다른 세션을 열어 동시에 작업(세션별 요청 처리, 뒤 세션도 계속 진행) | `snc-skills-client/client-records.mjs`, `snc-skills-server/client-records.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 테스트 | `snc-skills-client/test/browser-command.test.mjs`, `snc-skills-client/test/file-proposals.test.mjs`, `snc-skills-client/test/stale-running-turn.test.mjs`, `snc-skills-server/test/console.test.mjs` |

원본 커밋: snc-skills-client 6c922fd, f822326, 4ba23e5 · snc-skills-server 3bd5d78, 19a1027
