---
id: snc-code-validation
title: 입력의 형식·범위·의미 검증
domain: code
updated: 2026-11-14
source: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html ; https://developer.mozilla.org/en-US/docs/Web/HTTP
visibility: public
wiki: true
related: snc-code-playbook, snc-code-authorization
skills: snc-code-review
workflows: snc-code
tags: 입력 검증,상태 전이
---

# 입력의 형식·범위·의미 검증

JSON 값이 유효해도 업무상 허용되지 않는 전이가 요청된다.

## SNC 적용 기준

타입·길이·허용값 검증과 현재 업무 상태 검증을 나눈다. nullable과 빈 문자열을 구분하며 서버에서 신뢰 경계를 검사한다.

## 확인과 근거

배열 대신 객체, 음수·초과값, 알 수 없는 상태와 누락 필드가 명확히 거부되는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
