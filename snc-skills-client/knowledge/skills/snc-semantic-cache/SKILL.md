---
name: snc-semantic-cache
description: "SNC 이전 모델 결과 재사용 시 의미·권한·소스 버전과 무효화 조건을 확인한다."
---

# 캐시 적합성과 무효화

SNC 이전 모델 결과 재사용 시 의미·권한·소스 버전과 무효화 조건을 확인한다.

## 입력

- 현재 요구·모델 입력
- 이전 결과의 버전·해시·만료
- 캐시 도구 지원 여부

## 수행

1. 재사용할 요청의 의미·범위·출처·버전을 대조한다
2. 권한·입력·스키마·코드·요구 변경 시 관련 캐시를 무효화한다
3. 외부 상태를 바꾸는 명령과 결과 불명 응답을 캐시 재실행으로 대체하지 않는다
4. 실제 적중·미적중·미연결을 구분한다

## 산출물과 인계

- 재사용/무효화 판단과 키 근거
- 실제 적중 상태·재검증 조건

다음 검토·인계 조각: [snc-work-orchestration](../snc-work-orchestration/SKILL.md).

## 통과 기준

- 유사한 문장이 다른 권한·조직·버전 요청을 대신하지 않는다
- 캐시 미연결을 적중으로 꾸미지 않는다

## 실패·재개

캐시 기능이 없으면 정상 분석을 계속하고 미연결로 기록한다. 새 캐시 시스템을 임의로 구축하지 않는다.

## 점검 사례

목표는 같아도 사용자가 승인 규칙을 정정하면 이전 리뷰 결과와 관련 시험 통과를 재사용하지 않는다.


## 원본에서 적용한 SNC 캐시 정책

정책 원본은 SNC_DATA_BANK(또는 인접 ai-data-bank)의 policies/cache.json이다. 응답 TTL은 3일이며 hit는 만료 시각을 연장하지 않는다. Wiki 색인·출처 검토는 7일 주기, Graphify·Graft 파생 캐시는 7일 미사용 시 정리한다. 원본 지식·지도 revision·업무 이력은 삭제하지 않는다.

account/user/namespace, model/revision, systemPromptHash, toolSchemaHash, corpus/index 버전, embedding 모델/차원/버전, locale, safetyPolicyVersion, outputSchemaHash, generationParameters가 모두 일치해야 exact hit를 반환한다. 개인화·최신성·부작용·고위험·비밀 포함 응답은 우회한다. 검증되지 않은 응답은 저장하지 않으며 hit 후 현재 출력·권한도 다시 확인한다.

데이터 뱅크의 scripts/cache_engine.py get/put/maintain/invalidate를 사용한다. Windows는 python, Linux는 python3로 실행한다. 자동 모델 연결은 NOT_CONNECTED, 의미 유사도 hit는 평가 전 비활성이다. 외부 Redis·임베딩·관리형 캐시를 호출한 것으로 표시하지 않는다. 상세 계약은 knowledge/openviking/cache-policy.md에 있다.
