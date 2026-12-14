---
id: snc-version-prometheus-operator
title: Prometheus Operator·exporter 버전별 전환·검증
domain: development
updated: 2026-11-15
source: https://prometheus-operator.dev/docs/getting-started/compatibility/
visibility: public
wiki: true
technology: prometheus
versionFamily: Operator·exporter
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-prometheus,snc-version-loki,snc-version-kubernetes,snc-version-spring-boot,snc-version-cncf
tags: Prometheus,버전 호환성,마이그레이션
---

# Prometheus Operator·exporter 버전별 전환·검증

Prometheus Operator·exporter: 서버 버전과 Operator/chart/CRD·exporter의 버전은 별도다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 변경점과 적용 범위

서버 버전과 Operator/chart/CRD·exporter의 버전은 별도다.

## 호환성 확인

ServiceMonitor·PodMonitor CRD와 admission·권한·target discovery를 확인한다.

## 전환 시 주의

서버만 바꿔도 생성 설정과 CRD가 자동 호환된다고 가정하지 않는다.

## 권장 검증 사례

1. target discovery·TLS·RBAC·라벨 relabeling 결과를 검증한다.
2. 동일 fixture에서 PromQL·recording rule·경고 활성/해제와 결측 시나리오를 검증한다.
3. TSDB 재기동·remote-write 단절·복구 후 backlog와 중복/누락을 확인한다.

## SNC 적용 절차

1. 서버·Alertmanager·exporter·Operator/chart·scrape 설정과 retention을 기록한다.
2. promtool로 설정·룰을 검사하고 major migration guide를 대조한다.
3. TSDB snapshot·remote-write queue·복원 경로를 확인한다.
4. 동일 시간 범위의 쿼리·recording rule·alert firing/resolution을 비교한다.

## Windows·Linux 실행 환경

서버와 exporter는 각각의 공식 OS 바이너리·권한을 따른다. Windows exporter와 Linux node_exporter는 수집 항목이 다르므로 동일 metric 가정을 피한다.

## 결과·실패 시 인계

promtool 결과·메트릭/라벨 변화·룰/대시보드 diff·보관/복원·알림 증적을 인계한다.

## 관련 기술

- [loki](../loki/index.md)
- [kubernetes](../kubernetes/index.md)
- [spring-boot](../spring-boot/index.md)
- [cncf](../cncf/index.md)

## 공식 근거와 갱신

- https://prometheus-operator.dev/docs/getting-started/compatibility/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
