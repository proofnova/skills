# SNC AI Data Bank

명령 프롬프트 SQLite·API 설정은 runtime/console에, 키 설정을 제외한 대화 내보내기는 runtime/records/console에 둔다. corpus.inventory는 manifest에 선언한 대화만 비공개로 색인한다. 원본 SQLite·프로필·키 참조·일회성 파일 실행 scratch는 동기화하지 않는다. Wiki·공개 inventory에 대화를 넣지 않는다. 실제 API 대화·파일 작업 상태와 프로젝트·직원 업무 실행 완료를 구분한다.

검색 색인은 별도 엔진 없이 SQLite(`node:sqlite`, FTS5·BM25) 파일 `.local/search.db`로 관리한다. SNC 서버(`snc-skills-server/scripts/local-index.mjs`)가 시작할 때 이 폴더 전체를 `bank` 범위로 색인하고 30초마다 바뀐 문서만 다시 색인하며, Client 계정 기록은 45초마다 `tenant:<라이선스 ID>` 범위로 색인한다. 작업 지시 전에 로컬 엔진을 기동하는 선행 단계는 없다. 색인 상태는 `.local/sync-status.json`(`store: "sqlite"`)에 있고, 실패해도 서버를 막지 않는다. 자료 목록은 `python3 -X utf8 scripts/bank.py snapshot [--root PATH] [--tenant-records]`로 만들며 업로드하지 않는다. 수동 색인·검색은 `snc-skills-server`에서 `node scripts/local-index.mjs sync|search`를 쓴다.

이 폴더는 SNC의 지식·스킬·업무 정의·그래프·업무 기록·revision별 변경 이력 및 로컬 검색 색인 저장소다. 지식은 `knowledge/`, 스킬 원문은 `../snc-skills-client/knowledge/skills/`, 원본 정의는 `registry/`, 업무 문서는 `workflows/`, 공개 관계는 `graph/`에 둔다. 업무 상태·전체 이벤트·당시 스킬 원문·이력 그래프·증적은 `runtime/`에 보관한다. 검색 색인·색인 상태·개인 설정은 `.local/`에 둔다. 이전 `.local/openviking-data`, `models`, `openviking-env-*`는 더 쓰지 않으며 자동 삭제하지 않는다. runtime과 .local은 이 폴더 안에 보관하며 Git에서 제외한다.

지식을 조회할 때 `python scripts/bank.py search "검색어"`와 `read <id>`를 사용한다. 변경 시 문서 메타데이터 id·title·domain·updated·source·visibility를 유지하고 `python scripts/bank.py index`, `python scripts/bank.py check`를 실행한다. 실제 확인한 사실과 설계 예시·가정을 구분한다.

로컬 OpenViking은 더 설치·실행하지 않는다. `bank.py`의 profile·doctor·sync·remote-search·remote-read는 선택 사항인 외부 OpenViking 서버 프로필(서버 설정의 **외부 지식 서버 연결 (선택)**)에만 쓴다. `--public`을 지정하면 공개 자료만 전송한다. 이 컴퓨터가 아닌 서버에는 공개 지식·스킬만 보내고 업무·직원·프로젝트와 그 기록은 보내지 않는다. 원격 조회·동기화는 선택한 프로필의 서버·계정·namespace에만 수행한다. 원격 삭제는 자동화하지 않는다. 현재 작업은 GitHub push와 배포를 수행하지 않는다. 실제 수행한 이력만 기록하며 샘플 이력을 실제 운영 기록으로 생성하지 않는다.

Wiki 원문 루트는 wiki/config.json에 명시한다. wiki: true인 기술 지식만 snc-knowledge-wiki의 지도에 포함한다. Graphify 리소스 지도와 Graft 파일·심볼 지도는 knowledge-maps/에 불변 revision으로 저장하고 state.json의 원자적 포인터로 함께 공개한다. 분석 기록과 절대 대상 경로는 runtime/analysis/에, 비공개 이력과 함께 보관한다. 작업 전 분석 안내를 필수 제공하고 분석 ID·시각·대상·한계·지도 revision을 업무에 연결한다. 환경변수 값·자격 증명을 지도에 복사하지 않는다.

Windows는 python, Linux는 python3(3.10+)로 같은 scripts/*.py를 실행한다. 검색 색인 `.local/search.db`는 체크아웃별로 만들며 OS 사이에 옮기지 않는다.

캐시 정책은 policies/cache.json, 실행 구현은 scripts/cache_engine.py다. 응답은 생성부터 3일, hit로 연장하지 않는다. Wiki는 7일 색인 갱신·출처 검토, Graphify/Graft 파생 캐시는 7일 미사용 정리다. runtime/cache 하위의 만료 캐시만 정리하고 지식 원문·지도 revision·업무 이력은 지우지 않는다. 외부 원문 자동 재작성·자동 모델 연결·검증되지 않은 semantic hit는 실행하지 않는다.

Graft/Graphify 및 소스 분석 기록은 관리자 라이선스가 필요한 로컬 자료다. 공개·비공개 신규 동기화·색인 목록과 Git에서 제외한다. Wiki 및 업무·스킬 이력 색인은 기존 계약을 유지한다.
