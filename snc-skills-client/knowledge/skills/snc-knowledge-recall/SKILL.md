---
name: snc-knowledge-recall
description: "SNC 업무 시작에 관련 기술 지식·업무 정의·이력을 필요한 범위만 검색한다."
---

# 지식 검색 조각

SNC 업무 시작에 관련 기술 지식·업무 정의·이력을 필요한 범위만 검색한다.

## 입력

- 현재 질문·업무 영역
- SNC_DATA_BANK 또는 인접 데이터 뱅크
- 지식 기준일·코드 버전

## 수행

1. 키워드·도메인·업무 키로 검색 범위를 좁힌다
2. Wiki 기술 지식과 업무/스킬/이력 조회를 구분한다
3. 필요한 원문만 읽고 출처·기준일·해시를 확인한다
4. 현재 질문에 사용한 근거와 적중 없음·미확인을 남긴다

## 산출물과 인계

- 사용한 문서 ID·원문 위치·출처
- 적용 판단·충돌·추가 조사 항목

다음 검토·인계 조각: [snc-work-orchestration](../snc-work-orchestration/SKILL.md).

## 통과 기준

- 검색 적중을 실제 요구 충족으로 간주하지 않는다
- 다른 업무의 비공개 이력을 공개 결과에 노출하지 않는다

## 실패·재개

OpenViking이 꺼져 있어도 허용된 로컬 색인을 조회하고 원격 검색 미실행을 별도로 표시한다.

## 점검 사례

wiki-query가 NO_RELEVANT_KNOWLEDGE이면 비슷한 제목을 근거로 만들지 않고 코드나 공식 원문을 추가 조사한다.

## 저장 위치와 명령

`SNC_DATA_BANK` 또는 인접 `ai-data-bank`를 사용한다. 데이터 뱅크에서 `python scripts/bank.py search "검색어"`, `python scripts/bank.py read <id>`로 조회한다. Linux에서는 `python3`를 사용한다. Wiki 기술 지식은 `scripts/knowledge_maps.py wiki-query`와 `wiki-lint`로 구분한다.
