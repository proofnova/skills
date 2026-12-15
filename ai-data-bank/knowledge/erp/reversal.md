---
id: snc-erp-reversal
title: 취소·역분개와 원본 연결
domain: erp
updated: 2026-11-14
source: https://docs.oasis-open.org/odata/odata/v4.01/odata-v4.01-part1-protocol.html ; https://help.sap.com/docs/abap-cloud/abap-rap
visibility: public
wiki: true
related: snc-erp-playbook, snc-erp-reconciliation-window
skills: snc-erp-idempotency
workflows: snc-erp
tags: 취소 전표,감사 이력
---

# 취소·역분개와 원본 연결

이미 기표한 업무를 로컬 데이터 삭제로 취소한다.

## SNC 적용 기준

원본 전표와 취소·역분개 결과를 연결한다. 기간·권한·후속 업무 의존성은 해당 ERP 규칙을 확인한다. 로컬 삭제가 ERP 취소를 의미하지 않는다.

## 확인과 근거

기표 후 취소·취소 응답 유실·재취소·닫힌 기간의 경로를 샌드박스에서 검증한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
