# SNC AI Data Bank

SNC의 **지식·스킬·업무 정의·업무 그래프·업무 기록·변경 이력과 로컬 OpenViking 데이터를 모두 보관하는 폴더**다. 저장 범위와 Git 공개 범위는 다르다.

| 위치 | 내용 | Git |
|---|---|---|
| knowledge/ | 기술 Wiki·실무 지식과 출처·관계 메타데이터 | 공개 가능 |
| `../snc-skills-client/knowledge/skills/` | 등록된 조각 스킬의 원문 | 공개 가능 |
| registry/ | 스킬 목록·전문 업무 5개와 필수 공통 업무·파이프라인 원본·확장 결과·구성 변경 이력 | 공개 가능 |
| workflows/ | 업무별 단계·스킬 문서 | 공개 가능 |
| graph/ | 문서·스킬·업무·개념·출처의 명시적 관계 | 공개 가능 |
| runtime/console/ | 명령 프롬프트 세션·실제 API 응답·암호화 키 참조; 원본 DB·설정은 동기화 제외 | 로컬 보관 |
| runtime/records/console/ | 키 설정 제외 대화·파일 작업 내보내기; private OpenViking 동기화 | 로컬 보관 |
| runtime/state.json | 실제 업무·revision별 상태·스킬 원문·변경 이벤트 | 로컬 보관 |
| runtime/records/ | OpenViking에 전송할 업무·변경 이력 문서 | 로컬 보관 |
| runtime/graph.json | 실제 업무·이력이 포함된 전체 그래프 | 로컬 보관 |
| .local/openviking-data/ | 로컬 OpenViking 원본·벡터·엔진 데이터 | 로컬 보관 |
| .local/models/ | 로컬 임베딩 모델 | 로컬 보관 |
| .local/openviking-env/ | 전용 Python 실행 환경 | 로컬 보관 |
| .local/profiles.json | 개인별 서버·계정·사용자·namespace·키 환경변수 이름 | 로컬 보관 |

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

## 로컬 OpenViking

로컬 서버 설정은 `.local/ov.conf`, 프로필은 `local`이다. 공식 OpenViking 0.5.5와 실제 GGUF 임베딩 모델을 전용 환경에 설치한다. 대시보드 실행·CLI 지시·대시보드 새 지시/업무 준비는 **이 서버를 먼저 기동하고 health·ready·접근 확인 후** 진행한다. 이미 실행 중인 자기 서버·감시는 재사용한다. 엔진 준비와 전체 자료 동기화 완료는 별도이며 감시는 백그라운드에서 동기화한다.

이 폴더에서 직접 준비하는 명령은 다음과 같다. `install`은 새 PC·OS 최초 한 번만 실행하며 다운로드가 필요하다. 현재 로컬 환경이 설치되어 있으면 `ensure`부터 실행한다. Linux에서는 `python` 대신 `python3`를 사용한다.

```bat
python -X utf8 scripts/local_runtime.py install
python -X utf8 scripts/local_runtime.py ensure
python -X utf8 scripts/local_runtime.py status
python -X utf8 scripts/local_runtime.py ensure --timeout 600
```

`ensure`는 준비가 끝나야 `status: READY`를 출력하고, 실패하면 오류 JSON과 종료 코드 1을 반환한다. `start`는 시작 요청만 하고 준비를 기다리지 않으므로 일반 실행은 `ensure`를 사용한다. `scripts/start-local.ps1`과 `start-local.sh`도 `ensure`를 호출한다. `status`는 재기동하지 않으며 `lastReady`는 과거 확인 기록이다. 준비 실패 로그는 `runtime/logs/server-error.log`·`watch-error.log`에 있다. 다른 포트 소유자를 강제 종료하거나 실행 중 잠금을 삭제하지 않는다. 대시보드·명령 프롬프트의 자세한 절차는 [SNC 실행 가이드](../snc-skills/README.md#최초-설치), 이전 설치·검색 증거는 [로컬 검증 기록](docs/LOCAL_STATUS.md)을 참고한다.

```powershell
python -X utf8 scripts/local_runtime.py ensure
python scripts/bank.py doctor --profile local
python scripts/bank.py sync --profile local --dry-run
python scripts/bank.py sync --profile local
python scripts/bank.py remote-search "ERP 중복 기표" --profile local
python scripts/bank.py remote-read viking://resources/snc/local/snc-erp-idempotent-posting.md --profile local
```

이 컴퓨터(127.0.0.1)의 OpenViking으로 `sync`하면 지식뿐 아니라 **스킬·업무·그래프·실제 업무 기록·변경 이벤트·전체 상태 원본**도 올린다. `sync --public`은 공개 자료만 전송한다. 이 컴퓨터가 아닌 서버에는 공개 지식·스킬만 보내며 업무·직원·프로젝트와 그 기록은 보내지 않는다. 파일 바이트를 multipart로 올리고 고정 URI·콘텐츠 해시로 변경분을 갱신한다. 성공을 확인한 자료만 체크포인트에 남긴다. 삭제 자료의 원격 잔존은 staleRemoteIds로 보고하며 자동 삭제하지 않는다.

로컬 설정은 `vectors_only`로 실제 임베딩과 원문 저장·검색을 사용한다. 생성 모델을 통한 요약·메모리 추출과 구분한다. 기본 로컬 모델은 bge-small-zh-v1.5-f16이며 512차원이다. 한국어 검색 품질은 검증 질의와 함께 확인해야 하며, 더 적합한 모델로 변경할 때에는 별도 인덱스를 만든다. 원문 전체 보존과 임베딩 입력 길이는 서로 다른 조건이다.

## 변경분 자동 동기화

```powershell
python scripts/watch.py --profile local --once
python scripts/watch.py --profile local --interval 20
```

실제 업무 상태·원문이 바뀌면 스킬·업무·지식·이력 전체 목록에서 변경분을 찾아 로컬 OpenViking에 동기화한다. `.local/sync-status.json`에 준비·진행·오류·확인 시각을 저장하고 대시보드가 표시한다. 서버가 중단되어도 runtime의 업무·이력 저장은 유지된다. 서버를 다시 켜면 미완료 자료를 재처리한다. 자동 Git pull·push는 하지 않는다.

## 개인별 연결

```powershell
python scripts/bank.py profile set personal --url http://127.0.0.1:1933 --account default --user your-name
python scripts/bank.py profile list
```

원격은 HTTPS와 해당 서버의 사용자용 키를 환경변수에 설정한다. 키 값은 프로필·Git·화면에 넣지 않는다. 계정·사용자·namespace를 분리하며 실제 보안 경계는 서버 인증·ACL이 강제한다. 원격 프로필에는 공개 지식·스킬만 동기화되고 업무·직원·프로젝트·이력은 보내지 않는다.

## 업무와 이력

대시보드 저장 API는 업무 상태와 변경 이벤트를 같은 원자적 파일에 보존한다. 최초 업무의 단계·연결 스킬·원문·해시를 저장하고, 각 변경 시점의 전체 상태를 이벤트로 남긴다. 이력 그래프는 현재 템플릿 대신 당시 revision을 사용한다. 오래된 기록에 원문이 없을 때는 동일 해시가 확인되는 원문만 복원하며 다른 원문을 당시 자료로 표시하지 않는다.

업무·증적은 runtime 안에, 연결·모델·벡터 DB는 .local 안에 모두 보관한다. 공개 파일은 Git으로 공유하고 비공개 runtime은 별도의 백업으로 운반한다. 모델·실행 환경은 새 PC에서 다시 준비하고 공개 원본과 보관한 runtime에서 재색인할 수 있다. 이 작업은 GitHub remote·push·배포를 수행하지 않는다.

운영 기록을 다른 OS로 옮길 때는 `python scripts/runtime_transfer.py export <ZIP>`으로 로컬 백업을 만든다. Linux에서는 `python3 scripts/runtime_transfer.py restore <ZIP>`으로 새 데이터 뱅크에 복원한다. 백업에는 업무·조직·대화·사용자별 기록, 등록 지문, 로컬 지식 지도와 분석 이력이 들어 있다. 키 파일·모델 설정·캐시·로그·OpenViking 실행 환경은 각 PC에서 관리한다. ZIP은 운영자 전용 경로로 옮기고, 복원 후 다른 OS의 절대 경로를 참조하는 프로젝트는 새 경로에서 다시 연결한다. [Ubuntu 전체 준비 가이드](../snc-skills-server/README.md#새-ubuntu-2404-pc에서-이전)

## 검증

```powershell
python -m unittest discover -s tests -v
python scripts/bank.py check
```

로컬 검색·해시·공개 범위·전체 inventory·관계 무결성·업무 이력과 HTTP 업로드/실패 복구를 검증한다. 모의 서버 통과와 실제 OpenViking 저장·검색 통과는 검증 기록에서 구분한다.

## 필수 공통 코어와 파이프라인

Desktop Agent는 독립 업무로 등록하지 않는다. 7단계·22개 기본 조각 구조의 공통 코어에서 상황별 화면 입력 아래 Desktop 지원 5개 조각을 제공한다. 반복 이벤트 5종과 양면 검토 계약은 같은 공통 소유자가 공유한다.

사용자 파이프라인의 canonical 원본은 registry/workflows.json이다. 확장 결과와 변경 이벤트도 같은 JSON에 저장하며 서버 재시작·refresh는 이를 기본값으로 덮어쓰지 않는다. 업무 준비 당시 구성은 runtime/state.json의 스냅샷으로 보존한다.


## 독립 지식 지도와 작업 전 분석

기본 지식 지도는 공통 필수 스킬 `snc-knowledge-wiki`의 Wiki이다. `wiki/config.json`에서 루트를 정하고 `wiki: true`인 기술 Markdown을 색인한다. 업무·운영 가이드를 포함한 전체 보관 문서는 그대로 유지한다. 지도에 업무·스킬·이력 객체를 혼합하지 않는다.

Graphify와 Graft는 각각 `knowledge-maps/graphify/`, `knowledge-maps/graft/`의 불변 revision 파일에 저장한다. `knowledge-maps/state.json`의 원자적 포인터로 현재 버전을 선택하며 두 지도는 한 분석에서 함께 공개된다. Wiki·업무·스킬·이력은 OpenViking 동기화 대상이다. 두 소스 지도와 분석 이력은 관리자 전용 로컬 자료로 보관하고 새 동기화·공개 목록에서 제외한다.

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

Python 3.10+와 Node 22.13+가 필요하다. 대시보드는 Windows `start.cmd`, Linux `bash start.sh` 또는 양쪽에서 `npm start`로 실행한다. 설치·시작 구현은 동일한 `scripts/local_runtime.py`를 공유한다.

| 동작 | Windows PowerShell | Linux bash |
|---|---|---|
| OpenViking 설치 | `./scripts/install-local.ps1` | `bash scripts/install-local.sh` |
| 로컬 준비 확인·자동 동기화 | `./scripts/start-local.ps1` | `bash scripts/start-local.sh` |
| 상태 | `python scripts/local_runtime.py status` | `python3 scripts/local_runtime.py status` |

Python 가상환경·네이티브 DB·모델은 체크아웃별 `.local`에 준비한다. Windows 가상환경을 Linux에서 재사용하지 말고 각 OS에서 설치한다. 개인 서버는 대시보드에서 별도 프로필로 구성한다. 공개 원본은 Git으로 이동할 수 있지만 실행환경과 개인 이력은 자동 공개하지 않는다. Linux에서 분석·저장·대시보드 API·셸 문법은 실제 WSL Ubuntu에서 검증했으며, Linux 네이티브 OpenViking 모델 설치·추론은 별도 검증 항목이다.


## 업무 품질과 캐시

69개 스킬은 입력·절차·산출물·통과 기준·실패/재개·구체적 점검 사례를 가진다. 전문 5개 업무는 공통 7단계를 공유하고 각 전문 5단계에 입출력·통과 기준·다음 인계 단계를 연결한다. 업무 템플릿 contentVersion 갱신은 사용자 파이프라인·등록 업무와 이전 업무 스냅샷을 보존한다.

응답 캐시 3일(적중 시 연장 없음), Wiki 색인/출처 검토 7일, Graphify/Graft 파생 캐시 7일 미사용 정리를 적용한다. 정책 원본은 policies/cache.json이며 설명은 knowledge/openviking/cache-policy.md에 있다. 원본 지식·지도 revision·업무 이력은 캐시 정리 대상이 아니다. 캐시 장애는 원본 조회를 막지 않는다.

로컬 exact 캐시는 실행 가능하며 자동 모델 연결은 NOT_CONNECTED, 의미 유사도 캐시는 평가 전 비활성이다. 캐시 신원은 전체 문맥·권한·모델/원본/스키마 버전을 포함하고 SHA-256 해시는 64자리 소문자 hex를 사용한다. 재사용 가능하고 검증 근거가 있는 응답만 저장한다. 일시 응답 원문은 Git 제외 runtime/cache/responses에 저장하며 검색 지식으로 자동 공개하지 않는다.

점검 명령은 snc-skills에서 npm run check, npm run audit, npm test, npm run test:bank, npm run test:ui다. 고객 ERP 실기표·현장 승인과 실제 외부 모델 연결은 별도 실제 결과가 있을 때만 완료로 판정한다.
