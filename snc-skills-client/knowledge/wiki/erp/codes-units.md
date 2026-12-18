---
id: snc-erp-codes-units
title: 기준 코드와 단위 매핑
domain: erp
updated: 2026-11-14
source: https://docs.oasis-open.org/odata/odata/v4.01/odata-v4.01-part1-protocol.html ; https://help.sap.com/docs/abap-cloud/abap-rap
visibility: public
wiki: true
related: snc-erp-playbook, snc-erp-decimal-money
skills: snc-erp-release-check
workflows: snc-erp
tags: 기준정보,API 계약
---

# 기준 코드와 단위 매핑

동일한 코드가 시스템별로 다른 의미를 가진다.

## SNC 적용 기준

회사·플랜트·자재·거래처·단위의 소유 시스템과 유효기간을 명시한다. 코드 미등록과 폐기·대체를 구분하고 임의 기본 코드로 전송하지 않는다.

## 확인과 근거

유효기간 경계와 미등록 코드, 단위 환산과 취소의 역환산을 점검한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
