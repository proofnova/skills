---
id: snc-erp-decimal-money
title: 통화·수량과 소수점 정밀도
domain: erp
updated: 2026-11-14
source: https://docs.oasis-open.org/odata/odata/v4.01/odata-v4.01-part1-protocol.html ; https://help.sap.com/docs/abap-cloud/abap-rap
visibility: public
wiki: true
related: snc-erp-playbook, snc-erp-odata-etag
skills: snc-erp-reconciliation
workflows: snc-erp
tags: 금액 정밀도,정합성 대사
---

# 통화·수량과 소수점 정밀도

자바스크립트 실수 연산 때문에 대사 차이가 발생한다.

## SNC 적용 기준

금액·수량의 스케일과 반올림 위치를 명세로 정한다. 문자열·정수 최소단위·Decimal 등 실제 계약에 맞는 표현을 사용하고 표시 형식과 계산 값을 구분한다.

## 확인과 근거

소수점 경계·큰 값·음수·세금·통화별 자릿수를 원천과 ERP에서 같은 기준으로 대조한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
