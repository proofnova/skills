---
id: snc-testing-locators
title: 안정적인 UI 대상 선택
domain: testing
updated: 2026-11-14
source: https://playwright.dev/docs/best-practices ; https://playwright.dev/docs/test-assertions
visibility: public
wiki: true
related: snc-testing-playbook, snc-testing-risk-based
skills: snc-testing-unit-integration
workflows: snc-testing
tags: 접근성,대상 식별
---

# 안정적인 UI 대상 선택

작은 레이아웃 변경으로 브라우저 테스트가 자주 깨진다.

## SNC 적용 기준

역할과 접근 가능한 이름 등 사용자 의미에 가까운 대상을 우선한다. 중복 이름이면 컨테이너나 역할 범위를 좁힌다.

## 확인과 근거

화면 문맥이 다른 동일 이름 버튼과 동적으로 생성된 항목에서도 의도한 대상을 선택하는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
