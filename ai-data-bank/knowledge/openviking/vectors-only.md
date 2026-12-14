---
id: snc-openviking-vectors-only
title: 벡터 처리와 생성 요약의 구분
domain: openviking
updated: 2026-11-14
source: https://github.com/volcengine/OpenViking ; https://docs.openviking.ai/en/guides/01-configuration
visibility: public
wiki: true
related: openviking-integration, snc-openviking-local-embedding
skills: snc-knowledge-update
workflows: 
tags: 로컬 임베딩,OpenViking
---

# 벡터 처리와 생성 요약의 구분

원본 보관과 의미 검색은 필요하지만 생성 모델은 아직 없다.

## SNC 적용 기준

지원되는 vectors_only 처리 모드는 VLM 요약 생성을 건너뛰고 벡터를 만든다. 생성 요약·장기 메모리 추출까지 수행했다고 표시하지 않는다.

## 확인과 근거

원문 읽기·벡터 검색과 VLM 호출 유무를 각각 확인한다. 의미 검색용 임베딩도 실제 모델이어야 한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
