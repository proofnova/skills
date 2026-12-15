---
id: snc-testing-failure-injection
title: 실패 주입과 재처리 테스트
domain: testing
updated: 2026-11-14
source: https://playwright.dev/docs/best-practices ; https://playwright.dev/docs/test-assertions
visibility: public
wiki: true
related: snc-testing-playbook, snc-testing-assertions
skills: snc-testing-evidence
workflows: snc-testing
tags: 재처리,멱등성
---

# 실패 주입과 재처리 테스트

정상 경로는 통과하지만 운영 장애 때 데이터가 불일치한다.

## SNC 적용 기준

타임아웃·응답 유실·권한 거부·부분 저장·중복 요청을 필요한 경계에 주입한다. 시험은 업무 키와 실제 저장 결과를 대조한다.

## 확인과 근거

재시작 후 성공 항목은 반복하지 않고 결과 불명 항목은 재조회하는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
