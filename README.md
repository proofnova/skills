# skills

이번 반영에서 바뀐 파일만 담았습니다. 원래 경로 그대로이며, 오프라인 설치용 아티팩트(`snc-skills-server/offline/`)는 매번 함께 넣습니다.

원본 커밋: snc-skills-client f51ae8d → 12ebc6c (server 28a32c9, ai-data-bank 06c4b4a는 변경 없음)

## 적용 방법

받은 파일을 기존 작업 폴더의 같은 경로에 덮어씁니다. 앱이 켜져 있으면 끄고(트레이 포함) `snc-skills-server\start-with-client.cmd`(Linux는 `start-with-client.sh`)로 다시 실행합니다.

## 바뀐 파일

| 파일 | 변경 |
|---|---|
| `snc-skills-client/model-provider.mjs` | 작업 엔진은 Codex 하나(예전에 저장한 `snc`도 Codex로 읽음). 모델 ID가 비어 있으면 서버의 `/models`에서 골라 자동 등록 |
| `snc-skills-client/web/model-provider-view.mjs` | 설정 › AI API 연동에서 작업 엔진 칸을 없애고, 모델 ID 칸은 비워 두면 자동, 받은 모델 목록을 추천으로 표시 |
| `snc-skills-client/web/console-view.mjs` | 명령 프롬프트의 메시지는 항상 Codex 스레드로 감(`/대화 …`만 앱의 답변). "빠른 답변 중"만 보이던 문제 해결 |
| `snc-skills-client/test/model-provider.test.mjs` | 자동 등록·모델 선택 테스트 |
| `snc-skills-client/README.md` | 위 내용 설명 |
| `snc-skills-server/offline/*` | 오프라인 실행 환경과 검색 묶음(변경 없음, 매번 포함) |

## 모델 ID 자동 등록

모델 ID 칸을 비워 두고 **설정 저장**을 누르면 서버의 모델 목록을 받아 다음 순서로 고릅니다: 이전에 쓰던 모델(목록에 있으면) → Codex 모델 → GPT-5 모델 → 첫 텍스트 모델. 임베딩·음성·이미지 모델은 고르지 않습니다. 고를 모델이 없으면 이유를 보여 줍니다.

Codex CLI는 오프라인 묶음에 들어 있지 않습니다. 그 PC에 Codex 실행 파일이 없으면 작업 기록에 이유를 남기고 앱의 기본 에이전트로 진행합니다.
