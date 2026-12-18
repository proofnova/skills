---
id: snc-version-cncf
title: CNCF 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://www.cncf.io/projects/
visibility: public
wiki: true
technology: cncf
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-cncf-sandbox,snc-version-cncf-incubating,snc-version-cncf-graduated,snc-version-cncf-supply-chain,snc-version-kubernetes,snc-version-prometheus,snc-version-harbor,snc-version-argo
tags: CNCF,버전 호환성,마이그레이션
---

# CNCF 버전별 지식 목차·호환성

CNCF의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. CNCF는 단일 실행 제품 버전이 아니다. 프로젝트 성숙도·landscape·보안 공급망과 실제 제품 릴리스를 분리한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| Sandbox | 초기 생태계 프로젝트를 탐색하는 단계이며 제품 운영 적합성은 별도 평가한다. | [Sandbox](sandbox.md) |
| Incubating | 프로젝트 성숙도를 나타내는 단계이며 해당 버전의 기능·지원 상태와 다르다. | [Incubating](incubating.md) |
| Graduated | 졸업 단계는 생태계 성숙도 판단 자료로 사용하며 개별 설치의 검증을 대체하지 않는다. | [Graduated](graduated.md) |
| 공급망·프로젝트 선정 | 프로젝트 출처와 버전·이미지 digest·서명·SBOM을 연결해 관리한다. | [공급망·프로젝트 선정](supply-chain.md) |

## SNC 적용 절차

1. 요구 기능·실제 프로젝트·버전·성숙도·라이선스·운영 주체를 기록한다.
2. 공식 project page·보안 정책·release·호환성 표를 확인한다.
3. PoC에서 장애·복구·가시성·데이터 이동성과 자원 비용을 비교한다.
4. 공급망·이미지 서명·SBOM·권한·업데이트 책임을 운영 계약으로 정한다.

## Windows·Linux 실행 환경

프로젝트의 OS 지원과 컨트롤플레인·worker·클라이언트 지원을 분리한다. Windows 지원이 없는 서버는 Linux 또는 문서상 지원 플랫폼에 배치한다.

## 결과·실패 시 인계

성숙도 확인일·평가 대상 버전·운영 책임·보안 업데이트·대체/철수 조건을 인계한다. CNCF 단계만으로 SLA나 안전성이 보장되지는 않는다.

## 관련 기술

- [kubernetes](../kubernetes/index.md)
- [prometheus](../prometheus/index.md)
- [harbor](../harbor/index.md)
- [argo](../argo/index.md)

## 공식 근거와 갱신

- https://www.cncf.io/projects/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
