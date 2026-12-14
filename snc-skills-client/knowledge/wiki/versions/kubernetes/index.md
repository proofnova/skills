---
id: snc-version-kubernetes
title: Kubernetes 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://kubernetes.io/releases/
visibility: public
wiki: true
technology: kubernetes
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-kubernetes-1-21-1-23,snc-version-kubernetes-1-24,snc-version-kubernetes-1-25,snc-version-kubernetes-1-26-1-28,snc-version-kubernetes-1-29-1-31,snc-version-kubernetes-1-32-1-34,snc-version-kubernetes-1-35-1-36,snc-version-kubernetes-1-37,snc-version-cncf,snc-version-argo,snc-version-harbor,snc-version-prometheus,snc-version-loki
tags: Kubernetes,버전 호환성,마이그레이션
---

# Kubernetes 버전별 지식 목차·호환성

Kubernetes의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. minor별 지원 창·API 제거·control plane/kubelet/kubectl skew·CNI/CSI/CRD 조합을 구분한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 1.21–1.23 | 초기 API 정리와 후속 dockershim 제거를 준비하는 이전 계열이다. | [1.21–1.23](1-21-1-23.md) |
| 1.24 | 내장 dockershim 제거로 CRI runtime과 운영 도구 의존을 점검한다. | [1.24](1-24.md) |
| 1.25 | PodSecurityPolicy 제거와 Pod Security Admission 등 대체 정책을 점검한다. | [1.25](1-25.md) |
| 1.26–1.28 | CRI·API 제거·버전 skew 변경은 각 minor 릴리스별 확인한다. | [1.26–1.28](1-26-1-28.md) |
| 1.29–1.31 | 버전별 기능 gate와 API 수명 주기를 구분하며 beta 기능의 기본값을 대조한다. | [1.29–1.31](1-29-1-31.md) |
| 1.32–1.34 | 후속 minor도 매 릴리스 API 제거·feature gate·생태계 지원을 확인한다. | [1.32–1.34](1-32-1-34.md) |
| 1.35–1.36 | 기준일의 후속 릴리스 계열은 공식 일정과 개별 patch 지원 상태를 확인한다. | [1.35–1.36](1-35-1-36.md) |
| 1.37 | 기준일 공식 릴리스 페이지는 1.37·1.36·1.35를 유지보수 계열로 표시한다. | [1.37](1-37.md) |

## SNC 적용 절차

1. 서버·노드·kubectl·CNI·CSI·CRD·Helm chart 버전을 기록한다.
2. Version Skew Policy와 대상 minor의 API deprecation guide를 확인한다.
3. etcd 백업 복구와 drain/PDB·스토리지·네트워크 영향을 시험한다.
4. 공식 순서에 따라 한 minor씩 전환하고 각 단계의 readiness·관측을 검증한다.

## Windows·Linux 실행 환경

일반 control plane과 Linux worker, Windows worker의 지원 차이를 확인한다. Windows node의 OS build·containerd·이미지 호환성을 별도 점검하고 Linux 전용 DaemonSet을 공통 배치하지 않는다.

## 결과·실패 시 인계

버전 skew·삭제 API·CRD 변환·CNI/CSI 인증·etcd 복구 증적·작업 순서와 중단 조건을 인계한다.

## 관련 기술

- [cncf](../cncf/index.md)
- [argo](../argo/index.md)
- [harbor](../harbor/index.md)
- [prometheus](../prometheus/index.md)
- [loki](../loki/index.md)

## 공식 근거와 갱신

- https://kubernetes.io/releases/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
