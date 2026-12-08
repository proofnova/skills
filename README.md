# skills

최근 변경된 파일만 원래 경로 그대로 올립니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

| 반영점 | 파일 |
|---|---|
| 고른 작업 폴더를 질문에도 반영: 폴더 버튼으로 고르면 답변 요청마다 폴더 경로와 파일 목록(의존성·빌드 결과·Git 내부·비밀 파일 제외, 최대 400개)이 함께 가고, 「이 폴더/프로젝트 설명해줘」에는 README·package.json 같은 주요 파일도 첨부. 서버는 자기 폴더 대신 그 폴더로 답하고 서버 폴더는 읽지 않음 | `snc-skills-client/file-changes.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/file-proposals.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 명령에 적은 절대 경로 인식(Windows `C:\…`, `C:/…`, `\\서버\공유\…`, 따옴표 경로, 따옴표 없이 공백이 있는 경로, 뒤에 붙은 조사 제외): 그 경로의 폴더가 세션 작업 폴더가 되고 명령은 작업 폴더 기준 경로로 진행. 드라이브 최상위·서로 다른 드라이브는 이유를 보여 주고 거부 | `snc-skills-client/file-changes.mjs`, `snc-skills-client/web/file-proposals.mjs`, `snc-skills-client/web/console-view.mjs` |
| 빠른 답변: 파일을 붙이거나 이름을 적은 짧은 질문도 빠른 답변, 이 PC AI API 모드에서도 「빠른 답변」 단계로 표시 | `snc-skills-server/scripts/local-command-console.mjs`, `snc-skills-client/client-records.mjs` |
| Windows 시작 스크립트: 런타임이 이미 설치된 뒤의 시작 경로에서도 프록시 설정과 이 PC 주소(127.0.0.1·localhost·::1) 예외 적용 | `snc-skills-server/bootstrap.ps1`, `snc-skills-server/bootstrap.sh` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/`, `snc-skills-server/test/` |

원본 커밋: snc-skills-client 53f5632..8f95ded · snc-skills-server 984c009..c8b4242
