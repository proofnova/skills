---
id: snc-version-argo
title: Argo 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://argo-cd.readthedocs.io/en/stable/operator-manual/upgrading/overview/
visibility: public
wiki: true
technology: argo
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-argo-cd-1-8-2-0,snc-version-argo-cd-2-x,snc-version-argo-cd-2-14-3-0,snc-version-argo-cd-3-x,snc-version-argo-workflows-3-x,snc-version-argo-rollouts-1-x,snc-version-argo-events-1-x,snc-version-kubernetes,snc-version-harbor,snc-version-jenkins,snc-version-cncf
tags: Argo,버전 호환성,마이그레이션
---

# Argo 버전별 지식 목차·호환성

Argo의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. Argo CD·Workflows·Rollouts·Events를 독립 제품으로 다룬다. 각 controller·CRD·CLI·Kubernetes 호환 버전은 별도다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| CD 1.8→2.0 | CD major 전환은 공식 upgrade note의 API·설정·권한을 확인한다. | [CD 1.8→2.0](cd-1-8-2-0.md) |
| CD 2.x | 2.x minor별 repo plugin·ApplicationSet·SSO·권한 변경을 각각 확인한다. | [CD 2.x](cd-2-x.md) |
| CD 2.14→3.0 | CD major 전환의 RBAC·리소스 추적·기본 동작을 공식 가이드로 확인한다. | [CD 2.14→3.0](cd-2-14-3-0.md) |
| CD 3.x minor | 3.x도 minor별 변경과 Kubernetes·Helm/Kustomize 지원을 확인한다. | [CD 3.x minor](cd-3-x.md) |
| Workflows 3.x | Workflow controller·executor·CRD·CLI와 artifact repository의 호환을 다룬다. | [Workflows 3.x](workflows-3-x.md) |
| Rollouts 1.x | 점진 배포 controller·CRD·CLI와 metric provider·Ingress integration을 구분한다. | [Rollouts 1.x](rollouts-1-x.md) |
| Events 1.x | EventSource·Sensor·EventBus와 전달/중복 처리 보장을 구분한다. | [Events 1.x](events-1-x.md) |

## SNC 적용 절차

1. 제품별 controller/CLI/CRD·chart·Kubernetes·repo plugin·SSO 버전을 기록한다.
2. 건너뛴 모든 minor/major upgrade note와 CRD 변경을 확인한다.
3. Git·Application/Workflow·권한·비밀 관리·백업·복구 정책을 확인한다.
4. 일부 namespace/app에서 sync·실패·rollback·RBAC·webhook을 검증한다.

## Windows·Linux 실행 환경

controller는 지원 Kubernetes/Linux 환경을 따른다. Windows/Linux CLI는 OS별 공식 바이너리를 사용하고 kubeconfig·SSH·Git 경로·인증서를 따로 검증한다.

## 결과·실패 시 인계

제품/버전별 CRD·권한·sync/rollout/workflow 동작·artifact·event delivery 증적과 되돌리기 제약을 인계한다.

## 관련 기술

- [kubernetes](../kubernetes/index.md)
- [harbor](../harbor/index.md)
- [jenkins](../jenkins/index.md)
- [cncf](../cncf/index.md)

## 공식 근거와 갱신

- https://argo-cd.readthedocs.io/en/stable/operator-manual/upgrading/overview/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
