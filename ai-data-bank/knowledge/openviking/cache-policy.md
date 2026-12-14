---
id: snc-cache-policy
title: SNC 캐시 정책과 재사용 경계
domain: openviking
updated: 2026-11-14
source: SNC policies/cache.json ; docs/cache-policy-provenance.json
visibility: public
wiki: false
skills: snc-semantic-cache, snc-knowledge-wiki, snc-context-graph, snc-request-control
workflows: snc-common
tags: 캐시 정책,TTL,원본 보존
---

# SNC 캐시 정책과 재사용 경계

응답 캐시 TTL은 생성 시점 기준 3일이다. 적중해도 연장하지 않으며 만료된 응답은 재사용하지 않는다. Wiki 색인 갱신/출처 검토 주기는 7일이다. Graphify·Graft의 파생 조회 캐시는 7일 이상 미사용 시 정리한다. 원본 지식·불변 지도 revision·업무 이력은 캐시 정리 대상이 아니다.

정책 원본은 `policies/cache.json`, 데이터는 `runtime/cache`에 있다. 자동 유지 관리는 bank refresh/watch에서 실행한다. Wiki 색인은 원문에서 재생성하고 오래된 기술 출처는 검토 대기로 표시한다. 외부 웹 원문을 자동 수정하거나 최신 사실로 검증한 것으로 표시하지 않는다.

exact 캐시를 먼저 적용한다. account/user/namespace, 모델·revision, 시스템 프롬프트·도구 스키마 해시, corpus/index 버전, 임베딩 모델·차원·버전, locale, 정책·출력 스키마·생성 파라미터를 모두 키에 포함한다. 원문 프롬프트·응답·자격증명은 로그에 남기지 않는다. 개인정보·빠른 최신성·도구 부작용·창의적 생성·고위험 안전 판단은 기본 우회한다.

검증 근거를 가진 재사용 가능 응답만 저장한다. hit 후에도 현재 출력 스키마·권한·업무 범위를 대조한다. 입력 오류·캐시 장애는 원본 처리 경로로 우회하며 캐시 모듈은 모델을 호출하지 않는다. 현재 자동 모델 연결은 NOT_CONNECTED이고 semantic hit는 임계값·정밀도·false hit 평가 전 비활성이다. 실제 Redis·외부 임베딩·관리형 캐시를 실행했다고 표시하지 않는다.

CLI는 데이터 뱅크에서 실행한다. Windows는 python, Linux는 python3를 사용한다.

```
python scripts/cache_engine.py status
python scripts/cache_engine.py put --file reusable-request.json
python scripts/cache_engine.py get --file reusable-request.json
python scripts/cache_engine.py derive --source graft
python scripts/cache_engine.py maintain
python scripts/cache_engine.py invalidate --namespace snc-project --reason corpus-version-changed
```

put/get 입력은 cacheable=true, prompt, 완전한 identity를 요구한다. put에는 response, validated=true, validation.evidence가 추가로 필요하다. 응답 원문은 Git 제외된 runtime/cache/responses에만 저장한다. OpenViking에는 정책·관리 상태·이력과 원본 지도가 동기화되며 일시 응답 캐시 원문을 검색 지식으로 자동 공개하지 않는다. 원격 리소스 자동 삭제는 수행하지 않는다. 만료·무효화된 캐시를 지식 검색 결과에서 복구해 hit로 반환하지 않는다.

<!-- snc-cache-policy:begin -->

## 정책 원본 스냅샷

원본: policies/cache.json · SHA-256: 4c4bdffa7a9ec45cd04c71e4ab4629195bb69640acc5382d7c563d7ace081612

```json
{
  "schemaVersion": 1,
  "policyVersion": "snc-cache-v1",
  "response": {
    "ttlSeconds": 259200,
    "extendOnHit": false,
    "exactFirst": true,
    "requiredIdentity": [
      "account",
      "user",
      "namespace",
      "model",
      "modelRevision",
      "systemPromptHash",
      "toolSchemaHash",
      "corpusVersion",
      "indexVersion",
      "embeddingModel",
      "embeddingDimension",
      "embeddingVersion",
      "locale",
      "safetyPolicyVersion",
      "outputSchemaHash",
      "generationParameters"
    ],
    "bypassFlags": [
      "personalized",
      "requiresFreshness",
      "sideEffects",
      "safetyCritical",
      "creative",
      "containsSecrets"
    ],
    "semantic": {
      "enabled": false,
      "requireEvaluatedThreshold": true,
      "requireMetadataMatch": true,
      "requireCurrentValidation": true
    }
  },
  "wiki": {
    "indexRefreshSeconds": 604800,
    "sourceReviewSeconds": 604800,
    "autoRewriteSources": false
  },
  "derivedMaps": {
    "idleSeconds": 604800,
    "sources": [
      "graphify",
      "graft"
    ],
    "deleteCanonical": false
  },
  "projectLogs": {
    "ttlSeconds": 259200,
    "extendOnHit": false,
    "keyScope": [
      "account",
      "project",
      "folder",
      "relativeFilename"
    ],
    "maxBytesPerFile": 262144,
    "storage": "runtime/cache/project-logs"
  },
  "storage": {
    "response": "runtime/cache/responses",
    "derivedMaps": "runtime/cache/derived",
    "status": "runtime/cache/status.json",
    "eventLog": "runtime/cache/events.jsonl"
  },
  "failure": {
    "onCacheError": "BYPASS",
    "unconnectedModel": "NOT_CONNECTED",
    "maxRetries": 0
  },
  "logging": {
    "includePrompt": false,
    "includeResponse": false,
    "includeCredentials": false
  }
}
```

<!-- snc-cache-policy:end -->
