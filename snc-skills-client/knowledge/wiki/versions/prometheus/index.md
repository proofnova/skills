---
id: snc-version-prometheus
title: Prometheus 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://prometheus.io/docs/prometheus/latest/migration/
visibility: public
wiki: true
technology: prometheus
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-prometheus-2-x,snc-version-prometheus-3-0,snc-version-prometheus-3-x,snc-version-prometheus-operator,snc-version-loki,snc-version-kubernetes,snc-version-spring-boot,snc-version-cncf
tags: Prometheus,버전 호환성,마이그레이션
---

# Prometheus 버전별 지식 목차·호환성

Prometheus의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. Prometheus 2·3, TSDB·PromQL·scrape protocol·Alertmanager·exporter·remote-write 호환을 다룬다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 2.x | 기존 TSDB·PromQL·설정·룰의 기준을 고정해 3.x 전환을 준비한다. | [2.x](2-x.md) |
| 3.0 | 주 버전 전환은 라벨·정규식·수집 protocol·UI 등 변경을 검토한다. | [3.0](3-0.md) |
| 3.x minor | Native histogram 등 기능의 안정성·기본값은 minor별 문서로 확인한다. | [3.x minor](3-x.md) |
| Operator·exporter | 서버 버전과 Operator/chart/CRD·exporter의 버전은 별도다. | [Operator·exporter](operator.md) |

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

- https://prometheus.io/docs/prometheus/latest/migration/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
