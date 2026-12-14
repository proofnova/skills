# SNC 로컬 OpenViking 검증

2026-11-14 Windows 로컬에서 설치·실행·저장·조회·검색을 실제 확인했다.

| 항목 | 확인 결과 |
|---|---|
| 공식 서버 | OpenViking 0.5.5 |
| 로컬 임베딩 | llama-cpp-python 0.3.36, bge-small-zh-v1.5-f16 GGUF |
| 실제 출력 | 512차원 벡터 생성 확인 |
| 의존성 | pip check: No broken requirements found |
| 서버 주소 | http://127.0.0.1:1933 |
| 생존·준비·계정 접근 | health / ready / access 모두 OK |
| 전체 자료 | 132개 동기화, 변경 대기 0개, staleRemoteIds 0개 |
| 공개 등록 자료 | 지식 70개, 스킬 32개, 업무 6개와 registry·그래프를 포함한 112개 |
| 실제 업무·이력 | 이번 구축 작업 2건, 변경 이벤트 16개, 상태·전체 그래프 포함 |
| 전체 그래프 | 객체 230개, 명시적 관계 727개 |
| 마지막 대조 | 2026-11-14 18:08 KST READY 및 dry-run unchanged 132, pending [] |

## 실제 저장·검색 근거

`bank.py doctor --profile local`로 서버·준비·테넌트 접근을 구분해 확인했다. `snc-erp-idempotent-posting` 자료를 실제 OpenViking에서 다시 읽었으며 652자의 본문이 로컬 원문과 일치했다. 검색 질의 `ERP 중복 기표 응답 유실`은 ERP 업무·연계·재처리 스킬과 ERP 지식의 실제 Viking URI를 반환했다. 콘솔 표시와 실제 Unicode 데이터를 대조했으며 조회 결과에 대체 문자 U+FFFD가 없음을 확인했다.

처음 기동 때 로컬 컬렉션 이름에 하이픈을 사용할 수 없어 `snc_local_context`로 수정했다. 임베딩 입력 한도는 공식 스키마의 `embedding.max_input_tokens`에 둔다. 업로드는 `args.parse_mode: no_split`로 원문 단위를 유지한다. 네이티브 파서는 resource root를 디렉터리로 만들 수 있으므로 remote-read는 root와 파일 URI를 모두 처리한다. 이것을 모의 서버만으로 통과했다고 보고하지 않고 실제 서버에서 확인했다.

실제 원문 조회·검색 응답과 동기화 체크포인트는 `.local/`에 보관한다. 자격증명 값을 문서나 Git에 저장하지 않는다. 마지막 완료 이벤트까지 동기화한 뒤 dry-run 대기 항목이 없음을 확인했다.

## 저장 위치

스킬·업무·지식·그래프는 ai-data-bank의 skills, registry, workflows, knowledge, graph에 보관한다. 실제 업무·스킬 원문 스냅샷·revision별 변경 이벤트는 runtime/state.json, 전송 문서는 runtime/records에 보관한다. 서버 원본·벡터·엔진 데이터는 `.local/openviking-data`, 모델은 `.local/models`, 전용 실행 환경은 `.local/openviking-env`에 있다. 모두 ai-data-bank 안에 있으며 runtime과 .local은 Git에서 제외된다.

## 실행과 자동 갱신

PowerShell에서 `scripts/start-local.ps1`을 실행한다. 서버와 20초 간격의 전체 자료 변경분 동기화 작업을 로컬 백그라운드로 실행한다. 이미 실행 중인 서비스와 동기화 작업은 중복 실행하지 않는다. 상태는 `.local/sync-status.json`, 로그는 runtime/logs에서 확인한다. PC 재부팅 뒤에는 다시 실행해야 하며 자동 Git push나 인터넷 공개 서비스는 설정하지 않았다.

## 범위

실제 로컬 임베딩·벡터 검색·원문 저장 모드다. 생성 모델에 의한 요약·장기 메모리 추출은 실행하지 않는다. 외부 모델 API 키나 외부 모델 호출을 사용하지 않았다. 모델의 한국어 검색 품질 전체를 보장하는 평가는 수행하지 않았으며 위의 실제 질의·원문 대조를 검증 근거로 남긴다.
