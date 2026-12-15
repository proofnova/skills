---
id: snc-version-java
title: Java 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://www.oracle.com/java/technologies/java-se-support-roadmap.html
visibility: public
wiki: true
technology: java
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-java-8,snc-version-java-9-10,snc-version-java-11,snc-version-java-12-16,snc-version-java-17,snc-version-java-18-20,snc-version-java-21,snc-version-java-22-24,snc-version-java-25,snc-version-java-26-27,snc-version-spring,snc-version-spring-boot,snc-version-jenkins
tags: Java,버전 호환성,마이그레이션
---

# Java 버전별 지식 목차·호환성

Java의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. JDK 8부터 주요 LTS 및 중간 릴리스 계열을 분리한다. JDK 배포판의 라이선스·지원 계약과 언어 기능의 도입 버전을 구분한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 8 LTS | Lambda·Stream·java.time을 사용하는 기존 시스템의 기준 계열이다. | [8 LTS](8.md) |
| 9–10 | 모듈 시스템과 런타임 이미지 구조 변화가 Java 8 이후 전환의 경계다. | [9–10](9-10.md) |
| 11 LTS | 표준 HTTP Client를 사용하며 Java EE/CORBA 모듈 제거의 영향을 받는다. | [11 LTS](11.md) |
| 12–16 | 이 구간에서 switch expression·text block·record가 순차적으로 정식화되었다. | [12–16](12-16.md) |
| 17 LTS | Sealed class와 강한 캡슐화가 주요 점검 대상이며 Spring 6·Boot 3의 최소 JDK 경계다. | [17 LTS](17.md) |
| 18–20 | 기본 문자셋 UTF-8 전환과 여러 Preview 기능의 변경을 분리해 확인한다. | [18–20](18-20.md) |
| 21 LTS | Virtual thread·record pattern·pattern matching for switch의 정식 기능을 활용할 수 있다. | [21 LTS](21.md) |
| 22–24 | 비 LTS 중간 릴리스의 JEP 및 Preview 변화는 릴리스별로 추적한다. | [22–24](22-24.md) |
| 25 LTS | Oracle 로드맵에서 LTS로 구분하는 계열이다. 도입 기능은 JDK 25 JEP 목록을 기준으로 선택한다. | [25 LTS](25.md) |
| 26–27 | LTS 이후 비 LTS 릴리스는 개별 JDK 릴리스 노트와 Preview 전환을 기준으로 관리한다. | [26–27](26-27.md) |

## SNC 적용 절차

1. JDK 공급자·정확한 update/build·OS/CPU·JVM 옵션과 --release 타깃을 기록한다.
2. jdeps·jdeprscan 및 컴파일 경고로 내부 API·삭제 API·리플렉션 의존을 확인한다.
3. 동일 부하와 데이터로 GC·메모리·TLS·시간대·문자 인코딩을 비교한다.
4. Spring/Boot·Maven/Gradle·에이전트·JDBC 드라이버 조합을 고정한 뒤 전환한다.

## Windows·Linux 실행 환경

Windows java.exe와 Linux java의 JAVA_HOME·PATH 우선순위, truststore 경로, 파일명 대소문자와 UTF-8 입력을 각각 확인한다. JDK 바이너리는 OS/CPU별로 별도 설치한다.

## 결과·실패 시 인계

JDK 공급자/build·컴파일 타깃·의존 트리·GC 비교·롤백 이미지 digest를 인계한다. Preview API는 사용 옵션과 재컴파일 조건을 별도 기록한다.

## 관련 기술

- [spring](../spring/index.md)
- [spring-boot](../spring-boot/index.md)
- [jenkins](../jenkins/index.md)

## 공식 근거와 갱신

- https://www.oracle.com/java/technologies/java-se-support-roadmap.html — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
