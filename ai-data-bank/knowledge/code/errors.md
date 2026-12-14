---
id: snc-code-errors
title: API 오류와 복구 가능성
domain: code
updated: 2026-11-14
source: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html ; https://developer.mozilla.org/en-US/docs/Web/HTTP
visibility: public
wiki: true
related: snc-code-playbook, snc-code-validation
skills: snc-code-debug
workflows: snc-code
tags: API 계약,오류 복구
---

# API 오류와 복구 가능성

네트워크 오류, 권한 거부와 업무 반려가 같은 메시지로 보인다.

## SNC 적용 기준

기술 오류와 업무 오류를 구분하고 상태 코드·오류 코드를 계약으로 정한다. 응답 유실은 실패 확정과 다르며 무조건 재전송하지 않는다.

## 확인과 근거

클라이언트가 잘못된 성공 표시를 하지 않고 재조회·수정·재시도를 적절히 제공하는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
