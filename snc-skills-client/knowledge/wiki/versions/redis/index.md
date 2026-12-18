---
id: snc-version-redis
title: Redis 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://redis.io/docs/latest/operate/oss_and_stack/install/upgrade/
visibility: public
wiki: true
technology: redis
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-redis-5-x,snc-version-redis-6-x,snc-version-redis-7-0,snc-version-redis-7-2-7-4,snc-version-redis-8-x,snc-version-spring-boot,snc-version-java,snc-version-kubernetes
tags: Redis,버전 호환성,마이그레이션
---

# Redis 버전별 지식 목차·호환성

Redis의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. Redis 5·6·7·8과 Redis Stack·모듈·Sentinel/Cluster·클라이언트·라이선스를 분리한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 5.x | 기존 persistence·Streams·replication 기반을 고정한 뒤 후속 계열로 이전한다. | [5.x](5-x.md) |
| 6.x | ACL·TLS·RESP3 등의 도입과 클라이언트 대응을 점검한다. | [6.x](6-x.md) |
| 7.0 | Functions와 persistence 변화는 모듈·클라이언트와 함께 확인한다. | [7.0](7-0.md) |
| 7.2·7.4/Stack | 서버 계열과 Redis Stack·모듈·라이선스는 배포 artifact별로 구분한다. | [7.2·7.4/Stack](7-2-7-4.md) |
| 8.x | 7.x·Stack에서 8로 전환할 때 통합 기능·모듈 데이터·업그레이드 절차를 확인한다. | [8.x](8-x.md) |

## SNC 적용 절차

1. 서버·클라이언트·모듈·persistence·replica·Cluster/Sentinel 구성을 기록한다.
2. 공식 목표 버전의 호환·ACL·명령·모듈·라이선스 변경을 확인한다.
3. RDB/AOF 백업을 실제 새 인스턴스에 복원한다.
4. replica 승격·client reconnect·키 TTL·데이터 구조·지연시간을 비교한다.

## Windows·Linux 실행 환경

서버는 공식 지원 Linux/컨테이너 또는 문서상 지원 환경을 따른다. Windows 클라이언트 지원과 Redis 서버 native 지원을 혼동하지 않는다. 플랫폼별 파일 경로·권한은 별도 검증한다.

## 결과·실패 시 인계

RDB/AOF 복원·모듈 버전·ACL·TLS·TTL·장애 전환·클라이언트 reconnect 및 라이선스 확인 결과를 인계한다.

## 관련 기술

- [spring-boot](../spring-boot/index.md)
- [java](../java/index.md)
- [kubernetes](../kubernetes/index.md)

## 공식 근거와 갱신

- https://redis.io/docs/latest/operate/oss_and_stack/install/upgrade/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
