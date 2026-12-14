# skills

SNC Workspace 전체 묶음입니다. 아래 세 저장소의 main을 그대로 담았습니다(git으로 관리되는 파일 전체). 오프라인 설치에 필요한 실행 환경과 검색 묶음(`snc-skills-server/offline/`)도 포함합니다.

| 폴더 | 원본 저장소 · 커밋 |
|---|---|
| `snc-skills-client` | snclabs/snc-skills-client · f51ae8d |
| `snc-skills-server` | snclabs/snc-skills-server · 28a32c9 |
| `ai-data-bank` | snclabs/ai-data-bank · 06c4b4a |

이전 기록은 2026-12-14에 정리했습니다. 이 커밋 하나가 전체입니다.

## 설치 (오프라인 가능)

1. 세 폴더를 한 작업 폴더(예: `C:\SNC`) 안에 나란히 둡니다.
2. 처음 한 번 bootstrap을 실행합니다.
   - Windows: `snc-skills-server\bootstrap.ps1`
   - Linux: `bash snc-skills-server/bootstrap.sh`
3. bootstrap이 `snc-skills-server/offline/`의 조각 파일을 `parts.txt`의 SHA-256으로 확인한 뒤 `.snc-tools`에 풉니다.
   - `.snc-tools/runtime`: 실행 환경(Node.js·Python·Electron)
   - `.snc-tools/search`: 검색 묶음(의미 검색 모델과 ONNX 런타임)
   
   인터넷 없이도 앱과 서버, 의미 검색이 동작합니다.
4. 그 뒤로는 `snc-skills-server\start-with-client.cmd`(Linux는 `start-with-client.sh`)로 서버와 앱을 함께 실행합니다.

## 이번 반영의 주요 변경

- 로컬 검색: SQLite FTS5와 다국어 의미 검색(multilingual-e5-small)을 앱·서버 안에서 실행합니다. OpenViking은 쓰지 않습니다.
- 명령 프롬프트:
  - 작업 중 대기열(바로 보내기·수정·삭제)
  - 보내기·중지 버튼 하나로 통합
  - Codex 엔진은 이 PC의 Codex 로그인으로 실행하며, Codex와 같은 대화를 보여 줍니다
- MCP & API: Nexus Repository 연결 형식
- 파일 지도·리소스 지도: 다국어·인프라 분석, 에이전트에 지도 요약 전달
- 효율: 모델은 필요할 때만 올리고, 서버는 뱅크가 바뀐 때만 다시 스캔합니다
- 오프라인: 검색 모델과 ONNX 런타임을 묶음에 포함했습니다

Windows에서 오프라인 묶음을 푸는 과정은 이번 반영에서 직접 실행해 보지 못했습니다. Linux는 빈 작업 폴더에서 확인했습니다.
