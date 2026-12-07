# skills

최근 변경된 파일만 원래 경로 그대로 올립니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고 앱을 다시 실행하세요.

| 변경 | 파일 |
|---|---|
| 명령 프롬프트에서 브라우저 열기·검색 ("네이버에 테스트라고 검색해줘", "네이버 열어줘", "주소 열어줘") — 결과 화면 캡처를 대화 창에 표시 | `snc-skills-client/web/browser-command.mjs`, `snc-skills-client/web/browser-view.mjs`, `snc-skills-client/web/console-view.mjs` |
| 브라우저 탭에 "브라우저 1" 대신 페이지 제목 표시 | `snc-skills-client/web/browser-view.mjs` |
| 답변 준비 중에는 단계 흐름(요구사항 정리 › 답변 작성 › 검토 › 보완)과 한 줄 미리보기만 표시 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| Playwright E2E 자동 연결 ("E2E 브라우저 열어줘" 또는 E2E·브라우저 테스트 지시 시 작업 브라우저 자동 실행, `SNC_BROWSER_CDP` 없이 연결), "E2E 연결" 버튼 제거 | `snc-skills-client/browser-endpoint.mjs`, `snc-skills-client/playwright-fixture.mjs`, `snc-skills-client/agent-browser.mjs`, `snc-skills-client/desktop.mjs`, `snc-skills-client/web/browser-view.mjs` |
| 설치 패키지·문서 | `snc-skills-client/package.json`, `snc-skills-client/packaging/build.sh`, `snc-skills-client/packaging/deb_from_zip.py`, `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/browser-command.test.mjs` |

원본 커밋: snc-skills-client 7909750, 6d20483
