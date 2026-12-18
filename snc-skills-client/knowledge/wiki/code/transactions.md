---
id: snc-code-transactions
title: 저장 원자성과 부분 실패
domain: code
updated: 2026-11-14
source: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html ; https://developer.mozilla.org/en-US/docs/Web/HTTP
visibility: public
wiki: true
related: snc-code-playbook, snc-code-errors
skills: snc-code-api-contract
workflows: snc-code
tags: 원자성,변경 이력
---

# 저장 원자성과 부분 실패

업무 상태는 바뀌었지만 이력이나 전송 요청이 누락될 수 있다.

## SNC 적용 기준

상태·이력·전송 대기 항목을 같은 트랜잭션 또는 원자적 파일로 저장한다. 외부 전송을 로컬 트랜잭션의 성공과 혼동하지 않는다.

## 확인과 근거

저장 직전·직후·외부 전송 전에 실패를 주입하고 복구 후 누락이나 중복이 없는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
