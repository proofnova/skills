---
id: snc-erp-idempotent-posting
title: 중복 기표 방지와 결과 불명
domain: erp
updated: 2026-11-14
source: https://docs.oasis-open.org/odata/odata/v4.01/odata-v4.01-part1-protocol.html ; https://help.sap.com/docs/abap-cloud/abap-rap
visibility: public
wiki: true
related: snc-erp-playbook, snc-erp-business-keys
skills: snc-erp-interface
workflows: snc-erp
tags: 멱등성,재처리
---

# 중복 기표 방지와 결과 불명

ERP가 접수했지만 응답이 끊겼다.

## SNC 적용 기준

성공·실패·진행 중·결과 불명을 구분한다. 결과 불명은 업무 키로 ERP 처리 결과를 조회한 뒤 재시도나 수동 복구로 보낸다.

## 확인과 근거

응답 유실 후 같은 요청을 재실행해 전표가 추가 생성되지 않는지 샌드박스에서 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
