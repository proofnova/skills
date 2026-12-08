# skills

최근 변경된 파일만 원래 경로 그대로 올립니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

| 반영점 | 파일 |
|---|---|
| 브라우저 지시는 버튼 없이 바로 실행: 「쿠팡에서 노트북 찾아줘」「위키백과에서 서울 검색해서 첫 문단 알려줘」처럼 사이트에서 검색·찾기를 지시하면(주소를 모르는 사이트도) 바로 브라우저 작업. 파일·코드·로그 찾기는 제외 | `snc-skills-client/web/browser-command.mjs`, `snc-skills-client/web/console-view.mjs` |
| 답변에 담긴 브라우저 단계(한 줄 블록 포함)는 답변이 끝나면 바로 실행, 방법만 물은 경우만 ▶ 버튼. 모델에도 앱이 바로 실행한다고 안내 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/file-proposals.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 위키백과 바로 검색, 주소를 모르는 사이트 작업은 빈 브라우저나 새 브라우저에서 시작(사이트마다 브라우저 하나) | `snc-skills-client/web/browser-command.mjs`, `snc-skills-client/web/browser-view.mjs` |
| 버튼 없는 페이지를 읽을 때 4초 만에 「브라우저 탭 연결을 확인하세요」로 실패하던 문제 수정(4초는 연결에만, 명령마다 20초) | `snc-skills-client/agent-browser.mjs` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/browser-command.test.mjs` |

원본 커밋: snc-skills-client b4dbd3d..5f52321 · snc-skills-server c8b4242..fc7ba0b
