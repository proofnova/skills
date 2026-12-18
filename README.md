# skills — 이번 반영

이번 반영 내용은 한 가지입니다.
- **업데이트해도 세션이 남음:** 파일을 업데이트할 때 명령 프롬프트 세션이 사라지던 문제를 고쳤습니다.

원본 커밋: snc-skills-client acefebc..92be707 · snc-skills-server 변경 없음(ffeaf10, offline 포함) · ai-data-bank 변경 없음(f1fd628)

이 저장소에는 이번에 바뀐 파일과 `snc-skills-server/offline/` 전체만 있습니다. 직전 반영까지 적용한 폴더 위에 같은 경로로 덮어쓰세요. 이번에 지워진 파일은 없고, 새 파일이 1개 있습니다(`test/records-location.test.mjs`).

**적용 순서:** 이번 버전은 처음 켤 때 앱 폴더에 있던 세션 기록을 옮깁니다. 그래서 이번 한 번은 앱 폴더를 지우지 말고 **덮어쓰기로** 적용한 뒤 앱을 한 번 켜 주세요. 그다음부터는 앱 폴더를 통째로 바꿔도 세션이 남습니다.

## 바뀐 것

### 세션 기록 위치 (`snc-skills-client/client-records.mjs`, `desktop.mjs`)

- **원인:**
  - 세션·대화 기록이 앱 폴더 안(`snc-skills-client/ai-data-bank/runtime/client-records`)에 있었습니다.
  - 그래서 앱 폴더를 지우고 새로 풀거나 통째로 바꾸는 업데이트를 하면 세션이 사라졌습니다.
  - 기록이 없으면 서버의 예전 기록을 새로 받아 와서, 세션이 처음 상태로 돌아간 것처럼 보였습니다.
- **수정:** 기록을 앱의 사용자 프로필 폴더에 둡니다. 업데이트는 이 폴더를 건드리지 않습니다.
  - Windows: `%APPDATA%\SNC Workspace Client Local\runtime\client-records`
  - Linux: `~/.config/SNC Workspace Client Local/runtime/client-records`
- **예전 기록 옮기기:**
  - 새 버전을 처음 켜면 앱 폴더에 있던 기록을 프로필로 한 번 옮깁니다.
  - 프로필에 이미 기록이 있으면 그대로 둡니다.
- **깨진 파일 되살리기:**
  - 기록을 열 때마다 사본(`records.backup.json`)을 만듭니다.
  - `records.json`이 깨져 있으면(복사 중 잘림 등) 이 사본으로 되살립니다.
- **그대로인 것:** 검색 색인과 프로젝트 지도 캐시는 지금처럼 `ai-data-bank`에 둡니다. 지워져도 다시 만듭니다.

### 시험 (`test/records-location.test.mjs`, `scripts/regression-app.mjs`, `README.md`)

- **단위 시험:**
  - 앱 폴더의 기록을 프로필로 옮깁니다.
  - 옮긴 뒤 앱 폴더를 통째로 지워도 세션이 남습니다.
  - 프로필에 이미 있는 기록은 덮지 않습니다.
  - 깨진 파일은 사본으로 되살립니다.
- **앱 회귀 시험:** 앱 폴더의 기록 폴더를 지우고 재시작해도 다음이 그대로입니다.
  - 세션 목록
  - 긴 대화(마지막 대화까지)

## 확인

- **테스트:** 클라이언트 단위 시험 232개와 앱 회귀 시험 33개가 모두 통과했습니다(Linux).
- **확인하지 못한 것:**
  - 실제 Windows PC에서 예전 기록을 옮기는 것
  - 회사 서버
