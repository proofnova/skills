---
id: snc-version-elasticsearch
title: Elasticsearch 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://www.elastic.co/docs/deploy-manage/upgrade
visibility: public
wiki: true
technology: elasticsearch
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-elasticsearch-6-x,snc-version-elasticsearch-7-17,snc-version-elasticsearch-8-0-8-17,snc-version-elasticsearch-8-18-8-19,snc-version-elasticsearch-9-x,snc-version-opensearch,snc-version-loki,snc-version-java
tags: Elasticsearch,버전 호환성,마이그레이션
---

# Elasticsearch 버전별 지식 목차·호환성

Elasticsearch의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. 6·7·8·9 계열과 index 생성 버전·클라이언트·Kibana·플러그인·JDK를 분리한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 6.x | Mapping type 제거를 포함한 후속 major의 전환 준비가 필요하다. | [6.x](6-x.md) |
| 7.17 | 후속 8·9 계열로 가는 경로에서 major별 준비·재색인을 구분한다. | [7.17](7-17.md) |
| 8.0–8.17 | 8 계열의 보안·index·클라이언트 변화와 9 전환 준비를 다룬다. | [8.0–8.17](8-0-8-17.md) |
| 8.18·8.19 | 공식 경로에서 9.0은 8.18, 9.1 이상은 8.19를 시작 기준으로 구분한다. | [8.18·8.19](8-18-8-19.md) |
| 9.x | 주 버전 변화와 제거 기능·index 호환·클라이언트를 개별 릴리스별 점검한다. | [9.x](9-x.md) |

## SNC 적용 절차

1. 노드·index 생성 버전·클라이언트·플러그인·Kibana와 배포 형태를 기록한다.
2. 공식 upgrade path·Upgrade Assistant·deprecation 로그를 확인한다.
3. 복구 가능한 snapshot·복원 시험과 재색인 필요 index를 확인한다.
4. 단계별 노드 전환 후 cluster health·검색·색인·보안·성능을 비교한다.

## Windows·Linux 실행 환경

공식 지원 OS/JDK 표를 확인한다. Windows/Linux 공통 자동화는 상대 경로·UTF-8·프로세스 차이를 처리하되 서버 지원 인증은 별도 검증한다.

## 결과·실패 시 인계

지원 경로·snapshot/복원·재색인·client/plugin·보안·검색 품질과 쓰기 차단/재개 조건을 인계한다. 데이터 파일 직접 downgrade는 복구 절차로 사용하지 않는다.

## 관련 기술

- [opensearch](../opensearch/index.md)
- [loki](../loki/index.md)
- [java](../java/index.md)

## 공식 근거와 갱신

- https://www.elastic.co/docs/deploy-manage/upgrade — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
