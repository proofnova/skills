# skills

최근 변경된 파일만 원래 경로 그대로 올립니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

| 반영점 | 파일 |
|---|---|
| 브라우저 연결: 회사 프록시(`HTTP_PROXY`, `NODE_USE_ENV_PROXY=1`)가 있어도 이 PC 주소(127.0.0.1·localhost·::1)는 프록시를 거치지 않음(`NO_PROXY`에 자동 추가). 프록시가 작업 브라우저 연결을 가로채 전혀 연결되지 않던 문제 수정 | `snc-skills-client/browser-endpoint.mjs`, `snc-skills-client/desktop.mjs`, `snc-skills-server/setup-local.mjs`, `snc-skills-server/bootstrap.ps1`, `snc-skills-server/bootstrap.sh` |
| 프록시 환경에서도 사내 인증서 신뢰를 모델 연결에 적용(인증서 오류 수정) | `snc-skills-client/desktop.mjs`, `snc-skills-server/scripts/local-provider.mjs` |
| 작업 브라우저: Chrome·Edge·Playwright Chromium이 없거나 회사 정책으로 막히면 앱 내장 브라우저로 열기, 시작 대기 20초, 브라우저별 실패 이유 표시, 한 번 성공한 브라우저 우선. 접힌 브라우저 작업 화면에도 에이전트가 연 브라우저 수 표시 | `snc-skills-client/agent-browser.mjs`, `snc-skills-client/work-browser/`, `snc-skills-client/web/browser-view.mjs` |
| 간단한 업무 빠르게(업무·직원·프로젝트 공통): 짧은 질문·확인은 검토 단계 없이 모델 한 번으로 답변(예: 업무 단계 25초, 직원 담당 28초, 프로젝트 담당자 35초). `/빠르게`·`/꼼꼼히`로 직접 선택. 몇 줄 추가뿐인 작은 에이전트 변경은 추가 검토 생략 | `snc-skills-server/scripts/quality-harness.mjs`, `snc-skills-server/scripts/local-command-console.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/work-agent.mjs` |
| 새 세션 파일 삭제: 마지막 작업 폴더를 기억해 앱 재시작 후 새 세션도 그 폴더로 시작, 폴더 없이 파일 삭제를 요청하면 에이전트가 폴더를 묻고 처리, 삭제 제안은 「삭제 실행」 버튼 | `snc-skills-client/file-changes.mjs`, `snc-skills-client/web/work-command.mjs`, `snc-skills-client/web/console-view.mjs`, `snc-skills-client/web/console.css` |
| 설치 패키지: `.deb`에 빠졌던 `model-provider.mjs`·`command-history.mjs`와 `work-browser` 포함, 중복 항목 정리 | `snc-skills-client/packaging/build.sh`, `snc-skills-client/packaging/deb_from_zip.py` |
| 문서 | `snc-skills-client/README.md` |
| 테스트 | `snc-skills-client/test/`, `snc-skills-server/test/` |

원본 커밋: snc-skills-client af58058..53f5632 · snc-skills-server 6e4bce8..984c009
