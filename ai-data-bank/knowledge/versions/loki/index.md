---
id: snc-version-loki
title: Grafana Loki 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://grafana.com/docs/loki/latest/setup/upgrade/
visibility: public
wiki: true
technology: loki
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-loki-2-7-2-8,snc-version-loki-2-9,snc-version-loki-3-0,snc-version-loki-3-x,snc-version-loki-collectors,snc-version-prometheus,snc-version-kubernetes,snc-version-elasticsearch,snc-version-opensearch
tags: Grafana Loki,버전 호환성,마이그레이션
---

# Grafana Loki 버전별 지식 목차·호환성

Grafana Loki의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. Loki major·저장 schema·index backend·배포 mode·Helm chart·Grafana/collector 호환을 분리한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 2.7–2.8 | 이전 index와 TSDB 전환 조건을 저장 schema별로 확인한다. | [2.7–2.8](2-7-2-8.md) |
| 2.9 | Loki 3 전환 준비에서 설정·schema·collector 호환을 점검하는 계열이다. | [2.9](2-9.md) |
| 3.0 | Structured metadata 기본값과 TSDB/schema v13 조건 등 major 전환을 점검한다. | [3.0](3-0.md) |
| 3.1 이후 3.x | 3.x minor별 제거 옵션·배포 컴포넌트·collector 지원을 릴리스 노트로 확인한다. | [3.1 이후 3.x](3-x.md) |
| Collector 전환 | Promtail 등 수집기 수명 주기와 Grafana Alloy 등 이전 경로는 별도로 검토한다. | [Collector 전환](collectors.md) |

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

- https://grafana.com/docs/loki/latest/setup/upgrade/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
