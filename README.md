# skills

최근 변경된 파일만 원래 경로 그대로 올립니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

| 반영점 | 파일 |
|---|---|
| 업무 자동 식별 AI 보조: 규칙이 확실히 정하지 못한 요청만 이 PC의 AI 모델에 묻고(생각을 끈 chat 방식, 약 3–4초), 결과를 "자동 선택(AI 판단)"으로 표시. 목록에 없는 대상·요청에 이름이 없는 직원은 받지 않고, 실패하면 규칙의 선택을 사용. 처음 보는 요청 300개에서 85.7% → 98.3% | `snc-skills-server/src/command-router.mjs`, `snc-skills-server/scripts/local-command-console.mjs`, `snc-skills-server/scripts/local-provider.mjs`, `snc-skills-server/scripts/console-operations.mjs`, `snc-skills-server/client-records.mjs`, `snc-skills-server/server.mjs`, `snc-skills-client/client-records.mjs`, `snc-skills-client/model-provider.mjs`, `snc-skills-client/web/console-view.mjs` |
| 에이전트 작업도 세션 대상이 없으면 업무·직원·프로젝트를 식별해 그 업무의 단계·완료 기준을 함께 받음 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/work-command.mjs`, `snc-skills-client/work-agent.mjs` |
| 분석 업무 추가: 분석 직원·프로젝트와 스킬 5개, 매출·이탈·전환율·KPI·실험 결과 등 식별 용어 | `snc-skills-server/config/workflows.json`, `snc-skills-server/config/catalog.json`, `snc-skills-server/config/domains.json`, `snc-skills-server/scripts/organization-defaults.mjs`, `snc-skills-server/scripts/organization-store.mjs`, `snc-skills-client/knowledge/manifest.json`, `snc-skills-client/knowledge/skills/snc-analysis-*/SKILL.md` |
| 작업 규모 1–50: 요청을 보고 규모를 정하고(/규모 N, /단기, /장기) 규모별 한도·계획·검토·재시도를 다르게 둠. 작업이 커지면 규모를 올림 | `snc-skills-client/web/work-command.mjs`, `snc-skills-client/work-agent.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css`, `snc-skills-client/web/theme.css` |
| 작은 작업은 삭제·큰 제거가 없으면 검토 생략, 테스트 파일 실행과 부작용 없는 `node -e`·`python -c` 확인은 바로 실행. 슬래시 명령 목록 표시 | `snc-skills-client/work-agent.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css` |
| 품질 강화 검토를 전문가 관점으로 강화(수정 최대 4회), 개념 질문은 폴더 분석 없이 답변, "C:\work\app 폴더에서" 경로 표기 정리 | `snc-skills-server/scripts/quality-harness.mjs`, `snc-skills-server/web/console-view.mjs`, `snc-skills-client/web/file-proposals.mjs`, `snc-skills-client/web/model-provider-view.mjs` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/*.test.mjs`, `snc-skills-server/test/*.test.mjs`, `snc-skills-server/test/fixtures/command-routes.json` |

원본 커밋: snc-skills-client 38a0d53..f323e35 · snc-skills-server 2b43065..cabee80
