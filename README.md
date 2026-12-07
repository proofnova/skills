# skills

## snc-skills-update.zip (변경된 파일만)

설치된 작업 폴더(예: `C:\SNC`)에 그대로 풀어 덮어쓰면 됩니다. zip 안의 경로가 `snc-skills-client\…`, `snc-skills-server\…`로 시작합니다. 앱과 서버 창을 닫고 덮어쓴 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

| 변경 | 파일 |
|---|---|
| 업무·직원·프로젝트 목록을 눌러도 지도 확대와 스크롤 위치 유지 | `snc-skills-client/web/app.js`, `snc-skills-client/web/organization.js`, `snc-skills-client/web/graph3d.js`, `snc-skills-server/src/workflow-map.mjs`, `snc-skills-server/src/organization-model.mjs`, `snc-skills-server/web/graph3d.js` |
| 모델 기본 URL에 `http://` 도메인 주소 허용 (예: `http://common.llm.snc.com/v1`) | `snc-skills-client/model-provider.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-server/scripts/local-provider.mjs`, `snc-skills-server/web/console-view.mjs` |
| 테스트 | `snc-skills-client/test/model-provider.test.mjs`, `snc-skills-server/test/provider-url.test.mjs` |

원본 커밋: snc-skills-client 411a8da, snc-skills-server b19c74c
