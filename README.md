# skills

이번 반영에서 바뀐 파일만 담았습니다. 원래 경로 그대로이며, 오프라인 설치용 아티팩트(`snc-skills-server/offline/`)는 매번 함께 넣습니다.

원본 커밋: snc-skills-client 486ddf8 → 023d16f (server 28a32c9, ai-data-bank 06c4b4a는 변경 없음)

## 적용 방법

받은 파일을 기존 작업 폴더의 같은 경로에 덮어씁니다. 앱이 켜져 있으면 트레이까지 완전히 끄고 `snc-skills-server\start-with-client.cmd`(Linux는 `start-with-client.sh`)로 다시 실행합니다.

## 주요 변경

- **중지는 입력창 버튼 하나로**: 대화창에 따로 붙던 Codex 작업·브라우저 작업의 "중지" 버튼을 없앴습니다. 작업 중에 입력이 비어 있으면 입력창 오른쪽 버튼이 ■ 중지 아이콘이 되고, 무언가 입력하면 보내기(대기열에 넣고 끝나면 이어서 보냄)로 바뀝니다. Esc도 같은 중지입니다.

## 바뀐 파일

| 파일 | 변경 |
|---|---|
| `snc-skills-client/web/console-view.mjs` | 대화 답변·Codex 작업·브라우저 작업 중지를 입력창 버튼과 Esc로 통일, 대화창 중지 버튼 제거 |
| `snc-skills-server/offline/*` | 오프라인 실행 환경과 검색 묶음(변경 없음, 매번 포함) |
