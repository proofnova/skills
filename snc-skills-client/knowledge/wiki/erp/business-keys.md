---
id: snc-erp-business-keys
title: ERP 업무 키와 상관관계
domain: erp
updated: 2026-11-14
source: https://docs.oasis-open.org/odata/odata/v4.01/odata-v4.01-part1-protocol.html ; https://help.sap.com/docs/abap-cloud/abap-rap
visibility: public
wiki: true
related: snc-erp-playbook
skills: snc-erp-process-map
workflows: snc-erp
tags: 업무 키,멱등성
---

# ERP 업무 키와 상관관계

원천 업무·연계 요청·ERP 전표를 연결할 수 없다.

## SNC 적용 기준

원천 시스템·업무 키·버전·연계 요청 ID와 ERP 결과 키를 보존한다. 요청 UUID만으로 업무상 동일 요청을 판별하지 않는다.

## 확인과 근거

한 업무의 수정·취소·재전송과 서로 다른 업무의 우연한 동일 필드를 구분한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
