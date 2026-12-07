# skills

변경된 파일만 원래 경로 그대로 올립니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 다시 실행하세요.

| 변경 | 파일 |
|---|---|
| 업무·직원·프로젝트 목록을 눌러도 지도 확대와 스크롤 위치 유지 | `snc-skills-client/web/app.js`, `snc-skills-client/web/organization.js`, `snc-skills-client/web/graph3d.js`, `snc-skills-server/src/workflow-map.mjs`, `snc-skills-server/src/organization-model.mjs`, `snc-skills-server/web/graph3d.js` |
| 모델 기본 URL에 `http://` 도메인 주소 허용 (예: `http://common.llm.snc.com/v1`) | `snc-skills-client/model-provider.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-server/scripts/local-provider.mjs`, `snc-skills-server/web/console-view.mjs` |
| 명령 프롬프트: "대상 구성이 바뀌었습니다"로 요청이 거절되던 문제 | `snc-skills-client/client-records.mjs`, `snc-skills-server/scripts/organization-store.mjs` |
| 명령 프롬프트: 세션 생성·요청 때 매번 OpenViking 전체 점검(Python)을 기다리던 문제 | `snc-skills-server/scripts/runtime.mjs` |
| 밝은 테마에서 세션 삭제 확인 창 색상 | `snc-skills-client/web/theme.css` |
| 명령 프롬프트: 보낸 명령을 입력창에서 지우고, 답변 대기 표시("답변 작성 중")를 밝은 테마에서 잘 보이게 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/theme.css` |
| 테스트 | `snc-skills-client/test/model-provider.test.mjs`, `snc-skills-server/test/provider-url.test.mjs`, `snc-skills-server/test/organization-store.test.mjs`, `snc-skills-server/test/runtime.test.mjs` |

원본 커밋: snc-skills-client e51de02, snc-skills-server e1056a9
