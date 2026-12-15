---
id: snc-monitoring-incident-response
title: 서비스 모니터링·장애 개선 검증 기준
domain: development
updated: 2026-11-26
source: https://opentelemetry.io/docs/concepts/signals/
visibility: public
wiki: true
skills: snc-operations-monitoring-baseline,snc-operations-signal-correlation,snc-operations-incident-triage,snc-operations-root-cause,snc-operations-controlled-remediation,snc-operations-recovery-verification,snc-operations-incident-follow-up
workflows: snc-monitoring
related: snc-guide-development-observability
tags: 모니터링,장애 대응,Prometheus,Loki,OpenTelemetry,재발 방지
---

# 서비스 모니터링·장애 개선 검증 기준

## 이상 확인과 원인 검증

- 서비스·환경·버전·시간 구간·표시 시간대와 조회 범위를 고정한다. 정상 비교 구간에도 같은 분모와 집계 주기를 적용한다.
- 요청·오류·지연·포화도 중 사용자 영향을 설명하는 신호를 고른다. 결측·무트래픽·수집 지연·조회 실패를 데이터 상태로 각각 기록한다.
- Prometheus 지표, Loki 로그, OpenTelemetry 트레이스 등 연결된 데이터를 시간과 서비스 키로 좁힌다. 요청 ID의 실제 대조, 의존성 오류와 배포 시점으로 조사 순서를 정한다.
- 증상과 원인 후보를 구분한다. 변경 전 실패 사례와 정상 대조군을 기록하고 원인 후보의 반증 조건을 정한다.

## 수정과 복구 판정

- 작업 전 분석이 필요한 시스템을 안내하고 관련 Graft 파일·심볼 지도와 Graphify 리소스 지도를 연결한다. 코드·설정 수정은 재현한 문제 범위로 제한한다.
- 격리 환경의 수정안 검증과 운영 반영을 각각 기록한다. 변경 버전, 적용한 범위, 되돌리기 지점과 중단 기준을 적는다.
- 변경 전 실패와 변경 후 결과를 같은 요청·환경 조건에서 대조한 뒤 독립 회귀 검사를 한다. 실제 운영 복구는 동일 서비스의 핵심 경로, 오류율, 지연, 표본수를 확인한 후 판정한다.
- 관측 누락이나 재발은 후속 관측 조건과 함께 보류한다. 장애 시간선, 경보 개선, 담당·기한과 재검증 항목은 업무 이력에 연결한다.

## 도구별 출처

- [OpenTelemetry 신호](https://opentelemetry.io/docs/concepts/signals/)
- [Prometheus 경보 규칙](https://prometheus.io/docs/prometheus/latest/configuration/alerting_rules/)
- [Grafana Loki 로그 쿼리](https://grafana.com/docs/loki/latest/query/)

조회한 도구 버전, 대상, 시간 범위와 미실행 항목을 실제 점검 근거에 남긴다. 이 문서는 적용 기준이다.
