---
id: snc-testing-isolation
title: 테스트 데이터와 실행 환경 격리
domain: testing
updated: 2026-11-14
source: https://playwright.dev/docs/best-practices ; https://playwright.dev/docs/test-assertions
visibility: public
wiki: true
related: snc-testing-playbook, snc-testing-locators
skills: snc-testing-browser
workflows: snc-testing
tags: 테스트 격리,검증 근거
---

# 테스트 데이터와 실행 환경 격리

브라우저 테스트가 실제 업무 기록을 오염시킬 수 있다.

## SNC 적용 기준

임시 저장소·계정·샌드박스를 사용하고 테스트가 만든 데이터만 정리한다. 모의 서버와 실연동 결과를 분리해 보고한다.

## 확인과 근거

시험 전후 실제 runtime과 개인 프로필이 변경되지 않았는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
