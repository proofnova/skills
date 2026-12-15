---
id: snc-version-sap-abap-platform
title: SAP ABAP Platform·ABAP Cloud 버전별 전환·검증
domain: erp
updated: 2026-11-15
source: https://help.sap.com/docs/abap-cloud;https://help.sap.com/doc/2b87656c4eee4284a5eb8976c0fe88fc/2025/en-US/CONV_OP2025.pdf;https://learning.sap.com/courses/learning-the-basics-of-abap-programming/understanding-abap_f23db09b-dc19-4e60-a7cb-f4d316124565
visibility: public
wiki: true
technology: sap
versionFamily: ABAP Platform·ABAP Cloud
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: JAVASCRIPT_PORTAL;PDF;HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-erp-process-map,snc-erp-interface,snc-erp-release-check,snc-erp-reconciliation
workflows: snc-erp,snc-testing
related: snc-version-sap,snc-version-java,snc-version-spring-boot,snc-version-kubernetes
tags: SAP,버전 호환성,마이그레이션
---

# SAP ABAP Platform·ABAP Cloud 버전별 전환·검증

SAP ABAP Platform·ABAP Cloud: 제품 release와 ABAP 언어 버전·released API 사용 범위를 구분한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 변경점과 적용 범위

제품 release와 ABAP 언어 버전·released API 사용 범위를 구분한다.

## 호환성 확인

classic ABAP과 ABAP Cloud의 허용 API·확장 모델을 확인한다.

## 전환 시 주의

기존 unreleased object 호출이 클라우드 확장에서 허용된다고 가정하지 않는다.

## 권장 검증 사례

1. ATC·released API 상태·RAP 권한·트랜잭션 경계를 검증한다.
2. 원장·재고·매출/매입 집계의 건수·금액·통화·기간을 전환 전후 대사한다.
3. RFC/OData/IDoc 중복·재시도·취소·권한 거부와 배치 선후 관계를 검증한다.

## SNC 적용 절차

1. 제품 edition·release·FPS/SPS·ABAP/SAP_BASIS·DB·add-on·인터페이스를 기록한다.
2. PAM·Maintenance Planner·대상 release Conversion/Upgrade Guide로 실제 지원 경로를 확인한다.
3. Readiness·Simplification Item·ATC·Business Partner/CVI·사용자 코드 영향을 확인한다.
4. 비운영 복제에서 합계·건수·전표·권한·배치·인터페이스와 다운타임을 검증한다.

## Windows·Linux 실행 환경

SAP 서버의 지원 OS/DB는 PAM 기준이다. Windows/Linux 클라이언트 스크립트 호환성과 SAP 서버 플랫폼 인증을 구분한다. RFC/HTTP 클라이언트·인증서·네이티브 SDK는 OS/CPU별 확인한다.

## 결과·실패 시 인계

edition/release·지원 경로·승인된 영향 분석·재무 대사·권한/SoD·재처리·복구 조건을 인계한다. 실 고객 설정·라이선스·지원 종료일은 고객 계약과 SAP 공식 권한 문서로 확인한다.

## 관련 기술

- [java](../java/index.md)
- [spring-boot](../spring-boot/index.md)
- [kubernetes](../kubernetes/index.md)

## 공식 근거와 갱신

- https://help.sap.com/docs/abap-cloud — JAVASCRIPT_PORTAL
- https://help.sap.com/doc/2b87656c4eee4284a5eb8976c0fe88fc/2025/en-US/CONV_OP2025.pdf — PDF
- https://learning.sap.com/courses/learning-the-basics-of-abap-programming/understanding-abap_f23db09b-dc19-4e60-a7cb-f4d316124565 — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
