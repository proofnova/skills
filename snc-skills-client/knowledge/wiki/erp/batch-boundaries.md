---
id: snc-erp-batch-boundaries
title: 배치·부분 실패와 원자성
domain: erp
updated: 2026-11-14
source: https://docs.oasis-open.org/odata/odata/v4.01/odata-v4.01-part1-protocol.html ; https://help.sap.com/docs/abap-cloud/abap-rap
visibility: public
wiki: true
related: snc-erp-playbook, snc-erp-codes-units
skills: snc-erp-process-map
workflows: snc-erp
tags: 원자성,재처리
---

# 배치·부분 실패와 원자성

대량 연계 일부만 성공했는데 전체가 실패로 표시된다.

## SNC 적용 기준

실제 서비스의 배치와 변경 집합의 원자성 경계를 확인한다. 항목별 요청 키·결과·재처리 지점을 남기고 성공 항목을 무조건 반복하지 않는다.

## 확인과 근거

중간 실패와 재시작을 주입해 항목별 결과·전표·중복 여부를 대조한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
