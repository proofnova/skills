---
name: snc-knowledge-update
description: "SNC 검증 결과 중 재사용 가능한 기술 지식을 출처·버전과 함께 갱신한다."
---

# 지식 갱신 조각

SNC 검증 결과 중 재사용 가능한 기술 지식을 출처·버전과 함께 갱신한다.

## 입력

- 재사용할 기술 사실과 검증 근거
- 원문·버전·효력일
- 대상 문서 ID·공개 범위

## 수행

1. 작업 이력과 재사용 가능한 기술 사실을 구분한다
2. 기존 지식에 반영할 차이·출처·미검증 범위를 적는다
3. 원문 ID·관계·버전과 공개 가능한 값만 유지한다
4. 색인·해시·Wiki 적격성·동기화 상태를 별도로 확인한다

## 산출물과 인계

- 갱신 문서와 출처·관련 ID
- 색인/원격 저장 확인·남은 상태

다음 검토·인계 조각: [snc-work-orchestration](../snc-work-orchestration/SKILL.md).

## 통과 기준

- 미확인 사실이나 비밀 값을 공용 문서에 쓰지 않는다
- 로컬 파일 저장과 OpenViking 동기화 완료를 구분한다

## 실패·재개

동기화가 실패하면 로컬 원본과 실패 상태를 보존하고 원격 저장 완료를 주장하지 않는다.

## 점검 사례

버그 수정 교훈은 재현 조건과 수정 근거를 기술 지식으로 남기고 개인 세션 대화는 업무 이력에 둔다.

## 저장 위치와 명령

`SNC_DATA_BANK` 또는 인접 `ai-data-bank`를 사용한다. 데이터 뱅크에서 `python scripts/bank.py search "검색어"`, `python scripts/bank.py read <id>`로 조회한다. Linux에서는 `python3`를 사용한다. Wiki 기술 지식은 `scripts/knowledge_maps.py wiki-query`와 `wiki-lint`로 구분한다.
