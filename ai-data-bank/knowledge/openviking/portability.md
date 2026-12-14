---
id: bank-portability
title: 어디서든 사용하는 지식 업데이트 흐름
domain: openviking
updated: 2026-11-14
source: SNC 저장소 운영 설계
visibility: public
wiki: false
---

# 어디서든 사용하는 지식 업데이트 흐름

이 폴더는 독립 저장소로 옮겨도 동작한다. Python 3.10 이상만 있으면 추가 패키지 없이 index, check, search, read를 실행한다. 경로는 스크립트 위치를 기준으로 계산한다.

새 PC: ai-data-bank 저장소 clone → `python scripts/bank.py check` → `python scripts/bank.py search 작업허가` → `python scripts/bank.py read snc-esh-playbook`. SNC 대시보드에서 다른 위치를 사용하려면 SNC_DATA_BANK를 이 폴더의 절대경로로 설정한다.

지식 추가: knowledge/<domain> 아래 Markdown에 id, title, domain, updated(YYYY-MM-DD), source, visibility: public을 작성한다. 원문 근거와 미확인 조건을 구분한다. index를 재생성하고 check로 중복 ID·메타데이터·해시·공개 범위를 검증한다. commit/push 전에 diff를 검토한다. 이 작업은 GitHub에 push하지 않았다.

동기화: 개인 프로필을 만들고 doctor로 서비스·접근 권한을 확인한 후 sync --dry-run으로 대상을 검토한다. sync는 등록된 지식·스킬·업무·그래프와 runtime의 실제 업무·변경 이벤트·상태 원본을 업로드한다. 실행 환경·API 키·모델 바이너리를 다시 지식 자료로 전송하지 않는다. runtime과 .local도 이 폴더 안에 보관하지만 Git에서는 제외한다. 다른 PC에서 수정된 원본을 받으려면 Git pull을 수행한다. 자동 pull·자동 push·상시 업데이트 서비스는 포함하지 않는다.
