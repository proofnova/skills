# skills

최근 변경된 파일만 원래 경로 그대로 올립니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

| 반영점 | 파일 |
|---|---|
| 지시한 파일 생성·수정·삭제는 바로 실행: 「a.txt 삭제해줘」「파일 추가 경로: 내용」은 보내는 즉시 작업 폴더에 반영, 만들기·수정·삭제를 지시한 답변의 파일도 답변이 끝나면 저장·삭제(묻기만 한 답변은 버튼으로 저장). `/대화` 요청이 전송되지 않던 문제 수정 | `snc-skills-client/web/console-view.mjs` |
| 브라우저는 사이트마다 하나: 그 사이트를 연 브라우저가 있으면 재사용, 없으면 빈 브라우저, 그것도 없으면 새 브라우저. 다른 사이트를 보던 브라우저는 가져다 쓰지 않아 사이트 3곳이면 브라우저 3개(여러 사이트 지시·브라우저 작업 모두 같은 규칙) | `snc-skills-client/web/browser-view.mjs`, `snc-skills-client/web/console-view.mjs` |
| 문서 | `snc-skills-client/README.md` |

원본 커밋: snc-skills-client 8f95ded..b4dbd3d
