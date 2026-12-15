---
id: snc-testing-state-machines
title: 상태 전이 행렬 테스트
domain: testing
updated: 2026-11-14
source: https://playwright.dev/docs/best-practices ; https://playwright.dev/docs/test-assertions
visibility: public
wiki: true
related: snc-testing-playbook, snc-testing-failure-injection
skills: snc-testing-plan
workflows: snc-testing
tags: 상태 전이,권한
---

# 상태 전이 행렬 테스트

ESH 허가나 승인 업무의 조합이 많다.

## SNC 적용 기준

허용 전이와 금지 전이를 역할·현재 상태·버전·시간 조건으로 정의한다. 화면 버튼뿐 아니라 서버 전이도 시험한다.

## 확인과 근거

불법 전이, 만료, 중지 후 재개, 자기 승인과 동시에 일어난 변경을 점검한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
