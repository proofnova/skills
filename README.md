# skills

최근 변경된 파일만 원래 경로 그대로 올립니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

| 반영점 | 파일 |
|---|---|
| AI API 연결을 Codex provider 방식으로: 서버 과부하(5xx·408)·끊긴 연결·답변 전에 끊긴 스트림은 점점 길게 기다리며 다시 요청(Retry-After 우선), 거절된 요청(400·401·403·404)은 다시 보내지 않음. 문맥 한도 초과는 따로 알림. 서버가 받지 않는 선택 항목·temperature·max_tokens는 빼거나 바꿔 다시 보내고 기억. `<think>` 생각은 답변에서 제외 | `snc-skills-client/model-provider.mjs`, `snc-skills-server/scripts/local-provider.mjs` |
| 설정에 추론 강도(minimal~xhigh) 추가, 에이전트·대화마다 프롬프트 캐시 키 | `snc-skills-client/web/model-provider-view.mjs`, `snc-skills-client/client-records.mjs`, `snc-skills-server/web/console-view.mjs`, `snc-skills-server/scripts/local-command-console.mjs` |
| 작업 에이전트: Codex 패치 형식(여러 파일 추가·수정·이동·삭제를 한 번에, 하나라도 안 맞으면 변경 없음), 한 파일 여러 곳 수정, 수정 결과에 바뀐 줄 번호 표시, 문맥 한도를 넘으면 앞 단계를 줄여 이어 감 | `snc-skills-client/work-agent.mjs` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/`, `snc-skills-server/test/provider-resilience.test.mjs` |

원본 커밋: snc-skills-client 5f52321..93f754e · snc-skills-server fc7ba0b..cb109ce
