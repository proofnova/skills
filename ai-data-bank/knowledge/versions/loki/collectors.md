---
id: snc-version-loki-collectors
title: Grafana Loki Collector 전환 버전별 전환·검증
domain: development
updated: 2026-11-15
source: https://grafana.com/docs/loki/latest/send-data/promtail/
visibility: public
wiki: true
technology: loki
versionFamily: Collector 전환
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-loki,snc-version-prometheus,snc-version-kubernetes,snc-version-elasticsearch,snc-version-opensearch
tags: Grafana Loki,버전 호환성,마이그레이션
---

# Grafana Loki Collector 전환 버전별 전환·검증

Grafana Loki Collector 전환: Promtail 등 수집기 수명 주기와 Grafana Alloy 등 이전 경로는 별도로 검토한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 변경점과 적용 범위

Promtail 등 수집기 수명 주기와 Grafana Alloy 등 이전 경로는 별도로 검토한다.

## 호환성 확인

파일 offset·pipeline stage·라벨·인증·push API 호환을 확인한다.

## 전환 시 주의

새 수집기 도입 시 offset 초기화로 로그 중복·누락이 생길 수 있다.

## 권장 검증 사례

1. 같은 샘플 파일에서 라벨·multiline·timestamp·재시작 offset을 비교한다.
2. 전환 시점 이전/이후 로그를 tenant별 조회하고 누락·중복·타임스탬프를 비교한다.
3. 수집 중단·object store 오류·재시도·retention과 고 cardinality 메모리를 검증한다.

## SNC 적용 절차

1. Loki·chart·collector·schema_config·object store·retention을 기록한다.
2. 대상 release upgrade guide에서 제거 설정·schema·index 요구를 확인한다.
3. 새 schema 적용 시점은 미래 UTC로 잡고 기존 schema period를 보존한다.
4. 신규 수집·과거 조회·retention·장애 복구와 tenant 격리를 검증한다.

## Windows·Linux 실행 환경

운영 Loki 서버는 공식 지원 Linux/컨테이너 환경을 따른다. Windows 로그 수집 agent의 지원은 별도 확인하고 서버 native 호환으로 일반화하지 않는다.

## 결과·실패 시 인계

schema period·버킷·compactor·WAL·retention·라벨 cardinality와 조회/수집 증적을 인계한다. 실제 로그나 인증 정보는 공개 Wiki에 복사하지 않는다.

## 관련 기술

- [prometheus](../prometheus/index.md)
- [kubernetes](../kubernetes/index.md)
- [elasticsearch](../elasticsearch/index.md)
- [opensearch](../opensearch/index.md)

## 공식 근거와 갱신

- https://grafana.com/docs/loki/latest/send-data/promtail/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
