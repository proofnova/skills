---
id: snc-openviking-local-embedding
title: API 키 없는 로컬 임베딩
domain: openviking
updated: 2026-11-14
source: https://github.com/volcengine/OpenViking ; https://docs.openviking.ai/en/guides/01-configuration
visibility: public
wiki: true
related: openviking-integration, snc-openviking-upload-protocol
skills: snc-knowledge-recall
workflows: 
tags: OpenViking,로컬 임베딩
---

# API 키 없는 로컬 임베딩

외부 모델 API 없이 로컬 자료 검색을 준비한다.

## SNC 적용 기준

공식 local 임베딩 공급자와 실제 GGUF 모델을 사용한다. 모델 경로·차원·CPU 의존성을 명시하고 같은 인덱스에 다른 차원의 벡터를 섞지 않는다.

## 확인과 근거

실제 임베딩 출력·차원과 검색 결과를 확인한다. 설치 실패·서버 생존·검색 성공을 서로 구분한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
