# skills

이번 반영점에서 바뀐 파일만 원래 경로 그대로 올립니다. 이전 반영점의 파일은 지웠습니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

## 2026-12-14 15:40

| 반영점 | 파일 |
|---|---|
| Codex 엔진에서는 모든 메시지를 Codex로 보냅니다. 작업 폴더가 없으면 폴더를 묻고, 앱 자체 답변은 `/대화`로 시작할 때만 씁니다 | `snc-skills-client/web/console-view.mjs` |
| Codex(작업 에이전트)가 일하는 중에 보낸 지시도 대기열에 쌓였다가, 작업이 끝나면 같은 대화로 이어서 보냅니다(Codex의 대기 메시지와 같음) | `snc-skills-client/web/console-view.mjs` |
| 대기열 항목의 버튼은 바로 보내기(↑)·수정(✎)·삭제(✕)이며, 테두리와 배경 없는 아이콘으로 표시합니다. 바로 보내기는 작업 중이면 작업의 다음 단계로 전달하고, 앱 답변 중이면 답변을 멈추고 먼저 보냅니다 | `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css` |

원본 커밋: snc-skills-client 055940f..24d61d7
