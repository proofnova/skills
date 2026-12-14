---
id: snc-version-spring-boot
title: Spring Boot 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://docs.spring.io/spring-boot/system-requirements.html
visibility: public
wiki: true
technology: spring-boot
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-spring-boot-1-5,snc-version-spring-boot-2-0-2-3,snc-version-spring-boot-2-4-2-5,snc-version-spring-boot-2-6,snc-version-spring-boot-2-7,snc-version-spring-boot-3-0,snc-version-spring-boot-3-1,snc-version-spring-boot-3-2,snc-version-spring-boot-3-3,snc-version-spring-boot-3-4,snc-version-spring-boot-3-5,snc-version-spring-boot-4-0,snc-version-spring-boot-4-1,snc-version-java,snc-version-spring,snc-version-redis,snc-version-prometheus
tags: Spring Boot,버전 호환성,마이그레이션
---

# Spring Boot 버전별 지식 목차·호환성

Spring Boot의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. Boot 1·2·3·4와 Java·Framework·Security·Servlet·빌드 도구의 조합을 구분한다. 정확한 상한·패치 의존성은 해당 버전의 system requirements와 BOM을 확인한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 1.5 | Boot 2 이전의 레거시 설정·Actuator·의존성 전환을 별도로 다룬다. | [1.5](1-5.md) |
| 2.0–2.3 | Spring 5와 Java 8 기반 Boot 2 초기 계열이다. | [2.0–2.3](2-0-2-3.md) |
| 2.4–2.5 | Config Data 처리 변경이 설정 전환의 주요 점검점이다. | [2.4–2.5](2-4-2-5.md) |
| 2.6 | 순환 참조 기본 거부와 MVC 경로 매칭 변경을 확인한다. | [2.6](2-6.md) |
| 2.7 | Boot 3 이전 전환 준비 계열이며 Security 5.8 전환 경로를 검토할 수 있다. | [2.7](2-7.md) |
| 3.0 | Java 17 이상·Framework 6·Security 6·Jakarta 전환이 핵심이다. | [3.0](3-0.md) |
| 3.1 | Service Connection과 개발·테스트 서비스 연동 구성을 점검한다. | [3.1](3-1.md) |
| 3.2 | Framework 6.1과 Java 21 가상 스레드·관측 기능의 적용을 점검한다. | [3.2](3-2.md) |
| 3.3 | Minor 업그레이드도 BOM·관측·이미지 빌드 변화의 영향을 받는다. | [3.3](3-3.md) |
| 3.4 | Framework 6.2와 테스트·의존성 전환 사항을 점검하는 계열이다. | [3.4](3-4.md) |
| 3.5 | Boot 4로 전환하기 전 제거 예정 API·설정과 의존성을 정리할 기준 계열이다. | [3.5](3-5.md) |
| 4.0 | Framework 7·모듈화·Jackson 3 중심 전환을 별도로 수행한다. | [4.0](4-0.md) |
| 4.1 | 현재 문서의 4.1 계열 요구 조건은 JDK·Servlet·GraalVM별로 구분해 조회한다. | [4.1](4-1.md) |

## SNC 적용 절차

1. Boot 플러그인·BOM·JDK·Maven/Gradle·Cloud release train을 기록한다.
2. 한 번에 한 전환 구간씩 릴리스 노트·삭제 설정·스타터 변경을 적용한다.
3. properties migrator는 임시 진단에 사용하고 전환 완료 후 제거한다.
4. 테스트 컨테이너·DB migration·보안·Actuator·배포 이미지로 기동/종료를 검증한다.

## Windows·Linux 실행 환경

mvnw.cmd/gradlew.bat와 ./mvnw/./gradlew를 각각 사용한다. 설정 파일 개행·경로, Docker 접근 방식, 포트 충돌을 OS별로 확인한다.

## 결과·실패 시 인계

Boot BOM·Framework/Security/Jackson 실버전, Java 요구 범위, 변경 설정, 기동/종료/DB 호환 증적과 롤백 제약을 인계한다.

## 관련 기술

- [java](../java/index.md)
- [spring](../spring/index.md)
- [redis](../redis/index.md)
- [prometheus](../prometheus/index.md)

## 공식 근거와 갱신

- https://docs.spring.io/spring-boot/system-requirements.html — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
