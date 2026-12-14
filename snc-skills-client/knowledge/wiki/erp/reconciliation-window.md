---
id: snc-erp-reconciliation-window
title: 마감 시각과 정합성 대사
domain: erp
updated: 2026-11-14
source: https://docs.oasis-open.org/odata/odata/v4.01/odata-v4.01-part1-protocol.html ; https://help.sap.com/docs/abap-cloud/abap-rap
visibility: public
wiki: true
related: snc-erp-playbook, snc-erp-batch-boundaries
skills: snc-erp-interface
workflows: snc-erp
tags: 정합성 대사,시간대
---

# 마감 시각과 정합성 대사

원천과 ERP를 서로 다른 시각의 결과로 비교한다.

## SNC 적용 기준

같은 회사·상태·통화·시간대·마감 시점으로 비교 범위를 고정한다. 건수·금액·업무 키·전표·취소를 각각 대사하고 지연 항목을 구분한다.

## 확인과 근거

대사 기준과 스냅샷 시각을 남기고 차이 원인을 누락·중복·반올림·취소·지연으로 분류한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
