# skills

최근 변경된 파일만 원래 경로 그대로 올립니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

| 반영점 | 파일 |
|---|---|
| 답변의 스크립트는 바로 실행: `bash`·`powershell`·`cmd` 블록과 파일로 준 스크립트(저장 후)를 답변이 끝나면 작업 폴더에서 실행하고 출력·종료 코드를 대화에 표시. 읽기만 하는 스크립트는 바로, 파일을 쓰거나 지우거나 설치·다운로드하는 스크립트는 실행·이 세션에서 모두 허용·거부 버튼으로 허용 후, 시스템 명령은 실행하지 않음 | `snc-skills-client/work-agent.mjs`, `snc-skills-client/web/console-view.mjs` |
| 앱이 이 PC의 운영체제를 알려 Windows에서는 PowerShell 스크립트로 답하고 PowerShell로 실행 | `snc-skills-client/web/console-view.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/work-agent.test.mjs`, `snc-skills-server/test/client-quality.test.mjs` |

원본 커밋: snc-skills-client 93f754e..38a0d53 · snc-skills-server cb109ce..2b43065
