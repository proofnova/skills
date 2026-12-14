# SNC AI Data Bank

SNC의 **지식·스킬·업무 정의·업무 그래프·업무 기록·변경 이력과 로컬 검색 색인을 모두 보관하는 폴더**다. 저장 범위와 Git 공개 범위는 다르다.

| 위치 | 내용 | Git |
|---|---|---|
| knowledge/ | 기술 Wiki·실무 지식과 출처·관계 메타데이터 | 공개 가능 |
| `../snc-skills-client/knowledge/skills/` | 등록된 조각 스킬의 원문 | 공개 가능 |
| registry/ | 스킬 목록·전문 업무 5개와 필수 공통 업무·파이프라인 원본·확장 결과·구성 변경 이력 | 공개 가능 |
| workflows/ | 업무별 단계·스킬 문서 | 공개 가능 |
| graph/ | 문서·스킬·업무·개념·출처의 명시적 관계 | 공개 가능 |
| runtime/console/ | 명령 프롬프트 세션·실제 API 응답·암호화 키 참조; 원본 DB·설정은 동기화 제외 | 로컬 보관 |
| runtime/records/console/ | 키 설정 제외 대화·파일 작업 내보내기; 로컬 검색 색인 대상(비공개) | 로컬 보관 |
| runtime/state.json | 실제 업무·revision별 상태·스킬 원문·변경 이벤트 | 로컬 보관 |
| runtime/records/ | 검색 색인에 넣는 업무·변경 이력 문서 | 로컬 보관 |
| runtime/graph.json | 실제 업무·이력이 포함된 전체 그래프 | 로컬 보관 |
| .local/search.db | SQLite 전문 검색 색인(`bank`, `tenant:<라이선스 ID>` 범위) | 로컬 보관 |
| .local/sync-status.json | 색인 상태·오류·확인 시각(`store: "sqlite"`) | 로컬 보관 |
| .local/profiles.json | 선택. 외부 지식 서버 프로필(서버·계정·사용자·namespace·키 환경변수 이름) | 로컬 보관 |

이전 버전이 만든 `.local/openviking-data/`, `.local/models/`, `.local/openviking-env-*/` 폴더는 더 쓰지 않으므로 지워도 된다. 자동으로 지우지는 않는다.

## 서버 없이 조회·관리

Python 3.10 이상, 표준 라이브러리만으로 아래 기능을 사용할 수 있다.

```powershell
python scripts/bank.py check
python scripts/bank.py search "작업허가"
python scripts/bank.py read snc-erp-idempotent-posting
python scripts/bank.py inventory
python scripts/bank.py inventory --public
python scripts/bank.py refresh --skills-root ../snc-skills
```

지식 Markdown 변경은 `index` 또는 `refresh`로 목록·요약·해시를 갱신한다. `refresh`는 명시적인 frontmatter·업무 정의를 근거로 관계 그래프와 업무 문서를 갱신한다. 스킬 원문은 클라이언트의 `knowledge/skills`에서 직접 읽는다. 다른 위치를 쓰려면 `SNC_SKILLS_SOURCE`에 절대 경로를 지정한다. 확인되지 않은 의미 관계나 가짜 업무 이력을 생성하지 않는다. `inventory`는 runtime을 포함하고 `--public`은 공개 파일만 보여 준다.

## 로컬 검색 색인

검색 색인은 별도 서버 없이 Node.js 22.13+에 들어 있는 SQLite(`node:sqlite`, FTS5 전문 검색·BM25 순위)로 만든다. 색인 파일은 `.local/search.db`다. 포트를 열지 않고 Python 패키지·임베딩 모델도 쓰지 않는다. 한국어는 조사가 붙어도 찾도록 두 글자씩 겹친 조각으로 색인하고, 그 밖의 단어는 그대로 두고 어간(porter)으로 맞춘다. 색인 코드는 `../snc-skills-client/search-index.mjs`, 서버 쪽 실행은 `../snc-skills-server/scripts/local-index.mjs`다.

- SNC 서버가 시작되면 지식·스킬·업무·registry·그래프·runtime 기록을 포함한 이 폴더 전체를 `bank` 범위에 색인한다. 이후 30초마다 백그라운드에서 바뀐 문서만 다시 색인한다. 전체 379건 색인은 Python 목록 작성을 포함해 약 0.65초 걸렸다.
- 각 Client 계정의 서버 기록(`runtime/client-tenants/<라이선스 ID>/bank`)은 45초마다 같은 파일의 `tenant:<라이선스 ID>` 범위에 색인한다.
- 상태·오류·확인 시각은 `.local/sync-status.json`에 `store: "sqlite"`로 저장하고 대시보드가 표시한다. 색인이 실패해도 그 기록만 남기고 서버는 계속 동작한다. 서버가 중단되어도 runtime의 업무·이력 저장은 유지되며, 다시 켜면 전체를 다시 색인한다. 자동 Git pull·push는 하지 않는다.

색인할 자료 목록은 이 폴더의 Python 스크립트가 만든다. `snapshot`은 index.json·corpus를 갱신하고 파일 경로가 있는 기록을 출력하며, 아무것도 업로드하지 않는다. Linux에서는 `python` 대신 `python3`를 사용한다.

```bat
python -X utf8 scripts/bank.py snapshot
python -X utf8 scripts/bank.py snapshot --root <데이터 뱅크 경로> --tenant-records
```

직접 색인하거나 검색할 때는 `snc-skills-server`에서 실행한다.

```text
node scripts/local-index.mjs sync [--bank PATH]
node scripts/local-index.mjs search "검색어" [--bank PATH] [--tenant 라이선스ID]
```

## 외부 지식 서버 연결(선택)

필요하면 별도로 운영하는 외부 OpenViking 서버에 자료를 올리고 조회할 수 있다. 로컬 검색에는 필요 없으며, 서버 설정 화면에서는 **외부 지식 서버 연결 (선택)**으로 표시된다. `bank.py`의 `profile`·`doctor`·`sync`·`remote-search`·`remote-read`는 이 외부 서버 프로필에만 쓴다.

```powershell
python scripts/bank.py profile set personal --url "<외부 OpenViking 서버 주소>" --account default --user your-name
python scripts/bank.py profile list
python scripts/bank.py doctor --profile personal
python scripts/bank.py sync --profile personal --dry-run
python scripts/bank.py sync --profile personal
python scripts/bank.py remote-search "ERP 중복 기표" --profile personal
```

원격은 HTTPS와 해당 서버의 사용자용 키를 환경변수에 설정한다. 키 값은 프로필·Git·화면에 넣지 않는다. 계정·사용자·namespace를 분리하며 실제 보안 경계는 서버 인증·ACL이 강제한다. 이 컴퓨터가 아닌 서버에는 공개 지식·스킬만 보내며 업무·직원·프로젝트와 그 기록은 보내지 않는다. `sync --public`은 공개 자료만 전송한다. 파일 바이트를 multipart로 올리고 고정 URI·콘텐츠 해시로 변경분을 갱신한다. 성공을 확인한 자료만 체크포인트에 남긴다. 삭제 자료의 원격 잔존은 staleRemoteIds로 보고하며 자동 삭제하지 않는다. 이전 로컬 OpenViking 설치·검색 기록은 [로컬 검증 기록](docs/LOCAL_STATUS.md)에 남아 있다.

## 업무와 이력

대시보드 저장 API는 업무 상태와 변경 이벤트를 같은 원자적 파일에 보존한다. 최초 업무의 단계·연결 스킬·원문·해시를 저장하고, 각 변경 시점의 전체 상태를 이벤트로 남긴다. 이력 그래프는 현재 템플릿 대신 당시 revision을 사용한다. 오래된 기록에 원문이 없을 때는 동일 해시가 확인되는 원문만 복원하며 다른 원문을 당시 자료로 표시하지 않는다.

업무·증적은 runtime 안에, 연결 설정·검색 색인은 .local 안에 모두 보관한다. 공개 파일은 Git으로 공유하고 비공개 runtime은 별도의 백업으로 운반한다. 검색 색인은 옮기지 않으며, 새 PC에서 서버를 시작하면 공개 원본과 보관한 runtime으로 다시 만든다. 이 작업은 GitHub remote·push·배포를 수행하지 않는다.

운영 기록을 다른 OS로 옮길 때는 `python scripts/runtime_transfer.py export <ZIP>`으로 로컬 백업을 만든다. Linux에서는 `python3 scripts/runtime_transfer.py restore <ZIP>`으로 새 데이터 뱅크에 복원한다. 백업에는 업무·조직·대화·사용자별 기록, 등록 지문, 로컬 지식 지도와 분석 이력이 들어 있다. 키 파일·모델 설정·캐시·로그·검색 색인은 각 PC에서 관리한다. ZIP은 운영자 전용 경로로 옮기고, 복원 후 다른 OS의 절대 경로를 참조하는 프로젝트는 새 경로에서 다시 연결한다. [Ubuntu 전체 준비 가이드](../snc-skills-server/README.md#새-ubuntu-2404-pc에서-이전)

## 검증

```powershell
python -m unittest discover -s tests -v
python scripts/bank.py check
```

로컬 검색·해시·공개 범위·전체 inventory·관계 무결성·업무 이력과 HTTP 업로드/실패 복구를 검증한다. 외부 지식 서버 업로드는 모의 서버로 검증하며, 실제 외부 서버 저장·검색 통과와 구분한다.

## 필수 공통 코어와 파이프라인

Desktop Agent는 독립 업무로 등록하지 않는다. 7단계·22개 기본 조각 구조의 공통 코어에서 상황별 화면 입력 아래 Desktop 지원 5개 조각을 제공한다. 반복 이벤트 5종과 양면 검토 계약은 같은 공통 소유자가 공유한다.

사용자 파이프라인의 canonical 원본은 registry/workflows.json이다. 확장 결과와 변경 이벤트도 같은 JSON에 저장하며 서버 재시작·refresh는 이를 기본값으로 덮어쓰지 않는다. 업무 준비 당시 구성은 runtime/state.json의 스냅샷으로 보존한다.


## 독립 지식 지도와 작업 전 분석

기본 지식 지도는 공통 필수 스킬 `snc-knowledge-wiki`의 Wiki이다. `wiki/config.json`에서 루트를 정하고 `wiki: true`인 기술 Markdown을 색인한다. 업무·운영 가이드를 포함한 전체 보관 문서는 그대로 유지한다. 지도에 업무·스킬·이력 객체를 혼합하지 않는다.

Graphify와 Graft는 각각 `knowledge-maps/graphify/`, `knowledge-maps/graft/`의 불변 revision 파일에 저장한다. `knowledge-maps/state.json`의 원자적 포인터로 현재 버전을 선택하며 두 지도는 한 분석에서 함께 공개된다. Wiki·업무·스킬·이력은 검색 색인 대상이다. 두 소스 지도와 분석 이력은 관리자 전용 로컬 자료로 보관하고 새 동기화·공개 목록에서 제외한다.

작업 전에 대시보드 업무 준비 화면의 **작업 전 시스템 분석 안내**를 확인하고 프로젝트 폴더를 지정해 분석한다. 작성 중인 업무 입력은 유지되며 분석 ID·시각·두 지도 revision·해시를 업무에 연결한다. 미실행이면 요청문과 이력에 미실행 상태를 표시한다. CLI에서는 데이터 뱅크에서 다음을 실행한다(Windows `python`, Linux `python3`).

```
python scripts/analyze.py --root ../snc-skills --project SNC --admin-license "<관리자 라이선스 경로>"
python scripts/knowledge_maps.py wiki-query "API 권한" --limit 5
python scripts/knowledge_maps.py wiki-lint
python scripts/knowledge_maps.py --admin-license "<관리자 라이선스 경로>" import --source graft --file exported-files.json --project SNC --revision 0
python scripts/knowledge_maps.py --admin-license "<관리자 라이선스 경로>" import --source graphify --file exported-resources.json --project SNC --revision 0
```

파일·심볼·정적 의존 참조는 Graft, API·패키지·환경변수 이름·설정 키·자산은 Graphify에 자동 분리한다. 기본 엔진은 `snc-static-analysis`이며 대상 코드를 실행하지 않는다. Python AST와 JavaScript 리터럴/선언을 추출하므로 동적 호출·런타임 자원을 완전하게 복원하지 않는다. 외부 Graft·Graphify 엔진 실행과는 구분한다. 실제 외부 도구 결과 JSON도 해당 탭으로 별도 가져올 수 있다(nodes/edges 배열, 상대 경로, 4 MiB·5000객체·15000관계 제한).

## Windows와 Linux 실행

Python 3.10+와 Node 22.13+가 필요하다. 대시보드는 Windows `start.cmd`, Linux `bash start.sh` 또는 양쪽에서 `npm start`로 실행한다. 검색 색인은 SNC 서버가 시작될 때 자동으로 만들므로 별도 설치·시작 단계가 없다.

| 동작 | Windows PowerShell | Linux bash |
|---|---|---|
| 자료 목록 갱신 | `python -X utf8 scripts/bank.py snapshot` | `python3 -X utf8 scripts/bank.py snapshot` |
| 색인 갱신(`snc-skills-server`에서) | `node scripts/local-index.mjs sync` | `node scripts/local-index.mjs sync` |
| 색인 상태 | `.local/sync-status.json` | `.local/sync-status.json` |

검색 색인 `.local/search.db`는 체크아웃별로 만들며 OS 사이에 옮길 필요가 없다. 외부 지식 서버는 대시보드에서 별도 프로필로 구성한다(선택). 공개 원본은 Git으로 이동할 수 있지만 색인과 개인 이력은 자동 공개하지 않는다. Linux에서 분석·저장·대시보드 API·셸 문법은 실제 WSL Ubuntu에서 검증했다.


## 업무 품질과 캐시

69개 스킬은 입력·절차·산출물·통과 기준·실패/재개·구체적 점검 사례를 가진다. 전문 5개 업무는 공통 7단계를 공유하고 각 전문 5단계에 입출력·통과 기준·다음 인계 단계를 연결한다. 업무 템플릿 contentVersion 갱신은 사용자 파이프라인·등록 업무와 이전 업무 스냅샷을 보존한다.

응답 캐시 3일(적중 시 연장 없음), Wiki 색인/출처 검토 7일, Graphify/Graft 파생 캐시 7일 미사용 정리를 적용한다. 정책 원본은 policies/cache.json이며 설명은 knowledge/openviking/cache-policy.md에 있다. 원본 지식·지도 revision·업무 이력은 캐시 정리 대상이 아니다. 캐시 장애는 원본 조회를 막지 않는다.

로컬 exact 캐시는 실행 가능하며 자동 모델 연결은 NOT_CONNECTED, 의미 유사도 캐시는 평가 전 비활성이다. 캐시 신원은 전체 문맥·권한·모델/원본/스키마 버전을 포함하고 SHA-256 해시는 64자리 소문자 hex를 사용한다. 재사용 가능하고 검증 근거가 있는 응답만 저장한다. 일시 응답 원문은 Git 제외 runtime/cache/responses에 저장하며 검색 지식으로 자동 공개하지 않는다.

점검 명령은 snc-skills에서 npm run check, npm run audit, npm test, npm run test:bank, npm run test:ui다. 고객 ERP 실기표·현장 승인과 실제 외부 모델 연결은 별도 실제 결과가 있을 때만 완료로 판정한다.
