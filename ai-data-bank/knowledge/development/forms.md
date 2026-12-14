---
id: snc-development-forms
title: 업무 폼과 오류 복구
domain: development
updated: 2026-11-14
source: https://developer.mozilla.org/en-US/docs/Web/HTTP ; https://www.w3.org/TR/WCAG22/
visibility: public
wiki: true
related: snc-development-playbook, snc-development-boundaries
skills: snc-development-implementation
workflows: snc-development
tags: 입력 검증,오류 복구
---

# 업무 폼과 오류 복구

ESH 신청·ERP 기준정보 입력처럼 긴 폼을 설계한다.

## SNC 적용 기준

필수 조건과 형식 오류를 입력 필드에 연결한다. 제출 중 상태를 구분하고, 오류 후 작성 내용을 유지한다. 서버 오류를 무조건 성공 화면으로 넘기지 않는다.

## 확인과 근거

필수 누락, 서버 오류, 중복 클릭과 재접속 상황에서 값과 오류가 유지되는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
