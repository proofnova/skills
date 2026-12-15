---
id: snc-erp-playbook
title: SNC SAP·ERP 연계 지식
domain: erp
updated: 2026-11-14
source: https://snclabs.github.io/ ; SNC 전용 설계 기준
visibility: public
wiki: false
---

# SNC SAP·ERP 연계 지식

SNC는 SAP 및 기업 시스템 개발·운영을 소개한다. 실제 고객 모듈·회사 코드·환경은 제공된 자료에서 확인한다.

## 업무 시작

업무 이벤트 → 원천 문서 → 승인 → 전송 → ERP 처리 → 대사 → 취소/복구의 책임을 나눈다. SAP RFC/BAPI/IDoc/OData 등 실제 사용 채널을 확인하며 함수·필드 이름을 추정하지 않는다.

## 처리 기준

업무 키 기반 멱등 처리와 성공·실패·처리 중·결과 불명 상태를 구분한다. 응답 유실은 ERP 결과 조회 후 재처리한다. 통화·소수점·시간대·코드·단위 매핑을 명시한다.

## 확인과 기록

건수·금액·업무 키·전표·취소 상태를 동일 마감 시각으로 대사한다. 운영 기표와 데이터 수정은 현재 사용자 요청에 포함된 경우에 수행한다.
