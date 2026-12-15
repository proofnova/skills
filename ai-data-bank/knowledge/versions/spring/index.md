---
id: snc-version-spring
title: Spring Framework 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://github.com/spring-projects/spring-framework/wiki/Upgrading-to-Spring-Framework-6.x
visibility: public
wiki: true
technology: spring
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-spring-4-3,snc-version-spring-5-0,snc-version-spring-5-3,snc-version-spring-6-0,snc-version-spring-6-1,snc-version-spring-6-2,snc-version-spring-7-0,snc-version-java,snc-version-spring-boot,snc-version-react
tags: Spring Framework,버전 호환성,마이그레이션
---

# Spring Framework 버전별 지식 목차·호환성

Spring Framework의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. Framework 4·5·6·7 계열과 Servlet/WebFlux·트랜잭션·Security 연결을 다룬다. Boot 버전과 Framework 버전은 서로 다른 번호다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 4.3 | 기존 XML·애너테이션 MVC와 프록시 기반 애플리케이션의 레거시 계열이다. | [4.3](4-3.md) |
| 5.0 | Java 8 기준과 WebFlux 도입이 핵심 경계다. | [5.0](5-0.md) |
| 5.3 | Java EE javax 계열과 Spring 6 Jakarta 전환 사이의 주요 이전 계열이다. | [5.3](5-3.md) |
| 6.0 | Java 17·Jakarta EE 9+ 기준으로 전환된다. | [6.0](6-0.md) |
| 6.1 | HTTP interface·MVC 검증·파라미터 이름 관련 전환 사항을 확인하는 계열이다. | [6.1](6-1.md) |
| 6.2 | 6.x 내에서도 bean 선택·테스트 컨텍스트 등 변경점을 확인해야 한다. | [6.2](6-2.md) |
| 7.0 | Jakarta EE 11·Jackson 3 등 생태계 전환을 별도 점검하는 주 계열이다. | [7.0](7-0.md) |

## SNC 적용 절차

1. 실제 dependency tree와 Boot BOM에서 Framework·Security·Data 버전을 확인한다.
2. MVC/WebFlux·동기/반응형 트랜잭션·프록시 경계를 구분한다.
3. Jakarta 패키지와 컨테이너 API를 한 번에 맞춘다.
4. 인증·권한·직렬화·트랜잭션 롤백의 기존 동작을 계약으로 비교한다.

## Windows·Linux 실행 환경

JDK/빌드 래퍼는 OS별 실행기를 사용하고 classpath 구분자를 하드코딩하지 않는다. Linux에서 대소문자와 외부 설정 경로를 확인한다.

## 결과·실패 시 인계

Framework·Security·Data의 실제 의존 버전, MVC/WebFlux 선택, 보안 거부/허용 계약과 트랜잭션 증적을 인계한다.

## 관련 기술

- [java](../java/index.md)
- [spring-boot](../spring-boot/index.md)
- [react](../react/index.md)

## 공식 근거와 갱신

- https://github.com/spring-projects/spring-framework/wiki/Upgrading-to-Spring-Framework-6.x — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
