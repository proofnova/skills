---
id: snc-testing-risk-based
title: 업무 위험 기반 테스트 설계
domain: testing
updated: 2026-11-14
source: https://playwright.dev/docs/best-practices ; https://playwright.dev/docs/test-assertions
visibility: public
wiki: true
related: snc-testing-playbook
skills: snc-testing-plan
workflows: snc-testing
tags: 인수 조건,회귀 검증
---

# 업무 위험 기반 테스트 설계

모든 경우를 같은 수준으로 시험하기 어려운 변경이다.

## SNC 적용 기준

데이터 손실·중복 기표·잘못된 승인처럼 영향이 큰 불변 조건을 먼저 고른다. 구현 구조보다 사용자와 업무 결과를 검증한다.

## 확인과 근거

완료 조건별 테스트와 제외 이유를 연결하고 단위·통합·UI 검증의 역할을 구분한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
