---
id: openviking-integration
title: OpenViking 독립 연결과 지식 동기화
domain: openviking
updated: 2026-11-14
source: https://github.com/volcengine/OpenViking ; docs/en/api/02-resources.md ; docs/en/guides/04-authentication.md
visibility: public
wiki: false
---

# OpenViking 독립 연결과 지식 동기화

OpenViking은 지식·메모리·스킬을 viking:// 가상 파일 시스템에서 관리하는 별도 서비스다. 이 폴더는 지식·스킬·업무·이력의 통합 원본과 로컬 OpenViking 전체 데이터를 담는다. 공개 원본은 Git으로 관리하며 서버 실행 환경·모델·원본·벡터는 .local, 업무 기록·스냅샷·변경 이벤트는 runtime에 보관한다. 두 로컬 영역도 ai-data-bank 안에 있으며 Git에서 제외한다. 서버 없이도 bank.py search/read가 작동한다.

## 개별 프로필

`python scripts/bank.py profile set personal --url http://127.0.0.1:1933 --account default --user your-name`으로 개인 프로필을 만든다. 서버별 endpoint·account·user·namespace·API 키 환경변수 이름을 분리한다. API 키 값은 프로필이나 Git에 저장하지 않는다. dev 인증이 없는 localhost 서버도 지원하며 HTTPS 원격 연결은 사용자용 API 키를 사용한다. 최신 upstream의 api_key 모드에서 root 키는 테넌트 데이터 조회용 키가 아니다.

## HTTP 계약

- GET /health: 서비스 생존 여부. 인덱싱 준비나 데이터 접근 성공을 보장하지 않는다.
- GET /ready: 준비 상태. 실제 접근은 GET /api/v1/fs/ls?uri=... 로 확인한다.
- POST /api/v1/resources/temp_upload: multipart file 업로드 → result.temp_file_id.
- POST /api/v1/resources: temp_file_id, to, create_parent, wait:true 로 고정 URI 갱신. wait:true 완료 응답에서만 동기화 체크포인트를 저장한다.
- 인증은 X-API-Key, X-OpenViking-Account, X-OpenViking-User를 사용한다. 원격 서버의 신뢰·키·권한 모델은 운영자가 정한다.

클라이언트의 로컬 절대경로를 원격 서버에 보내면 원격 서버는 파일을 읽을 수 없다. 이 저장소의 동기화 도구는 파일 바이트를 업로드한다. namespace는 프로필별로 viking://resources/snc/<profile>를 기본 사용한다. profile 변경은 체크포인트에도 반영된다.

## 원본과 업데이트

Markdown 변경 → bank.py index → bank.py check → Git diff 검토 → 필요 시 bank.py sync --profile personal. 기본 동기화에는 스킬·업무·그래프·실제 업무 기록·변경 이력도 포함된다. 공개 자료만 전송하려면 --public을 지정한다. Git push는 수동이다. 삭제된 로컬 문서를 원격에서 자동 삭제하지 않으며 sync 결과의 stale 목록으로 알려준다. 원격 정리는 운영자가 접근·참조를 확인한 뒤 수행한다.

GitHub는 공개 원본을 운반하며 상시 OpenViking 서비스를 제공하지 않는다. 다른 PC에서 저장소를 clone하고 개인 프로필을 다시 만들면 같은 지식을 로컬 조회하거나 지정한 서버에 동기화할 수 있다.
