---
id: snc-version-harbor
title: Harbor 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://goharbor.io/docs/2.14.0/administration/upgrade/
visibility: public
wiki: true
technology: harbor
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-harbor-1-10,snc-version-harbor-2-0-2-5,snc-version-harbor-2-6-2-8,snc-version-harbor-2-9-2-10,snc-version-harbor-2-11-2-14,snc-version-jenkins,snc-version-kubernetes,snc-version-argo,snc-version-redis,snc-version-cncf
tags: Harbor,버전 호환성,마이그레이션
---

# Harbor 버전별 지식 목차·호환성

Harbor의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. Registry·core/jobservice·DB/Redis·scanner·Helm chart·OCI artifact·robot account·복제 호환을 구분한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 1.10 이전/계열 | Harbor 2 이전 데이터와 artifact 모델은 공식 중간 migration 경로로 전환한다. | [1.10 이전/계열](1-10.md) |
| 2.0–2.5 | 2.x에서도 DB schema·OCI artifact·scanner·설정의 변화가 있다. | [2.0–2.5](2-0-2-5.md) |
| 2.6–2.8 | 중간 release는 각각의 upgrade notes와 백업/복원 조건을 확인한다. | [2.6–2.8](2-6-2-8.md) |
| 2.9–2.10 | 외부 PostgreSQL 요구 등 release별 중요 upgrade note를 적용한다. | [2.9–2.10](2-9-2-10.md) |
| 2.11–2.14 | 확인한 2.14 가이드는 출발 2.11 이상 경로를 명시한다. | [2.11–2.14](2-11-2-14.md) |

## SNC 적용 절차

1. Harbor/chart/appVersion·DB/Redis·object storage·scanner·TLS·robot account를 기록한다.
2. 출발/목표 버전에 허용된 upgrade path와 DB schema 변경을 확인한다.
3. DB·registry storage·설정·키를 일관된 시점으로 백업하고 복원을 시험한다.
4. push/pull·스캔·서명·복제·GC·권한과 Kubernetes pull을 검증한다.

## Windows·Linux 실행 환경

Harbor 서버는 공식 Linux/컨테이너 배포 조건을 따른다. Windows Docker/OCI 클라이언트 지원과 서버 native 지원을 구분한다. 인증서 경로와 registry DNS를 각 OS에서 검증한다.

## 결과·실패 시 인계

지원 경로·DB/스토리지 백업·schema migration·artifact digest·robot 권한·스캔/복제 결과를 인계한다.

## 관련 기술

- [jenkins](../jenkins/index.md)
- [kubernetes](../kubernetes/index.md)
- [argo](../argo/index.md)
- [redis](../redis/index.md)
- [cncf](../cncf/index.md)

## 공식 근거와 갱신

- https://goharbor.io/docs/2.14.0/administration/upgrade/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
