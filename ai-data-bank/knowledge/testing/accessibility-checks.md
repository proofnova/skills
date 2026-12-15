---
id: snc-testing-accessibility-checks
title: 자동 접근성 검사와 수동 확인
domain: testing
updated: 2026-11-14
source: https://playwright.dev/docs/best-practices ; https://playwright.dev/docs/test-assertions
visibility: public
wiki: true
related: snc-testing-playbook, snc-testing-state-machines
skills: snc-testing-unit-integration
workflows: snc-testing
tags: 접근성,검증 근거
---

# 자동 접근성 검사와 수동 확인

axe 검사 결과만으로 모든 사용성을 판단하려 한다.

## SNC 적용 기준

자동 검사로 대비·이름·구조 문제를 찾고 키보드·포커스·읽기 순서는 수동 확인한다. 3D 지도에는 동일 데이터를 탐색할 목록 대안을 제공한다.

## 확인과 근거

모달·검색·그래프 상세·이력을 키보드로 열고 닫으며 선택 상태가 전달되는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
