---
id: snc-version-sap
title: SAP 버전별 지식 목차·호환성
domain: erp
updated: 2026-11-15
source: https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE;https://help.sap.com/doc/2b87656c4eee4284a5eb8976c0fe88fc/2025/en-US/CONV_OP2025.pdf;https://learning.sap.com/courses/learning-the-basics-of-abap-programming/understanding-abap_f23db09b-dc19-4e60-a7cb-f4d316124565
visibility: public
wiki: true
technology: sap
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: JAVASCRIPT_PORTAL;PDF;HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-erp-process-map,snc-erp-interface,snc-erp-release-check,snc-erp-reconciliation
workflows: snc-erp,snc-testing
related: snc-version-sap-ecc-6,snc-version-sap-s4-1511-1709,snc-version-sap-s4-1809-1909,snc-version-sap-s4-2020-2022,snc-version-sap-s4-2023,snc-version-sap-s4-2025,snc-version-sap-public-edition,snc-version-sap-abap-platform,snc-version-java,snc-version-spring-boot,snc-version-kubernetes
tags: SAP,버전 호환성,마이그레이션
---

# SAP 버전별 지식 목차·호환성

SAP의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. ECC 6.0/EHP·S/4HANA 온프레미스/Private·Public Edition·ABAP Platform을 분리한다. 제품 연도와 EHP·FPS·SPS·클라우드 release 번호는 서로 다르다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| ECC 6.0·EHP0–8 | ECC와 S/4HANA는 같은 제품 버전 번호가 아니며 EHP는 설치 구성과 분리해 확인한다. | [ECC 6.0·EHP0–8](ecc-6.md) |
| S/4HANA 1511·1610·1709 | 초기 S/4HANA 계열은 대상 release별 simplification과 데이터 모델 전환을 확인한다. | [S/4HANA 1511·1610·1709](s4-1511-1709.md) |
| S/4HANA 1809·1909 | 버전별 Upgrade Guide·Simplification Item을 현재 구성에 맞게 적용한다. | [S/4HANA 1809·1909](s4-1809-1909.md) |
| S/4HANA 2020·2021·2022 | 연간 release 계열의 차이는 각 release feature scope·업그레이드 가이드로 확인한다. | [S/4HANA 2020·2021·2022](s4-2020-2022.md) |
| S/4HANA 2023 | 2023 Conversion Guide와 Upgrade Guide는 원본 시스템 유형에 따라 분리 사용한다. | [S/4HANA 2023](s4-2023.md) |
| S/4HANA 2025 | 2025 계열은 해당 edition/release의 공식 문서·PAM으로 범위와 지원 경로를 확인한다. | [S/4HANA 2025](s4-2025.md) |
| S/4HANA Cloud Public Edition | Public Edition의 release 번호·표준 확장·정기 업데이트는 온프레미스 연도 계열과 다르다. | [S/4HANA Cloud Public Edition](public-edition.md) |
| ABAP Platform·ABAP Cloud | 제품 release와 ABAP 언어 버전·released API 사용 범위를 구분한다. | [ABAP Platform·ABAP Cloud](abap-platform.md) |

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

- https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE — JAVASCRIPT_PORTAL
- https://help.sap.com/doc/2b87656c4eee4284a5eb8976c0fe88fc/2025/en-US/CONV_OP2025.pdf — PDF
- https://learning.sap.com/courses/learning-the-basics-of-abap-programming/understanding-abap_f23db09b-dc19-4e60-a7cb-f4d316124565 — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
