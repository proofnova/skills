# skills

**전체 묶음입니다.** 회사 PC에서 12/11 이전 서버 코드가 남아 `local_runtime.py`를 찾지 못하는 문제를 없애려고, 세 저장소의 현재 코드 전체를 담았습니다. 다음 반영부터는 다시 바뀐 파일만 담습니다.

원본 커밋: snc-skills-client ee32aa4, snc-skills-server 52d3c59(offline 포함), ai-data-bank 06c4b4a

## 적용 방법

1. SNC Workspace를 완전히 끕니다.
2. 기존 작업 폴더의 `snc-skills-server`, `snc-skills-client` 폴더를 **통째로 지우고**(덮어쓰기 말고) 이 묶음의 같은 폴더로 바꿉니다. 덮어쓰기만 하면 옛 파일(예: `snc-skills-server\scripts\runtime.mjs`)이 남습니다.
3. `ai-data-bank`는 업무 기록이 들어 있으면 그대로 두고, `scripts` 폴더와 루트 파일만 이 묶음으로 바꿉니다. 새로 설치하는 PC는 폴더째 씁니다.
4. `snc-skills-server\start-with-client.cmd`로 실행합니다. 예전에 설치 EXE(예: `C:\SNC`)로 만든 바탕 화면·시작 메뉴 바로 가기는 쓰지 마세요. 그 EXE는 12/04 코드를 다시 풀어 같은 오류를 냅니다. 이 묶음에는 EXE(`dist/`)를 넣지 않았습니다.

확인: 아래 명령이 아무것도 출력하지 않으면 옛 코드가 남아 있지 않은 것입니다.

```
findstr /s /m /c:"local_runtime" snc-skills-server\*.mjs snc-skills-client\*.mjs
```

## 들어 있는 것

| 폴더 | 내용 |
|---|---|
| `snc-skills-server` | 서버 전체(창 없이 실행, 앱 종료 시 서버 종료 포함)와 `offline/` 오프라인 실행 환경·검색 묶음. 설치 EXE(`dist/`)는 제외 |
| `snc-skills-client` | 앱 전체(Codex 작업 엔진, 마우스 스웜, 명령 프롬프트 대기열 포함) |
| `ai-data-bank` | 지식 뱅크 전체(`local_runtime.py`는 12/11에 없어졌고 SQLite 검색으로 바뀜) |
