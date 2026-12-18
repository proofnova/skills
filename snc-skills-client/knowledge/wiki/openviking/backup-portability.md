---
id: snc-openviking-backup-portability
title: 원본·runtime·벡터의 백업과 이동
domain: openviking
updated: 2026-11-14
source: https://github.com/volcengine/OpenViking ; https://docs.openviking.ai/en/guides/01-configuration
visibility: public
wiki: true
related: openviking-integration, snc-openviking-health-readiness
skills: snc-knowledge-recall
workflows: 
tags: 통합 저장소,변경 이력
---

# 원본·runtime·벡터의 백업과 이동

다른 PC에서 동일 지식과 업무 이력을 복구한다.

## SNC 적용 기준

공개 자료는 Git으로 교환하고 runtime은 별도 승인된 백업으로 운반한다. 실행 중 벡터 DB는 공식 백업 조건을 따르며 필요 시 원본에서 재색인한다. 키·실행 환경은 PC별로 준비한다.

## 확인과 근거

깨끗한 환경에서 공개 원본 조회와 이력 복원을 각각 검증한다. 모델과 차원·버전 차이를 남긴다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
