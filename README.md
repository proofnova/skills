# skills

최근 변경된 파일만 원래 경로 그대로 올립니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

| 반영점 | 파일 |
|---|---|
| 진행 단계마다 접기/펼치기, 진행 중 단계는 제목처럼 반짝이는 그라데이션, 단계 안 내용은 마크다운(표·인용·체크리스트 등)으로 표시 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 코드 박스 한 번에 복사, 경로가 붙은 코드 박스는 💾로 바로 저장(삭제 블록은 🗑) | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 프롬프트에서 세션별 작업 폴더 선택, 세션 제목·세션 목록에 폴더 표시, Git 및 파일 변경점이 세션 폴더를 따라감 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/file-changes-view.mjs`, `snc-skills-client/file-changes.mjs` |
| 파일 추가·수정·삭제: "a.txt 삭제해줘" 같은 말로 삭제, 모델의 ` ```delete path=… ` 제안, "a.txt 수정해줘" 시 파일 자동 첨부 | `snc-skills-client/web/file-proposals.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 브라우저 테스트: 실제 모델 답변(생각 과정·다른 필드 이름) 해석, 단계당 대기 시간 단축, "로그인 페이지 테스트해줘" 같은 지시 인식 | `snc-skills-client/browser-agent.mjs`, `snc-skills-client/model-provider.mjs`, `snc-skills-client/web/browser-command.mjs` |
| 관리자 기능 제한 해제 (start-with-client로 실행하는 개인용 로컬 실행) | `snc-skills-server/server.mjs`, `snc-skills-server/start-local.mjs` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/browser-command.test.mjs`, `snc-skills-client/test/file-proposals.test.mjs`, `snc-skills-server/test/client-policy.test.mjs` |

원본 커밋: snc-skills-client 99e1f73 ~ a69ebf5 · snc-skills-server f0fb036, a9019e2
