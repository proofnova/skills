---
id: snc-code-outbox
title: 동기화 Outbox와 재개
domain: code
updated: 2026-11-14
source: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html ; https://developer.mozilla.org/en-US/docs/Web/HTTP
visibility: public
wiki: true
related: snc-code-playbook, snc-code-transactions
skills: snc-code-refactor
workflows: snc-code
tags: 재처리,멱등성
---

# 동기화 Outbox와 재개

로컬 저장은 성공했지만 OpenViking 또는 ERP가 잠시 중단된다.

## SNC 적용 기준

로컬 성공을 보존하고 동기화 대기·진행·실패·확인 완료를 따로 기록한다. 고정 대상 키와 콘텐츠 해시로 재시도를 멱등하게 만든다.

## 확인과 근거

원격 중단 후 재시작해 미처리 항목만 전송하고 완료 증거가 없는 항목을 완료로 만들지 않는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
