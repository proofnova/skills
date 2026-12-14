# skills

이번 반영점에서 바뀐 파일과, 오프라인 설치에 필요한 아티팩트(`snc-skills-server/offline/` 전체)를 원래 경로 그대로 올립니다. 이전 반영점의 파일은 지웠습니다. 설치된 작업 폴더(예: `C:\SNC`)의 같은 경로에 덮어쓰고, 앱과 서버를 완전히 종료한 뒤 `snc-skills-server\start-with-client.cmd`로 다시 실행하세요.

## 2026-12-14 15:50

| 반영점 | 파일 |
|---|---|
| 오프라인 의미 검색: 검색 모델과 ONNX 런타임을 오프라인 묶음에 넣었습니다. bootstrap이 처음 실행될 때 `.snc-tools\search`에 풀고, 앱과 서버는 `node_modules`나 모델이 없으면 여기서 불러옵니다. 인터넷 없이도 의미 검색이 됩니다 | `snc-skills-client/semantic.mjs`, `snc-skills-server/bootstrap.ps1`, `snc-skills-server/bootstrap.sh`, `snc-skills-server/setup-local.mjs` |
| 검색 묶음 빌드: 모델(공통 85MB), Linux x64 런타임(18MB), Windows x64 런타임(29MB)을 45MB 조각과 SHA-256으로 `offline/`에 추가합니다. `build-offline.sh`가 마지막에 실행합니다 | `snc-skills-server/packaging/build-offline-search.sh`, `snc-skills-server/packaging/build-offline.sh` |
| 오프라인 아티팩트 전체: 실행 환경(Node.js·Python·Electron, Linux/Windows 각 약 210MB)과 검색 묶음. 조각 파일은 bootstrap이 `parts.txt`의 SHA-256으로 확인한 뒤 합쳐서 풉니다 | `snc-skills-server/offline/` (parts.txt, .gitignore, .gitattributes, runtime-linux-x64.tar.gz.001–005, runtime-windows-x64.tar.gz.001–005, search-model.tar.gz.001–002, search-linux-x64.tar.gz.001, search-windows-x64.tar.gz.001) |

원본 커밋: snc-skills-client 24d61d7..f51ae8d · snc-skills-server 409e3ff..28a32c9 (offline/은 28a32c9 기준 전체)

오프라인 PC에서는 Windows의 경우 `snc-skills-server\bootstrap.ps1`, Linux의 경우 `bash snc-skills-server/bootstrap.sh`를 한 번 실행하면 실행 환경과 검색 묶음이 `.snc-tools`에 풀립니다. Windows에서 푸는 과정은 이 반영에서 직접 실행해 보지 못했습니다. Linux는 빈 작업 폴더에서 확인했습니다.
