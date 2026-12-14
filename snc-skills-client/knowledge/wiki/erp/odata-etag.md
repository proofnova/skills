---
id: snc-erp-odata-etag
title: OData ETag와 조건부 변경
domain: erp
updated: 2026-11-14
source: https://docs.oasis-open.org/odata/odata/v4.01/odata-v4.01-part1-protocol.html ; https://help.sap.com/docs/abap-cloud/abap-rap
visibility: public
wiki: true
related: snc-erp-playbook, snc-erp-idempotent-posting
skills: snc-erp-idempotency
workflows: snc-erp
tags: 동시 수정,API 계약
---

# OData ETag와 조건부 변경

기준정보 또는 업무 엔터티의 오래된 값이 덮어써진다.

## SNC 적용 기준

서비스가 제공하는 ETag와 조건부 요청을 계약에 맞게 사용한다. 버전 불일치 응답은 재조회·사용자 병합으로 처리하며 무조건 재전송하지 않는다.

## 확인과 근거

동일 ETag로 두 수정을 보내 충돌을 검증한다. 실제 서비스 버전과 ETag 지원 여부를 먼저 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
