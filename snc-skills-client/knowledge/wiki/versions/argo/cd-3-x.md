---
id: snc-version-argo-cd-3-x
title: Argo CD 3.x minor 버전별 전환·검증
domain: development
updated: 2026-11-15
source: https://argo-cd.readthedocs.io/en/stable/operator-manual/upgrading/overview/
visibility: public
wiki: true
technology: argo
versionFamily: CD 3.x minor
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-argo,snc-version-kubernetes,snc-version-harbor,snc-version-jenkins,snc-version-cncf
tags: Argo,버전 호환성,마이그레이션
---

# Argo CD 3.x minor 버전별 전환·검증

Argo CD 3.x minor: 3.x도 minor별 변경과 Kubernetes·Helm/Kustomize 지원을 확인한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 변경점과 적용 범위

3.x도 minor별 변경과 Kubernetes·Helm/Kustomize 지원을 확인한다.

## 호환성 확인

실제 목표 patch·repo-server 도구·ApplicationSet CRD를 고정한다.

## 전환 시 주의

stable URL의 변경을 기존 설치가 이미 지원하는 것으로 해석하지 않는다.

## 권장 검증 사례

1. manifest 렌더링 diff·wave/hook·SSO·rollback과 drift 복구를 검증한다.
2. 격리 namespace에서 권한 거부·Git/registry 단절·재시도·중복 요청과 복구를 검증한다.
3. CRD·controller 교체 전후 상태·리소스 소유권·감사 이벤트를 비교한다.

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
