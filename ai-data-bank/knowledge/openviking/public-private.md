---
id: snc-openviking-public-private
title: 로컬 전체 보관과 Git 공개 범위
domain: openviking
updated: 2026-11-14
source: https://github.com/volcengine/OpenViking ; https://docs.openviking.ai/en/guides/01-configuration
visibility: public
wiki: false
related: openviking-integration, snc-openviking-unified-bank
skills: snc-knowledge-update
workflows: 
tags: 통합 저장소,변경 이력
---

# 로컬 전체 보관과 Git 공개 범위

모든 업무 데이터를 보관하면서 공개 저장소도 유지한다.

## SNC 적용 기준

전체 데이터의 저장 위치와 Git 추적 범위를 구분한다. runtime과 .local은 ai-data-bank 안에 보관하며 Git에서 제외한다. 공개 지식·스킬·업무 정의·공개 그래프는 버전 관리한다.

## 확인과 근거

Git 제외 규칙과 공개 inventory를 검사하고 민감정보 탐지에만 의존하지 않고 게시 diff를 검토한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
