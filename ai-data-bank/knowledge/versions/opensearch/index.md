---
id: snc-version-opensearch
title: OpenSearch 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://docs.opensearch.org/latest/migrate-or-upgrade/
visibility: public
wiki: true
technology: opensearch
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-opensearch-1-x,snc-version-opensearch-2-x,snc-version-opensearch-3-x,snc-version-opensearch-migration,snc-version-elasticsearch,snc-version-loki,snc-version-java
tags: OpenSearch,버전 호환성,마이그레이션
---

# OpenSearch 버전별 지식 목차·호환성

OpenSearch의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. 1·2·3 계열과 Dashboards·플러그인·클라이언트·index·JDK를 분리하고 Elasticsearch와 독립 호환성을 확인한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 1.x | OpenSearch와 Elasticsearch의 분기 이후 제품/클라이언트 호환은 독립 검증한다. | [1.x](1-x.md) |
| 2.x | 2.x의 index·플러그인·보안 변화는 대상 minor별 릴리스 노트로 확인한다. | [2.x](2-x.md) |
| 3.x | Major 전환의 JDK·제거 기능·클라이언트·플러그인 조건을 확인한다. | [3.x](3-x.md) |
| 이전 방식별 호환성 | Rolling은 인접 major 조건을 따르고 snapshot·reindex·Migration Assistant는 서로 다른 제약을 가진다. | [이전 방식별 호환성](migration.md) |

## SNC 적용 절차

1. 서버·Dashboards·플러그인·클라이언트·index 생성 버전과 보안 구성을 기록한다.
2. 인접 major 경로·breaking changes·지원 JDK·플러그인 매칭을 확인한다.
3. snapshot/restore·remote reindex·Migration Assistant 중 지원 방법을 선정한다.
4. 검색/색인·RBAC·집계·관측과 장애 복구를 검증한다.

## Windows·Linux 실행 환경

서버 배포판의 지원 OS/JDK를 확인하고 Windows/Linux 클라이언트 스크립트와 서버 지원 범위를 분리한다. 플러그인은 정확한 서버 버전과 맞춘다.

## 결과·실패 시 인계

지원 전환 경로·플러그인·snapshot/복원·재색인·보안·client 계약과 데이터 대사를 인계한다.

## 관련 기술

- [elasticsearch](../elasticsearch/index.md)
- [loki](../loki/index.md)
- [java](../java/index.md)

## 공식 근거와 갱신

- https://docs.opensearch.org/latest/migrate-or-upgrade/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
