---
id: snc-version-catalog-record
title: 기술 버전 지식 원본·산출물 해시 기록
domain: openviking
updated: 2026-11-15
source: https://kubernetes.io/releases/
visibility: public
wiki: false
---

# 기술 버전 지식 원본·산출물 해시 기록

기술 지식의 선별 원본·출처 접근 기록을 전체 데이터 뱅크 동기화에 보존한다. HTTP 접근 성공과 사실·운영 검증은 다르다. 아래 JSON은 로컬 원본의 내용이며 각 원본 바이트 해시를 함께 기록한다.

## wiki/technology-catalog.json
SHA-256: ad31fd4a1a0c66cf99b6c4e7a9757226c2adc0e63136edb87c56fa2662f12423

```json
{
  "schemaVersion": 1,
  "reviewedOn": "2026-11-15",
  "scope": "Curated version families; patch/support status must be rechecked. No model-weight training or deployment validation claimed.",
  "technologies": [
    {
      "id": "java",
      "name": "Java",
      "domain": "development",
      "scope": "JDK 8부터 주요 LTS 및 중간 릴리스 계열을 분리한다. JDK 배포판의 라이선스·지원 계약과 언어 기능의 도입 버전을 구분한다.",
      "source": "https://www.oracle.com/java/technologies/java-se-support-roadmap.html",
      "relatedTechnologies": [
        "spring",
        "spring-boot",
        "jenkins"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "JDK 공급자·정확한 update/build·OS/CPU·JVM 옵션과 --release 타깃을 기록한다.",
        "jdeps·jdeprscan 및 컴파일 경고로 내부 API·삭제 API·리플렉션 의존을 확인한다.",
        "동일 부하와 데이터로 GC·메모리·TLS·시간대·문자 인코딩을 비교한다.",
        "Spring/Boot·Maven/Gradle·에이전트·JDBC 드라이버 조합을 고정한 뒤 전환한다."
      ],
      "platform": "Windows java.exe와 Linux java의 JAVA_HOME·PATH 우선순위, truststore 경로, 파일명 대소문자와 UTF-8 입력을 각각 확인한다. JDK 바이너리는 OS/CPU별로 별도 설치한다.",
      "handoff": "JDK 공급자/build·컴파일 타깃·의존 트리·GC 비교·롤백 이미지 digest를 인계한다. Preview API는 사용 옵션과 재컴파일 조건을 별도 기록한다.",
      "families": [
        {
          "id": "8",
          "name": "8 LTS",
          "fact": "Lambda·Stream·java.time을 사용하는 기존 시스템의 기준 계열이다.",
          "compatibility": "Boot 2.x와 Java 8 조합은 개별 Boot 패치 요구 조건을 확인한다. Boot 3의 최소 Java 17 요구를 충족하지 않는다.",
          "risk": "JDK 공급자별 보안 패치와 지원 자격을 별도로 확인한다.",
          "checks": [
            "날짜·시간대 변환과 Stream 병렬 처리 결과를 기존 구현과 비교한다.",
            "mvnw.cmd/./mvnw 또는 gradlew.bat/./gradlew로 컴파일·단위·통합 시험을 동일 의존성으로 수행한다.",
            "JVM 옵션·TLS 연결·한글 파일·메모리 한도를 비교하고 차이가 나면 해당 빌드를 보류한다."
          ],
          "source": "https://docs.oracle.com/javase/8/docs/technotes/guides/language/enhancements.html"
        },
        {
          "id": "9-10",
          "name": "9–10",
          "fact": "모듈 시스템과 런타임 이미지 구조 변화가 Java 8 이후 전환의 경계다.",
          "compatibility": "classpath와 module-path를 구분하고 jlink 산출물에 필요한 모듈을 포함한다.",
          "risk": "내부 JDK API와 런타임 디렉터리 구조를 가정한 도구가 실패할 수 있다.",
          "checks": [
            "jdeps 결과와 실행 이미지의 누락 모듈을 검사한다.",
            "mvnw.cmd/./mvnw 또는 gradlew.bat/./gradlew로 컴파일·단위·통합 시험을 동일 의존성으로 수행한다.",
            "JVM 옵션·TLS 연결·한글 파일·메모리 한도를 비교하고 차이가 나면 해당 빌드를 보류한다."
          ],
          "source": "https://docs.oracle.com/en/java/javase/11/migrate/index.html"
        },
        {
          "id": "11",
          "name": "11 LTS",
          "fact": "표준 HTTP Client를 사용하며 Java EE/CORBA 모듈 제거의 영향을 받는다.",
          "compatibility": "JAXB 등 필요한 라이브러리는 명시적 의존성으로 확인한다. Java 11만으로 Boot 3을 실행할 수 없다.",
          "risk": "JDK 포함 모듈에 기대던 컴파일·실행 경로가 끊길 수 있다.",
          "checks": [
            "SOAP/XML 처리와 HTTP 프록시·TLS 경로를 회귀 검증한다.",
            "mvnw.cmd/./mvnw 또는 gradlew.bat/./gradlew로 컴파일·단위·통합 시험을 동일 의존성으로 수행한다.",
            "JVM 옵션·TLS 연결·한글 파일·메모리 한도를 비교하고 차이가 나면 해당 빌드를 보류한다."
          ],
          "source": "https://docs.oracle.com/en/java/javase/11/migrate/index.html"
        },
        {
          "id": "12-16",
          "name": "12–16",
          "fact": "이 구간에서 switch expression·text block·record가 순차적으로 정식화되었다.",
          "compatibility": "각 기능의 정식 도입 버전과 javac --release를 대조한다.",
          "risk": "Preview였던 소스를 다른 JDK에서 그대로 실행할 수 있다고 가정하지 않는다.",
          "checks": [
            "record JSON 직렬화와 equals/hashCode, text block 개행을 점검한다.",
            "mvnw.cmd/./mvnw 또는 gradlew.bat/./gradlew로 컴파일·단위·통합 시험을 동일 의존성으로 수행한다.",
            "JVM 옵션·TLS 연결·한글 파일·메모리 한도를 비교하고 차이가 나면 해당 빌드를 보류한다."
          ],
          "source": "https://docs.oracle.com/en/java/javase/17/language/java-language-changes.html"
        },
        {
          "id": "17",
          "name": "17 LTS",
          "fact": "Sealed class와 강한 캡슐화가 주요 점검 대상이며 Spring 6·Boot 3의 최소 JDK 경계다.",
          "compatibility": "Java 17을 요구하는 프레임워크와 Bytecode 도구의 지원 버전을 맞춘다.",
          "risk": "임시 --add-opens로 숨긴 리플렉션 문제와 오래된 ASM·프록시를 확인한다.",
          "checks": [
            "프록시·ORM·모킹·Java agent를 켠 상태에서 기동과 요청을 검증한다.",
            "mvnw.cmd/./mvnw 또는 gradlew.bat/./gradlew로 컴파일·단위·통합 시험을 동일 의존성으로 수행한다.",
            "JVM 옵션·TLS 연결·한글 파일·메모리 한도를 비교하고 차이가 나면 해당 빌드를 보류한다."
          ],
          "source": "https://docs.oracle.com/en/java/javase/17/migrate/index.html"
        },
        {
          "id": "18-20",
          "name": "18–20",
          "fact": "기본 문자셋 UTF-8 전환과 여러 Preview 기능의 변경을 분리해 확인한다.",
          "compatibility": "JEP 400 적용 여부와 명시적 파일 인코딩을 점검한다.",
          "risk": "기존 시스템의 기본 인코딩에 의존한 CSV·배치 파일이 달라질 수 있다.",
          "checks": [
            "Windows CP949 입력과 UTF-8 API 경계에서 왕복 변환을 시험한다.",
            "mvnw.cmd/./mvnw 또는 gradlew.bat/./gradlew로 컴파일·단위·통합 시험을 동일 의존성으로 수행한다.",
            "JVM 옵션·TLS 연결·한글 파일·메모리 한도를 비교하고 차이가 나면 해당 빌드를 보류한다."
          ],
          "source": "https://openjdk.org/jeps/400"
        },
        {
          "id": "21",
          "name": "21 LTS",
          "fact": "Virtual thread·record pattern·pattern matching for switch의 정식 기능을 활용할 수 있다.",
          "compatibility": "프레임워크의 가상 스레드 지원과 JDBC 풀·외부 연결 한도를 함께 확인한다.",
          "risk": "스레드 수 증가가 DB 연결·외부 API 처리량 증가를 보장하지 않는다.",
          "checks": [
            "동시 요청에서 연결 풀 대기·타임아웃·스레드 로컬과 지연시간을 측정한다.",
            "mvnw.cmd/./mvnw 또는 gradlew.bat/./gradlew로 컴파일·단위·통합 시험을 동일 의존성으로 수행한다.",
            "JVM 옵션·TLS 연결·한글 파일·메모리 한도를 비교하고 차이가 나면 해당 빌드를 보류한다."
          ],
          "source": "https://openjdk.org/projects/jdk/21/"
        },
        {
          "id": "22-24",
          "name": "22–24",
          "fact": "비 LTS 중간 릴리스의 JEP 및 Preview 변화는 릴리스별로 추적한다.",
          "compatibility": "일부 기능의 Preview/정식 여부는 해당 JDK 페이지와 빌드 옵션으로 확인한다.",
          "risk": "중간 릴리스의 공급자 지원 기간을 LTS와 동일하게 해석하지 않는다.",
          "checks": [
            "Preview 옵션 없는 운영 빌드와 의존 라이브러리의 지원 여부를 확인한다.",
            "mvnw.cmd/./mvnw 또는 gradlew.bat/./gradlew로 컴파일·단위·통합 시험을 동일 의존성으로 수행한다.",
            "JVM 옵션·TLS 연결·한글 파일·메모리 한도를 비교하고 차이가 나면 해당 빌드를 보류한다."
          ],
          "source": "https://openjdk.org/projects/jdk/24/"
        },
        {
          "id": "25",
          "name": "25 LTS",
          "fact": "Oracle 로드맵에서 LTS로 구분하는 계열이다. 도입 기능은 JDK 25 JEP 목록을 기준으로 선택한다.",
          "compatibility": "Boot·빌드 도구·네이티브 라이브러리·에이전트의 Java 25 지원을 각각 확인한다.",
          "risk": "이전 JDK의 실험 기능과 JVM 옵션이 동일하게 유지된다고 가정하지 않는다.",
          "checks": [
            "운영 옵션 전체로 기동하고 이전 LTS와 동일 회귀·부하 시나리오를 비교한다.",
            "mvnw.cmd/./mvnw 또는 gradlew.bat/./gradlew로 컴파일·단위·통합 시험을 동일 의존성으로 수행한다.",
            "JVM 옵션·TLS 연결·한글 파일·메모리 한도를 비교하고 차이가 나면 해당 빌드를 보류한다."
          ],
          "source": "https://openjdk.org/projects/jdk/25/"
        },
        {
          "id": "26-27",
          "name": "26–27",
          "fact": "LTS 이후 비 LTS 릴리스는 개별 JDK 릴리스 노트와 Preview 전환을 기준으로 관리한다.",
          "compatibility": "Boot가 지원하는 JDK 상한과 배포판 패치·도구 체인을 함께 확인한다.",
          "risk": "Java 숫자가 높다는 이유로 모든 Spring/Boot 계열의 지원을 추정하지 않는다.",
          "checks": [
            "--release와 실제 실행 JDK가 다른 빌드·실행 조합을 분리 검증한다.",
            "mvnw.cmd/./mvnw 또는 gradlew.bat/./gradlew로 컴파일·단위·통합 시험을 동일 의존성으로 수행한다.",
            "JVM 옵션·TLS 연결·한글 파일·메모리 한도를 비교하고 차이가 나면 해당 빌드를 보류한다."
          ],
          "source": "https://openjdk.org/projects/jdk/27/"
        }
      ]
    },
    {
      "id": "spring",
      "name": "Spring Framework",
      "domain": "development",
      "scope": "Framework 4·5·6·7 계열과 Servlet/WebFlux·트랜잭션·Security 연결을 다룬다. Boot 버전과 Framework 버전은 서로 다른 번호다.",
      "source": "https://github.com/spring-projects/spring-framework/wiki/Upgrading-to-Spring-Framework-6.x",
      "relatedTechnologies": [
        "java",
        "spring-boot",
        "react"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "실제 dependency tree와 Boot BOM에서 Framework·Security·Data 버전을 확인한다.",
        "MVC/WebFlux·동기/반응형 트랜잭션·프록시 경계를 구분한다.",
        "Jakarta 패키지와 컨테이너 API를 한 번에 맞춘다.",
        "인증·권한·직렬화·트랜잭션 롤백의 기존 동작을 계약으로 비교한다."
      ],
      "platform": "JDK/빌드 래퍼는 OS별 실행기를 사용하고 classpath 구분자를 하드코딩하지 않는다. Linux에서 대소문자와 외부 설정 경로를 확인한다.",
      "handoff": "Framework·Security·Data의 실제 의존 버전, MVC/WebFlux 선택, 보안 거부/허용 계약과 트랜잭션 증적을 인계한다.",
      "families": [
        {
          "id": "4-3",
          "name": "4.3",
          "fact": "기존 XML·애너테이션 MVC와 프록시 기반 애플리케이션의 레거시 계열이다.",
          "compatibility": "JDK·Servlet·지원 라이브러리 요구 조건은 4.3 문서로 고정한다.",
          "risk": "현행 지원 상태를 레거시 문서 존재만으로 판단하지 않는다.",
          "checks": [
            "XML bean·생성자 주입·예외 변환·트랜잭션 경계를 회귀 검증한다.",
            "권한 없는 요청·오류 dispatch·입력 검증과 예외 응답의 상태 코드를 비교한다.",
            "자기 호출·비동기 경계·예외 종류별 트랜잭션 롤백을 확인한다."
          ],
          "source": "https://docs.spring.io/spring-framework/docs/4.3.30.RELEASE/spring-framework-reference/htmlsingle/"
        },
        {
          "id": "5-0",
          "name": "5.0",
          "fact": "Java 8 기준과 WebFlux 도입이 핵심 경계다.",
          "compatibility": "반응형 스택과 기존 Servlet MVC를 구분하고 블로킹 드라이버 사용을 확인한다.",
          "risk": "reactor 이벤트 루프에서 블로킹 작업을 수행하면 지연시간이 증가할 수 있다.",
          "checks": [
            "동일 API를 MVC/WebFlux 환경에서 요청 취소·타임아웃까지 비교한다.",
            "권한 없는 요청·오류 dispatch·입력 검증과 예외 응답의 상태 코드를 비교한다.",
            "자기 호출·비동기 경계·예외 종류별 트랜잭션 롤백을 확인한다."
          ],
          "source": "https://docs.spring.io/spring-framework/docs/5.0.0.RELEASE/spring-framework-reference/overview.html"
        },
        {
          "id": "5-3",
          "name": "5.3",
          "fact": "Java EE javax 계열과 Spring 6 Jakarta 전환 사이의 주요 이전 계열이다.",
          "compatibility": "Boot 2.7의 실제 BOM과 Security 5.x를 확인한다.",
          "risk": "javax에서 jakarta로의 일괄 문자열 치환으로 Java SE 패키지까지 바꾸지 않는다.",
          "checks": [
            "Servlet·Validation·JPA 의존성이 한쪽 namespace로 일관되는지 검사한다.",
            "권한 없는 요청·오류 dispatch·입력 검증과 예외 응답의 상태 코드를 비교한다.",
            "자기 호출·비동기 경계·예외 종류별 트랜잭션 롤백을 확인한다."
          ],
          "source": "https://github.com/spring-projects/spring-framework/wiki/Upgrading-to-Spring-Framework-6.x"
        },
        {
          "id": "6-0",
          "name": "6.0",
          "fact": "Java 17·Jakarta EE 9+ 기준으로 전환된다.",
          "compatibility": "Servlet·JPA·Validation 구현과 컨테이너를 해당 Jakarta 기준에 맞춘다.",
          "risk": "오래된 javax 기반 starter와 필터·리스너가 공존하지 않을 수 있다.",
          "checks": [
            "기동·필터 체인·JPA 엔티티 스캔·검증 오류를 통합 검증한다.",
            "권한 없는 요청·오류 dispatch·입력 검증과 예외 응답의 상태 코드를 비교한다.",
            "자기 호출·비동기 경계·예외 종류별 트랜잭션 롤백을 확인한다."
          ],
          "source": "https://github.com/spring-projects/spring-framework/wiki/Upgrading-to-Spring-Framework-6.x"
        },
        {
          "id": "6-1",
          "name": "6.1",
          "fact": "HTTP interface·MVC 검증·파라미터 이름 관련 전환 사항을 확인하는 계열이다.",
          "compatibility": "컴파일 -parameters와 메서드 검증 구성을 확인한다.",
          "risk": "바인딩과 검증 예외 경로가 기존 예외 처리기와 달라질 수 있다.",
          "checks": [
            "Controller 파라미터와 method validation의 오류 응답을 비교한다.",
            "권한 없는 요청·오류 dispatch·입력 검증과 예외 응답의 상태 코드를 비교한다.",
            "자기 호출·비동기 경계·예외 종류별 트랜잭션 롤백을 확인한다."
          ],
          "source": "https://github.com/spring-projects/spring-framework/wiki/Upgrading-to-Spring-Framework-6.x"
        },
        {
          "id": "6-2",
          "name": "6.2",
          "fact": "6.x 내에서도 bean 선택·테스트 컨텍스트 등 변경점을 확인해야 한다.",
          "compatibility": "명시적인 qualifier·의존성 버전과 테스트 도구 조합을 기록한다.",
          "risk": "주입 후보 선택과 테스트 bean 재정의가 기존 가정에 의존할 수 있다.",
          "checks": [
            "동일 타입 복수 bean·qualifier·테스트 대역 주입을 검증한다.",
            "권한 없는 요청·오류 dispatch·입력 검증과 예외 응답의 상태 코드를 비교한다.",
            "자기 호출·비동기 경계·예외 종류별 트랜잭션 롤백을 확인한다."
          ],
          "source": "https://github.com/spring-projects/spring-framework/wiki/Upgrading-to-Spring-Framework-6.x"
        },
        {
          "id": "7-0",
          "name": "7.0",
          "fact": "Jakarta EE 11·Jackson 3 등 생태계 전환을 별도 점검하는 주 계열이다.",
          "compatibility": "Boot 4 BOM·Servlet 컨테이너·JDK 범위를 해당 패치 문서에서 확인한다.",
          "risk": "직렬화·패키지 이동·제거된 API의 영향을 함께 검토한다.",
          "checks": [
            "JSON 계약·null 처리·HTTP 오류·AOT 빌드를 전환 전후 비교한다.",
            "권한 없는 요청·오류 dispatch·입력 검증과 예외 응답의 상태 코드를 비교한다.",
            "자기 호출·비동기 경계·예외 종류별 트랜잭션 롤백을 확인한다."
          ],
          "source": "https://github.com/spring-projects/spring-framework/wiki/Upgrading-to-Spring-Framework-7.x"
        }
      ]
    },
    {
      "id": "spring-boot",
      "name": "Spring Boot",
      "domain": "development",
      "scope": "Boot 1·2·3·4와 Java·Framework·Security·Servlet·빌드 도구의 조합을 구분한다. 정확한 상한·패치 의존성은 해당 버전의 system requirements와 BOM을 확인한다.",
      "source": "https://docs.spring.io/spring-boot/system-requirements.html",
      "relatedTechnologies": [
        "java",
        "spring",
        "redis",
        "prometheus"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "Boot 플러그인·BOM·JDK·Maven/Gradle·Cloud release train을 기록한다.",
        "한 번에 한 전환 구간씩 릴리스 노트·삭제 설정·스타터 변경을 적용한다.",
        "properties migrator는 임시 진단에 사용하고 전환 완료 후 제거한다.",
        "테스트 컨테이너·DB migration·보안·Actuator·배포 이미지로 기동/종료를 검증한다."
      ],
      "platform": "mvnw.cmd/gradlew.bat와 ./mvnw/./gradlew를 각각 사용한다. 설정 파일 개행·경로, Docker 접근 방식, 포트 충돌을 OS별로 확인한다.",
      "handoff": "Boot BOM·Framework/Security/Jackson 실버전, Java 요구 범위, 변경 설정, 기동/종료/DB 호환 증적과 롤백 제약을 인계한다.",
      "families": [
        {
          "id": "1-5",
          "name": "1.5",
          "fact": "Boot 2 이전의 레거시 설정·Actuator·의존성 전환을 별도로 다룬다.",
          "compatibility": "1.5 문서의 JDK·Framework 범위를 확인하며 최신 계열로 직접 호환을 가정하지 않는다.",
          "risk": "보안 설정과 관리 endpoint 경로·노출 정책이 달라질 수 있다.",
          "checks": [
            "기존 Actuator 접근 권한과 설정 바인딩을 기준으로 회귀 검증한다.",
            "starter 추가·제거 후 context 기동, health/readiness, 인증 API와 DB 트랜잭션을 확인한다.",
            "실제 운영 profile과 비밀 값 없는 설정으로 이전 이미지·DB schema의 호환성을 비교한다."
          ],
          "source": "https://docs.spring.io/spring-boot/docs/1.5.22.RELEASE/reference/htmlsingle/"
        },
        {
          "id": "2-0-2-3",
          "name": "2.0–2.3",
          "fact": "Spring 5와 Java 8 기반 Boot 2 초기 계열이다.",
          "compatibility": "Framework·Security는 Boot BOM 기준이며 2.x 전체의 동일 JDK 상한을 가정하지 않는다.",
          "risk": "Actuator 경로와 Security 자동 설정 전환을 확인한다.",
          "checks": [
            "관리 endpoint가 외부에 불필요하게 노출되지 않는지 검사한다.",
            "starter 추가·제거 후 context 기동, health/readiness, 인증 API와 DB 트랜잭션을 확인한다.",
            "실제 운영 profile과 비밀 값 없는 설정으로 이전 이미지·DB schema의 호환성을 비교한다."
          ],
          "source": "https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-2.0-Migration-Guide"
        },
        {
          "id": "2-4-2-5",
          "name": "2.4–2.5",
          "fact": "Config Data 처리 변경이 설정 전환의 주요 점검점이다.",
          "compatibility": "spring.config.import와 profile 활성화·문서 순서를 확인한다.",
          "risk": "설정 우선순위가 달라져 다른 DB·서비스에 연결될 수 있다.",
          "checks": [
            "민감 값을 출력하지 않고 적용된 profile·설정 출처만 비교한다.",
            "starter 추가·제거 후 context 기동, health/readiness, 인증 API와 DB 트랜잭션을 확인한다.",
            "실제 운영 profile과 비밀 값 없는 설정으로 이전 이미지·DB schema의 호환성을 비교한다."
          ],
          "source": "https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-2.4-Release-Notes"
        },
        {
          "id": "2-6",
          "name": "2.6",
          "fact": "순환 참조 기본 거부와 MVC 경로 매칭 변경을 확인한다.",
          "compatibility": "사용 중인 MVC path matcher와 외부 Swagger 도구의 지원 범위를 대조한다.",
          "risk": "순환 의존을 임시 허용하는 것으로 구조 결함을 해결했다고 보지 않는다.",
          "checks": [
            "동적 경로·후행 slash·API 문서 endpoint와 bean cycle을 검사한다.",
            "starter 추가·제거 후 context 기동, health/readiness, 인증 API와 DB 트랜잭션을 확인한다.",
            "실제 운영 profile과 비밀 값 없는 설정으로 이전 이미지·DB schema의 호환성을 비교한다."
          ],
          "source": "https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-2.6-Release-Notes"
        },
        {
          "id": "2-7",
          "name": "2.7",
          "fact": "Boot 3 이전 전환 준비 계열이며 Security 5.8 전환 경로를 검토할 수 있다.",
          "compatibility": "Boot 3 전환 전에 의존성·deprecated API·JDK 17 준비를 확인한다.",
          "risk": "2.7 문서가 남아 있다는 이유로 OSS 지원 중이라고 판단하지 않는다.",
          "checks": [
            "SecurityFilterChain 방식·제거 예정 설정과 API 경고를 수집한다.",
            "starter 추가·제거 후 context 기동, health/readiness, 인증 API와 DB 트랜잭션을 확인한다.",
            "실제 운영 profile과 비밀 값 없는 설정으로 이전 이미지·DB schema의 호환성을 비교한다."
          ],
          "source": "https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.0-Migration-Guide"
        },
        {
          "id": "3-0",
          "name": "3.0",
          "fact": "Java 17 이상·Framework 6·Security 6·Jakarta 전환이 핵심이다.",
          "compatibility": "Servlet 6.0·JPA 3.1과 jakarta 의존성을 BOM 기준으로 맞춘다.",
          "risk": "javax 의존·삭제된 API·설정 이름을 함께 정리한다.",
          "checks": [
            "Servlet filter·JPA·Validation·오류 dispatch 권한을 비교한다.",
            "starter 추가·제거 후 context 기동, health/readiness, 인증 API와 DB 트랜잭션을 확인한다.",
            "실제 운영 profile과 비밀 값 없는 설정으로 이전 이미지·DB schema의 호환성을 비교한다."
          ],
          "source": "https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.0-Migration-Guide"
        },
        {
          "id": "3-1",
          "name": "3.1",
          "fact": "Service Connection과 개발·테스트 서비스 연동 구성을 점검한다.",
          "compatibility": "Testcontainers·Docker Compose·DB 드라이버를 실제 지원 버전으로 고정한다.",
          "risk": "개발용 서비스 설정이 운영 profile로 유입되지 않아야 한다.",
          "checks": [
            "컨테이너 준비 지연·DB 포트 변경·종료 후 정리를 검증한다.",
            "starter 추가·제거 후 context 기동, health/readiness, 인증 API와 DB 트랜잭션을 확인한다.",
            "실제 운영 profile과 비밀 값 없는 설정으로 이전 이미지·DB schema의 호환성을 비교한다."
          ],
          "source": "https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.1-Release-Notes"
        },
        {
          "id": "3-2",
          "name": "3.2",
          "fact": "Framework 6.1과 Java 21 가상 스레드·관측 기능의 적용을 점검한다.",
          "compatibility": "가상 스레드 기능 사용 시 JDK 조건과 드라이버·풀 한도를 확인한다.",
          "risk": "가상 스레드 활성화만으로 외부 시스템 병목이 사라지지 않는다.",
          "checks": [
            "동시 요청·DB 풀·MDC·트레이스 전파·종료를 비교한다.",
            "starter 추가·제거 후 context 기동, health/readiness, 인증 API와 DB 트랜잭션을 확인한다.",
            "실제 운영 profile과 비밀 값 없는 설정으로 이전 이미지·DB schema의 호환성을 비교한다."
          ],
          "source": "https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.2-Release-Notes"
        },
        {
          "id": "3-3",
          "name": "3.3",
          "fact": "Minor 업그레이드도 BOM·관측·이미지 빌드 변화의 영향을 받는다.",
          "compatibility": "해당 3.3 패치의 Java·플러그인·Cloud 호환 범위를 확인한다.",
          "risk": "Framework나 Micrometer만 임의 상향해 BOM 검증 범위를 벗어나지 않는다.",
          "checks": [
            "메트릭 이름·태그·보안·빌드팩 이미지 기동을 비교한다.",
            "starter 추가·제거 후 context 기동, health/readiness, 인증 API와 DB 트랜잭션을 확인한다.",
            "실제 운영 profile과 비밀 값 없는 설정으로 이전 이미지·DB schema의 호환성을 비교한다."
          ],
          "source": "https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.3-Release-Notes"
        },
        {
          "id": "3-4",
          "name": "3.4",
          "fact": "Framework 6.2와 테스트·의존성 전환 사항을 점검하는 계열이다.",
          "compatibility": "기존 mock bean·테스트 컨텍스트와 BOM 변화를 대조한다.",
          "risk": "테스트 API의 deprecated 경고와 실제 대체 방식의 의미 차이를 확인한다.",
          "checks": [
            "테스트 대역·동일 타입 bean 선택·HTTP client 타임아웃을 비교한다.",
            "starter 추가·제거 후 context 기동, health/readiness, 인증 API와 DB 트랜잭션을 확인한다.",
            "실제 운영 profile과 비밀 값 없는 설정으로 이전 이미지·DB schema의 호환성을 비교한다."
          ],
          "source": "https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.4-Release-Notes"
        },
        {
          "id": "3-5",
          "name": "3.5",
          "fact": "Boot 4로 전환하기 전 제거 예정 API·설정과 의존성을 정리할 기준 계열이다.",
          "compatibility": "개별 패치의 Java 상한과 Spring Cloud release train을 확인한다.",
          "risk": "3.5에서 동작하는 starter가 Boot 4에서 동일 artifact로 호환된다고 가정하지 않는다.",
          "checks": [
            "deprecated 경고 목록과 Jackson·테스트 스타터 의존 트리를 기록한다.",
            "starter 추가·제거 후 context 기동, health/readiness, 인증 API와 DB 트랜잭션을 확인한다.",
            "실제 운영 profile과 비밀 값 없는 설정으로 이전 이미지·DB schema의 호환성을 비교한다."
          ],
          "source": "https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.5-Release-Notes"
        },
        {
          "id": "4-0",
          "name": "4.0",
          "fact": "Framework 7·모듈화·Jackson 3 중심 전환을 별도로 수행한다.",
          "compatibility": "변경된 starter·테스트 모듈과 Servlet 컨테이너 요구 조건을 확인한다.",
          "risk": "JSON 직렬화와 패키지 이동, 지원이 제거된 통합 기능을 점검한다.",
          "checks": [
            "일시 Jackson 2 경로와 Jackson 3 경로의 요청/응답 계약을 비교한다.",
            "starter 추가·제거 후 context 기동, health/readiness, 인증 API와 DB 트랜잭션을 확인한다.",
            "실제 운영 profile과 비밀 값 없는 설정으로 이전 이미지·DB schema의 호환성을 비교한다."
          ],
          "source": "https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide"
        },
        {
          "id": "4-1",
          "name": "4.1",
          "fact": "현재 문서의 4.1 계열 요구 조건은 JDK·Servlet·GraalVM별로 구분해 조회한다.",
          "compatibility": "기준일 확인한 4.1.2 문서는 Java 17 이상·27까지, Framework 7.0.10 이상을 명시한다.",
          "risk": "이 조합을 이전 4.0·3.x나 향후 4.1 패치 전체에 일반화하지 않는다.",
          "checks": [
            "JDK 17·21·25 중 대상 조합의 기동과 네이티브 사용 시 별도 빌드를 검증한다.",
            "starter 추가·제거 후 context 기동, health/readiness, 인증 API와 DB 트랜잭션을 확인한다.",
            "실제 운영 profile과 비밀 값 없는 설정으로 이전 이미지·DB schema의 호환성을 비교한다."
          ],
          "source": "https://docs.spring.io/spring-boot/system-requirements.html"
        }
      ]
    },
    {
      "id": "python",
      "name": "Python",
      "domain": "development",
      "scope": "Python 2.7·3.5–3.15 계열을 구분하며 CPython 언어·표준 라이브러리와 C extension ABI를 함께 관리한다.",
      "source": "https://devguide.python.org/versions/",
      "relatedTechnologies": [
        "fastapi",
        "node",
        "java"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "python --version·구현·ABI·OS/CPU와 requirements 잠금 파일을 기록한다.",
        "버전별 What’s New·제거 모듈·deprecated 경고를 확인한다.",
        "각 OS에서 새 venv를 만들고 wheel 가용성을 검증한다.",
        "직렬화·시간대·async 취소·동시성·CLI 인코딩을 회귀 검증한다."
      ],
      "platform": "Windows python과 Linux python3는 같은 소스를 사용하되 venv는 공유하지 않는다. pathlib·UTF-8·sys.executable을 사용하고 파일 대소문자와 subprocess 인자 배열을 확인한다.",
      "handoff": "Python patch·wheel/ABI·잠금 파일·OS별 실행 로그와 삭제 모듈 대체 경로를 인계한다.",
      "families": [
        {
          "id": "2-7",
          "name": "2.7",
          "fact": "Python 2 계열은 Python 3의 문자열·바이트·나눗셈·라이브러리 차이를 별도로 다룬다.",
          "compatibility": "Python 3 패키지와의 호환을 가정하지 않고 지원 종료 계열의 이전 계획을 세운다.",
          "risk": "자동 구문 변환만으로 데이터 인코딩과 계산 의미가 보존되지 않는다.",
          "checks": [
            "한글 입력·정수 나눗셈·dict 순회·pickle 데이터를 비교한다.",
            "깨끗한 venv에서 잠금 의존성을 설치하고 단위·통합·CLI 종료 코드를 확인한다.",
            "한글 파일 경로·UTC 시간·JSON·async 취소와 native extension import를 양 OS에서 검증한다."
          ],
          "source": "https://docs.python.org/3/howto/pyporting.html"
        },
        {
          "id": "3-5-3-7",
          "name": "3.5–3.7",
          "fact": "async/await·f-string·dataclass의 도입 경계는 각각의 minor로 구분한다.",
          "compatibility": "3.5에서 f-string, 3.6에서 dataclass 기본 제공을 가정하지 않는다.",
          "risk": "종료된 계열의 오래된 의존성과 TLS를 최신 환경에 그대로 옮기지 않는다.",
          "checks": [
            "구문 컴파일·async 실행·dataclass 대체 의존성을 타깃 minor별 확인한다.",
            "깨끗한 venv에서 잠금 의존성을 설치하고 단위·통합·CLI 종료 코드를 확인한다.",
            "한글 파일 경로·UTC 시간·JSON·async 취소와 native extension import를 양 OS에서 검증한다."
          ],
          "source": "https://docs.python.org/3.7/whatsnew/3.7.html"
        },
        {
          "id": "3-8",
          "name": "3.8",
          "fact": "Assignment expression·positional-only parameter 등 언어 기능의 도입 계열이다.",
          "compatibility": "패키지 Requires-Python과 typing 기능의 제공 버전을 확인한다.",
          "risk": "새 구문을 이전 인터프리터에서 import하면 실행 전 SyntaxError가 난다.",
          "checks": [
            "CLI·동적 import·함수 인자 전달과 문법 호환성을 점검한다.",
            "깨끗한 venv에서 잠금 의존성을 설치하고 단위·통합·CLI 종료 코드를 확인한다.",
            "한글 파일 경로·UTC 시간·JSON·async 취소와 native extension import를 양 OS에서 검증한다."
          ],
          "source": "https://docs.python.org/3.8/whatsnew/3.8.html"
        },
        {
          "id": "3-9",
          "name": "3.9",
          "fact": "내장 컬렉션 generic 표기와 dict 병합을 사용하는 전환 계열이다.",
          "compatibility": "list[str] 등 타입 표기와 런타임 타입 평가 도구를 확인한다.",
          "risk": "타입 힌트가 실행 중 평가되는 프레임워크는 구버전과 다르게 동작할 수 있다.",
          "checks": [
            "Pydantic·dataclass·typing introspection 결과를 비교한다.",
            "깨끗한 venv에서 잠금 의존성을 설치하고 단위·통합·CLI 종료 코드를 확인한다.",
            "한글 파일 경로·UTC 시간·JSON·async 취소와 native extension import를 양 OS에서 검증한다."
          ],
          "source": "https://docs.python.org/3.9/whatsnew/3.9.html"
        },
        {
          "id": "3-10",
          "name": "3.10",
          "fact": "Structural pattern matching과 union type 표기가 주요 언어 변화다.",
          "compatibility": "C extension·프레임워크의 지원 minor를 확인한다.",
          "risk": "match에서 값 패턴과 캡처 패턴을 혼동하면 분기가 잘못될 수 있다.",
          "checks": [
            "유효·누락·예외 입력으로 pattern 분기와 검증 오류를 확인한다.",
            "깨끗한 venv에서 잠금 의존성을 설치하고 단위·통합·CLI 종료 코드를 확인한다.",
            "한글 파일 경로·UTC 시간·JSON·async 취소와 native extension import를 양 OS에서 검증한다."
          ],
          "source": "https://docs.python.org/3.10/whatsnew/3.10.html"
        },
        {
          "id": "3-11",
          "name": "3.11",
          "fact": "ExceptionGroup·TaskGroup·tomllib 등 표준 기능이 추가된 계열이다.",
          "compatibility": "async 의존성과 예외 그룹 처리 지원을 확인한다.",
          "risk": "동시 작업 실패가 단일 예외로만 전달된다는 기존 가정이 깨질 수 있다.",
          "checks": [
            "동시 task 다중 실패·취소 전파·정리 함수를 검증한다.",
            "깨끗한 venv에서 잠금 의존성을 설치하고 단위·통합·CLI 종료 코드를 확인한다.",
            "한글 파일 경로·UTC 시간·JSON·async 취소와 native extension import를 양 OS에서 검증한다."
          ],
          "source": "https://docs.python.org/3.11/whatsnew/3.11.html"
        },
        {
          "id": "3-12",
          "name": "3.12",
          "fact": "distutils 제거와 typing 구문·패키징 전환을 점검한다.",
          "compatibility": "빌드 backend·setuptools·C extension wheel 지원을 확인한다.",
          "risk": "오래된 setup 도구가 stdlib distutils를 전제로 할 수 있다.",
          "checks": [
            "깨끗한 venv에서 wheel 설치와 source build를 분리 검증한다.",
            "깨끗한 venv에서 잠금 의존성을 설치하고 단위·통합·CLI 종료 코드를 확인한다.",
            "한글 파일 경로·UTC 시간·JSON·async 취소와 native extension import를 양 OS에서 검증한다."
          ],
          "source": "https://docs.python.org/3.12/whatsnew/3.12.html"
        },
        {
          "id": "3-13",
          "name": "3.13",
          "fact": "실험적 free-threaded 빌드와 표준 빌드를 구분하고 제거된 모듈을 검토한다.",
          "compatibility": "cp313과 free-threaded ABI를 같은 wheel 환경으로 취급하지 않는다.",
          "risk": "GIL 비활성화가 모든 확장 모듈의 스레드 안전을 보장하지 않는다.",
          "checks": [
            "공유 상태·C extension·CPU 작업을 선택한 빌드별 검증한다.",
            "깨끗한 venv에서 잠금 의존성을 설치하고 단위·통합·CLI 종료 코드를 확인한다.",
            "한글 파일 경로·UTC 시간·JSON·async 취소와 native extension import를 양 OS에서 검증한다."
          ],
          "source": "https://docs.python.org/3.13/whatsnew/3.13.html"
        },
        {
          "id": "3-14",
          "name": "3.14",
          "fact": "타입 annotation 평가·동시 실행 관련 변경은 버전별 What’s New로 대조한다.",
          "compatibility": "typing introspection·프레임워크·wheel의 3.14 지원을 확인한다.",
          "risk": "annotations를 즉시 계산된 객체로 가정한 도구의 동작을 검사한다.",
          "checks": [
            "함수·클래스 annotation 조회와 모델 생성·multiprocessing 경로를 확인한다.",
            "깨끗한 venv에서 잠금 의존성을 설치하고 단위·통합·CLI 종료 코드를 확인한다.",
            "한글 파일 경로·UTC 시간·JSON·async 취소와 native extension import를 양 OS에서 검증한다."
          ],
          "source": "https://docs.python.org/3.14/whatsnew/3.14.html"
        },
        {
          "id": "3-15",
          "name": "3.15",
          "fact": "기준일 공식 상태표의 bugfix 계열이며 변경 세부는 3.15 What’s New를 기준으로 검토한다.",
          "compatibility": "FastAPI·Pydantic·DB 드라이버·native wheel의 3.15 지원을 각각 확인한다.",
          "risk": "최신 인터프리터 공개만으로 기존 잠금 파일의 설치 성공을 보장하지 않는다.",
          "checks": [
            "새 venv 설치·type introspection·async 서버·C extension import를 검증한다.",
            "깨끗한 venv에서 잠금 의존성을 설치하고 단위·통합·CLI 종료 코드를 확인한다.",
            "한글 파일 경로·UTC 시간·JSON·async 취소와 native extension import를 양 OS에서 검증한다."
          ],
          "source": "https://docs.python.org/3.15/whatsnew/3.15.html"
        }
      ]
    },
    {
      "id": "node",
      "name": "Node.js",
      "domain": "development",
      "scope": "Node major·LTS 상태와 런타임 ESM/CJS·OpenSSL·native addon·패키지 관리자 조합을 구분한다. 지원 상태는 공식 일정표의 기준일을 따른다.",
      "source": "https://nodejs.org/en/about/previous-releases",
      "relatedTechnologies": [
        "react",
        "fastapi",
        "jenkins"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "node·패키지 관리자·OS/CPU·lockfile 및 engines 조건을 기록한다.",
        "native addon은 새 런타임 ABI에서 다시 설치·빌드한다.",
        "CJS/ESM·exports·TLS·fetch·테스트 runner 동작을 대조한다.",
        "동일 요청에서 event loop 지연·메모리·종료 신호와 요청 유실을 검증한다."
      ],
      "platform": "Windows node.exe와 Linux node는 OS별 바이너리를 사용한다. node_modules를 OS 간 공유하지 않고 npm.cmd/프로세스 실행·경로·signal 차이를 확인한다.",
      "handoff": "정확한 Node patch·npm/pnpm 버전·잠금 파일·addon 빌드·취약점 및 종료 시험 결과를 인계한다.",
      "families": [
        {
          "id": "10-12",
          "name": "10–12",
          "fact": "오래된 LTS 계열은 최신 패키지 engines와 모듈 지원 조건을 충족하지 않을 수 있다.",
          "compatibility": "기준일 공식 일정표에서 종료 상태를 확인하고 이전 계획을 세운다.",
          "risk": "새 패키지 구문·ESM·보안 패치가 구버전에 제공된다고 가정하지 않는다.",
          "checks": [
            "의존 트리의 최소 Node 조건과 구문 컴파일 실패를 목록화한다.",
            "깨끗한 설치 후 native addon·모듈 import·TLS 프록시와 HTTP 요청을 검증한다.",
            "장시간 요청 중 종료·재기동 시 요청 유실·포트 해제·열린 핸들을 확인한다."
          ],
          "source": "https://nodejs.org/en/about/previous-releases"
        },
        {
          "id": "14-16",
          "name": "14–16",
          "fact": "이전 세대 LTS이며 CJS/ESM·native addon의 전환 기반을 확인한다.",
          "compatibility": "패키지별 exports·엔진 범위·플랫폼 wheel과 유사한 prebuilt binary를 확인한다.",
          "risk": "종료된 Node 계열의 npm 설치 성공이 운영 적합성을 의미하지 않는다.",
          "checks": [
            "require/import와 addon 재빌드·TLS 연결을 최신 후보와 비교한다.",
            "깨끗한 설치 후 native addon·모듈 import·TLS 프록시와 HTTP 요청을 검증한다.",
            "장시간 요청 중 종료·재기동 시 요청 유실·포트 해제·열린 핸들을 확인한다."
          ],
          "source": "https://nodejs.org/en/about/previous-releases"
        },
        {
          "id": "18",
          "name": "18",
          "fact": "내장 fetch·테스트 runner 등 런타임 제공 기능과 기존 polyfill 충돌을 점검한다.",
          "compatibility": "정확한 minor에서의 API 안정성과 HTTP client·TLS 구성을 확인한다.",
          "risk": "실험 기능의 도입 시점을 해당 major 전체로 일반화하지 않는다.",
          "checks": [
            "fetch 타임아웃·프록시·stream·기존 HTTP wrapper를 회귀 검증한다.",
            "깨끗한 설치 후 native addon·모듈 import·TLS 프록시와 HTTP 요청을 검증한다.",
            "장시간 요청 중 종료·재기동 시 요청 유실·포트 해제·열린 핸들을 확인한다."
          ],
          "source": "https://nodejs.org/en/blog/announcements/v18-release-announce"
        },
        {
          "id": "20",
          "name": "20",
          "fact": "Permission model·테스트 runner 등 20 계열 도입 기능을 점검한다.",
          "compatibility": "정확한 minor의 안정성·API 제공 여부와 addon 지원을 확인한다.",
          "risk": "Permission model 사용이 외부 프로세스 전체의 완전한 격리를 의미하지 않는다.",
          "checks": [
            "파일·프로세스 권한과 테스트 runner 종료 코드를 확인한다.",
            "깨끗한 설치 후 native addon·모듈 import·TLS 프록시와 HTTP 요청을 검증한다.",
            "장시간 요청 중 종료·재기동 시 요청 유실·포트 해제·열린 핸들을 확인한다."
          ],
          "source": "https://nodejs.org/en/blog/announcements/v20-release-announce"
        },
        {
          "id": "22",
          "name": "22",
          "fact": "ESM/CJS 연동·내장 기능의 변경은 minor별 안정성과 플래그를 구분한다.",
          "compatibility": "기준일 공식 표의 LTS 상태와 라이브러리 엔진 조건을 확인한다.",
          "risk": "동일 major라도 require(ESM) 등 세부 동작이 patch/minor에 따라 다를 수 있다.",
          "checks": [
            "동기 require·top-level await·패키지 exports 경로를 비교한다.",
            "깨끗한 설치 후 native addon·모듈 import·TLS 프록시와 HTTP 요청을 검증한다.",
            "장시간 요청 중 종료·재기동 시 요청 유실·포트 해제·열린 핸들을 확인한다."
          ],
          "source": "https://nodejs.org/en/blog/announcements/v22-release-announce"
        },
        {
          "id": "24",
          "name": "24",
          "fact": "해당 LTS 계열의 의존성과 런타임 변경은 릴리스 노트와 API 안정성 표를 따른다.",
          "compatibility": "V8·OpenSSL·테스트 도구·패키지 관리자의 지원 범위를 확인한다.",
          "risk": "오래된 번들러나 native addon이 최신 V8와 호환된다고 가정하지 않는다.",
          "checks": [
            "번들링·메모리·TLS·addon 설치를 같은 lockfile에서 검증한다.",
            "깨끗한 설치 후 native addon·모듈 import·TLS 프록시와 HTTP 요청을 검증한다.",
            "장시간 요청 중 종료·재기동 시 요청 유실·포트 해제·열린 핸들을 확인한다."
          ],
          "source": "https://nodejs.org/docs/latest-v24.x/api/"
        },
        {
          "id": "26",
          "name": "26",
          "fact": "기준일 공식 일정표에서 LTS로 표시된 계열이다.",
          "compatibility": "실제 배포 patch와 프레임워크·native addon의 지원을 확인한다.",
          "risk": "최신 LTS 표기만으로 현재 앱이 검증된 것으로 표시하지 않는다.",
          "checks": [
            "CI·배포 이미지에서 전체 설치와 핵심 API 회귀를 실행한다.",
            "깨끗한 설치 후 native addon·모듈 import·TLS 프록시와 HTTP 요청을 검증한다.",
            "장시간 요청 중 종료·재기동 시 요청 유실·포트 해제·열린 핸들을 확인한다."
          ],
          "source": "https://nodejs.org/en/about/previous-releases"
        },
        {
          "id": "27",
          "name": "27 Alpha",
          "fact": "공식 기준일 표에서 Alpha로 구분되며 27 이후 릴리스 주기 변경 안내가 있다.",
          "compatibility": "Alpha·Current·LTS 상태를 날짜와 함께 기록하고 운영 기본값으로 자동 선택하지 않는다.",
          "risk": "과거 홀수 major 규칙을 이후 계열에도 그대로 적용하지 않는다.",
          "checks": [
            "격리 환경에서만 호환성 탐색을 수행하고 검증·미지원 의존성을 분리한다.",
            "깨끗한 설치 후 native addon·모듈 import·TLS 프록시와 HTTP 요청을 검증한다.",
            "장시간 요청 중 종료·재기동 시 요청 유실·포트 해제·열린 핸들을 확인한다."
          ],
          "source": "https://nodejs.org/en/about/previous-releases"
        }
      ]
    },
    {
      "id": "react",
      "name": "React",
      "domain": "development",
      "scope": "React 15부터 19 계열과 DOM renderer·타입·라우터·SSR/RSC 프레임워크 호환을 구분한다. React의 major와 프레임워크 버전을 혼동하지 않는다.",
      "source": "https://react.dev/versions",
      "relatedTechnologies": [
        "node",
        "spring",
        "fastapi"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "react·react-dom·타입 패키지·라우터·프레임워크 버전을 확인한다.",
        "major별 upgrade guide와 deprecated 경고를 확인한다.",
        "렌더링·effect·서버 hydration·폼·에러 경로를 계약으로 비교한다.",
        "접근성·키보드·초기 로딩·상태 보존·실사용 경로를 검증한다."
      ],
      "platform": "빌드 스크립트는 Node 공통 구현을 사용하며 node_modules는 OS별로 설치한다. Linux의 import 대소문자·정적 자산 경로와 Windows 파일 감시 차이를 확인한다.",
      "handoff": "정확한 React/DOM/프레임워크 패치·보안 권고·렌더링 경고·브라우저/SSR 검증을 인계한다.",
      "families": [
        {
          "id": "15",
          "name": "15",
          "fact": "레거시 문서 계열의 class component·DOM 동작을 이전 기준으로 보관한다.",
          "compatibility": "현행 라우터·테스트 도구의 지원 범위를 별도로 확인한다.",
          "risk": "레거시 문서를 현재 권장 API 목록으로 사용하지 않는다.",
          "checks": [
            "class lifecycle·refs·서드파티 위젯을 전환 후보와 비교한다.",
            "브라우저에서 주요 사용자 흐름·키보드·로딩/오류/빈 상태를 확인한다.",
            "SSR 사용 시 hydration 오류·서버/클라이언트 경계·상태 보존을 확인한다."
          ],
          "source": "https://15.react.dev/"
        },
        {
          "id": "16",
          "name": "16",
          "fact": "렌더러 전환·Error Boundary·Fragment 계열 기능은 minor별 도입 시점을 구분한다.",
          "compatibility": "React와 renderer의 일치 및 deprecated lifecycle 사용을 점검한다.",
          "risk": "모든 16.x에 Hooks가 있다고 가정하지 않는다.",
          "checks": [
            "오류 경계·목록 key·기존 포털과 위젯 mount/unmount를 검증한다.",
            "브라우저에서 주요 사용자 흐름·키보드·로딩/오류/빈 상태를 확인한다.",
            "SSR 사용 시 hydration 오류·서버/클라이언트 경계·상태 보존을 확인한다."
          ],
          "source": "https://16.react.dev/"
        },
        {
          "id": "16-8",
          "name": "16.8 Hooks",
          "fact": "Hooks 도입 계열이며 Hook 호출 순서와 effect 의존성이 핵심이다.",
          "compatibility": "함수 컴포넌트와 Hook 지원 도구·lint 규칙을 확인한다.",
          "risk": "조건부 Hook·stale closure·누락된 cleanup으로 상태가 어긋날 수 있다.",
          "checks": [
            "조건 변경·재마운트·요청 취소에서 effect cleanup을 확인한다.",
            "브라우저에서 주요 사용자 흐름·키보드·로딩/오류/빈 상태를 확인한다.",
            "SSR 사용 시 hydration 오류·서버/클라이언트 경계·상태 보존을 확인한다."
          ],
          "source": "https://legacy.reactjs.org/blog/2019/02/06/react-v16.8.0.html"
        },
        {
          "id": "17",
          "name": "17",
          "fact": "점진적 업그레이드를 위한 이벤트 처리 경계와 새 JSX transform을 확인한다.",
          "compatibility": "새 JSX transform은 빌드 도구 설정과 함께 점검한다.",
          "risk": "서로 다른 React root와 외부 DOM 이벤트의 전파 가정이 달라질 수 있다.",
          "checks": [
            "중첩 root·외부 클릭·이벤트 stopPropagation을 비교한다.",
            "브라우저에서 주요 사용자 흐름·키보드·로딩/오류/빈 상태를 확인한다.",
            "SSR 사용 시 hydration 오류·서버/클라이언트 경계·상태 보존을 확인한다."
          ],
          "source": "https://legacy.reactjs.org/blog/2020/10/20/react-v17.html"
        },
        {
          "id": "18",
          "name": "18.0–18.2",
          "fact": "createRoot·자동 batching·개발 StrictMode의 effect 재실행을 점검한다.",
          "compatibility": "ReactDOM legacy render와 createRoot 경로를 구분한다.",
          "risk": "개발 모드의 중복 실행을 운영 실행 횟수와 혼동하지 않는다.",
          "checks": [
            "중복 구독·cleanup·batching 이후 즉시 DOM 읽기와 transition 상태를 검증한다.",
            "브라우저에서 주요 사용자 흐름·키보드·로딩/오류/빈 상태를 확인한다.",
            "SSR 사용 시 hydration 오류·서버/클라이언트 경계·상태 보존을 확인한다."
          ],
          "source": "https://react.dev/blog/2022/03/08/react-18-upgrade-guide"
        },
        {
          "id": "18-3",
          "name": "18.3",
          "fact": "React 19로 이전하기 위한 deprecated API 경고를 확인할 수 있는 계열이다.",
          "compatibility": "React/DOM·타입·테스트 도구를 함께 맞춘다.",
          "risk": "경고만 숨기고 제거된 API 의존을 남기지 않는다.",
          "checks": [
            "업그레이드 경고를 수집하고 해당 사용자 흐름을 회귀 검증한다.",
            "브라우저에서 주요 사용자 흐름·키보드·로딩/오류/빈 상태를 확인한다.",
            "SSR 사용 시 hydration 오류·서버/클라이언트 경계·상태 보존을 확인한다."
          ],
          "source": "https://react.dev/blog/2024/04/25/react-19-upgrade-guide"
        },
        {
          "id": "19-0",
          "name": "19.0",
          "fact": "Actions·ref 전달 등 새 API와 제거 API의 영향을 구분한다.",
          "compatibility": "RSC 사용 시 해당 프레임워크·서버 패치와 공식 보안 권고를 확인한다.",
          "risk": "RSC 제공 도구의 버전과 React 자체 버전을 하나로 취급하지 않는다.",
          "checks": [
            "폼 pending·중복 제출·실패 복구·ref cleanup을 검증한다.",
            "브라우저에서 주요 사용자 흐름·키보드·로딩/오류/빈 상태를 확인한다.",
            "SSR 사용 시 hydration 오류·서버/클라이언트 경계·상태 보존을 확인한다."
          ],
          "source": "https://react.dev/blog/2024/12/05/react-19"
        },
        {
          "id": "19-1-19-3",
          "name": "19.1–19.3",
          "fact": "19 계열 minor와 보안 patch는 공식 버전 목록·각 릴리스 노트에서 구분한다.",
          "compatibility": "기준일 버전 목록의 19.3을 확인하되 실제 프레임워크 지원 범위와 patch를 재확인한다.",
          "risk": "최신 minor 설치가 서버 컴포넌트 보안 패치·프레임워크 권고 준수를 자동 보장하지 않는다.",
          "checks": [
            "SSR/RSC·Suspense·컴파일러 활성 여부를 기존 19 계열과 비교한다.",
            "브라우저에서 주요 사용자 흐름·키보드·로딩/오류/빈 상태를 확인한다.",
            "SSR 사용 시 hydration 오류·서버/클라이언트 경계·상태 보존을 확인한다."
          ],
          "source": "https://react.dev/versions"
        }
      ]
    },
    {
      "id": "fastapi",
      "name": "FastAPI",
      "domain": "development",
      "scope": "FastAPI 0.x를 Pydantic·Starlette·Python·ASGI 서버의 전환 구간별로 구분한다. 존재하지 않는 FastAPI 1/2 계열로 분류하지 않는다.",
      "source": "https://fastapi.tiangolo.com/release-notes/",
      "relatedTechnologies": [
        "python",
        "node",
        "react"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "FastAPI·Starlette·Pydantic·Uvicorn·Python의 정확한 버전과 잠금 파일을 기록한다.",
        "OpenAPI·입출력 모델·dependency yield 수명·lifespan을 대조한다.",
        "동기 DB 호출과 async 이벤트 루프 경계를 점검한다.",
        "인증·스키마·에러 응답·스트리밍·요청 취소를 회귀 검증한다."
      ],
      "platform": "Windows/Linux별 새 venv를 사용한다. ASGI worker·signal·파일 reload 차이를 확인하고 Linux 전용 프로세스 서버를 Windows의 공통 실행기로 가정하지 않는다.",
      "handoff": "OpenAPI diff·의존성 버전·Pydantic 입력/출력 차이·자원 해제·ASGI 부하 결과를 인계한다.",
      "families": [
        {
          "id": "pre-0-100",
          "name": "0.95–0.99",
          "fact": "Pydantic 1 기반 기존 모델에서 0.100 이후로 이전하는 경계를 확인한다.",
          "compatibility": "기존 BaseModel·validator·Config와 라이브러리의 지원 범위를 확인한다.",
          "risk": "Pydantic 2 전환 때 API 이름만 바꾸고 직렬화 의미 차이를 놓치지 않는다.",
          "checks": [
            "날짜·Decimal·Optional·ORM 응답 스키마를 기존 결과와 비교한다.",
            "유효·누락·경계 입력의 상태 코드·응답 JSON과 OpenAPI schema를 비교한다.",
            "StreamingResponse·연결 종료·dependency cleanup·DB 세션 종료를 검증한다."
          ],
          "source": "https://fastapi.tiangolo.com/how-to/migrate-from-pydantic-v1-to-pydantic-v2/"
        },
        {
          "id": "0-100",
          "name": "0.100",
          "fact": "Pydantic 2 지원 도입을 기준으로 모델 전환을 구분한다.",
          "compatibility": "직접·간접 Pydantic 의존과 BaseModel 종류를 확인한다.",
          "risk": "v1/v2 모델을 중첩해 사용하는 조합을 임의 허용하지 않는다.",
          "checks": [
            "model_validate/model_dump·validator·ORM attribute 읽기를 검증한다.",
            "유효·누락·경계 입력의 상태 코드·응답 JSON과 OpenAPI schema를 비교한다.",
            "StreamingResponse·연결 종료·dependency cleanup·DB 세션 종료를 검증한다."
          ],
          "source": "https://fastapi.tiangolo.com/how-to/migrate-from-pydantic-v1-to-pydantic-v2/"
        },
        {
          "id": "0-106-0-110",
          "name": "0.106–0.110",
          "fact": "yield dependency의 종료·예외 처리 변화가 있는 전환 구간이다.",
          "compatibility": "FastAPI와 Starlette의 실제 patch 및 StreamingResponse 사용을 확인한다.",
          "risk": "예외를 삼킨 dependency와 응답 이후 자원 사용이 기존 가정에 의존할 수 있다.",
          "checks": [
            "yield 전후 로그·예외 재발생·세션 close 순서를 관찰한다.",
            "유효·누락·경계 입력의 상태 코드·응답 JSON과 OpenAPI schema를 비교한다.",
            "StreamingResponse·연결 종료·dependency cleanup·DB 세션 종료를 검증한다."
          ],
          "source": "https://fastapi.tiangolo.com/advanced/advanced-dependencies/"
        },
        {
          "id": "0-115",
          "name": "0.115 계열",
          "fact": "Query parameter model 등 입력 모델 기능은 도입 버전을 확인한다.",
          "compatibility": "Python 타입·Pydantic 버전·OpenAPI client 생성기를 함께 검증한다.",
          "risk": "기존 query field의 필수성·별칭·추가 필드 처리 정책이 달라질 수 있다.",
          "checks": [
            "반복 query·별칭·알 수 없는 필드·기본값을 검증한다.",
            "유효·누락·경계 입력의 상태 코드·응답 JSON과 OpenAPI schema를 비교한다.",
            "StreamingResponse·연결 종료·dependency cleanup·DB 세션 종료를 검증한다."
          ],
          "source": "https://fastapi.tiangolo.com/tutorial/query-param-models/"
        },
        {
          "id": "0-118-0-119",
          "name": "0.118–0.119",
          "fact": "Streaming과 yield 수명, Pydantic 전환 지원을 해당 릴리스별로 확인한다.",
          "compatibility": "점진 전환 지원 범위와 Python minor 제한을 확인한다.",
          "risk": "구버전 모델 지원이 무기한 유지된다고 가정하지 않는다.",
          "checks": [
            "stream 완료 전후 DB 자원 수명과 v1/v2 엔드포인트를 비교한다.",
            "유효·누락·경계 입력의 상태 코드·응답 JSON과 OpenAPI schema를 비교한다.",
            "StreamingResponse·연결 종료·dependency cleanup·DB 세션 종료를 검증한다."
          ],
          "source": "https://fastapi.tiangolo.com/how-to/migrate-from-pydantic-v1-to-pydantic-v2/"
        },
        {
          "id": "0-120-0-163",
          "name": "0.120–0.163",
          "fact": "후속 0.x는 릴리스 노트의 Python·Pydantic 요구 조건과 제거 항목을 버전별로 확인한다.",
          "compatibility": "기준일 릴리스 목록은 0.163.0까지 보이며 대상 patch의 Python 지원을 다시 확인한다.",
          "risk": "넓은 0.x 구간을 호환성이 보장된 단일 버전으로 취급하지 않는다.",
          "checks": [
            "잠금 파일 설치·OpenAPI diff·lifespan·스트리밍 회귀를 대상 patch별 수행한다.",
            "유효·누락·경계 입력의 상태 코드·응답 JSON과 OpenAPI schema를 비교한다.",
            "StreamingResponse·연결 종료·dependency cleanup·DB 세션 종료를 검증한다."
          ],
          "source": "https://fastapi.tiangolo.com/release-notes/"
        }
      ]
    },
    {
      "id": "sap",
      "name": "SAP",
      "domain": "erp",
      "scope": "ECC 6.0/EHP·S/4HANA 온프레미스/Private·Public Edition·ABAP Platform을 분리한다. 제품 연도와 EHP·FPS·SPS·클라우드 release 번호는 서로 다르다.",
      "source": "https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE",
      "relatedTechnologies": [
        "java",
        "spring-boot",
        "kubernetes"
      ],
      "skills": [
        "snc-erp-process-map",
        "snc-erp-interface",
        "snc-erp-release-check",
        "snc-erp-reconciliation"
      ],
      "workflows": [
        "snc-erp",
        "snc-testing"
      ],
      "procedure": [
        "제품 edition·release·FPS/SPS·ABAP/SAP_BASIS·DB·add-on·인터페이스를 기록한다.",
        "PAM·Maintenance Planner·대상 release Conversion/Upgrade Guide로 실제 지원 경로를 확인한다.",
        "Readiness·Simplification Item·ATC·Business Partner/CVI·사용자 코드 영향을 확인한다.",
        "비운영 복제에서 합계·건수·전표·권한·배치·인터페이스와 다운타임을 검증한다."
      ],
      "platform": "SAP 서버의 지원 OS/DB는 PAM 기준이다. Windows/Linux 클라이언트 스크립트 호환성과 SAP 서버 플랫폼 인증을 구분한다. RFC/HTTP 클라이언트·인증서·네이티브 SDK는 OS/CPU별 확인한다.",
      "handoff": "edition/release·지원 경로·승인된 영향 분석·재무 대사·권한/SoD·재처리·복구 조건을 인계한다. 실 고객 설정·라이선스·지원 종료일은 고객 계약과 SAP 공식 권한 문서로 확인한다.",
      "families": [
        {
          "id": "ecc-6",
          "name": "ECC 6.0·EHP0–8",
          "fact": "ECC와 S/4HANA는 같은 제품 버전 번호가 아니며 EHP는 설치 구성과 분리해 확인한다.",
          "compatibility": "PAM·SAP_BASIS·NetWeaver·DB·add-on 기준의 지원 경로를 확인한다.",
          "risk": "모든 EHP에서 동일한 직접 conversion 경로가 열린다고 가정하지 않는다.",
          "checks": [
            "현재 시스템 component export와 Maintenance Planner 대상 경로를 대조한다.",
            "원장·재고·매출/매입 집계의 건수·금액·통화·기간을 전환 전후 대사한다.",
            "RFC/OData/IDoc 중복·재시도·취소·권한 거부와 배치 선후 관계를 검증한다."
          ],
          "source": "https://learning.sap.com/courses/sap-s-4hana-conversion-and-sap-system-upgrade/introducing-an-overview-of-an-sap-s-4hana-conversion_af68bb97-472f-4b8d-aea6-26e8e3c9bd5b"
        },
        {
          "id": "s4-1511-1709",
          "name": "S/4HANA 1511·1610·1709",
          "fact": "초기 S/4HANA 계열은 대상 release별 simplification과 데이터 모델 전환을 확인한다.",
          "compatibility": "원본 release에서 현재 대상까지의 지원 경로와 중간 단계가 필요한지 확인한다.",
          "risk": "ECC 테이블·집계 접근 가정을 그대로 유지하지 않는다.",
          "checks": [
            "사용자 SQL·보고서·인터페이스의 데이터 의미와 성능을 비교한다.",
            "원장·재고·매출/매입 집계의 건수·금액·통화·기간을 전환 전후 대사한다.",
            "RFC/OData/IDoc 중복·재시도·취소·권한 거부와 배치 선후 관계를 검증한다."
          ],
          "source": "https://help.sap.com/docs/r/product/SAP_S4HANA_ON-PREMISE/1709/en-US"
        },
        {
          "id": "s4-1809-1909",
          "name": "S/4HANA 1809·1909",
          "fact": "버전별 Upgrade Guide·Simplification Item을 현재 구성에 맞게 적용한다.",
          "compatibility": "실제 add-on·Fiori·DB·ABAP 버전의 지원 조합을 확인한다.",
          "risk": "연도 번호만으로 기능 활성화와 인터페이스 지원을 추정하지 않는다.",
          "checks": [
            "주요 거래·권한·Fiori 앱·확장 코드 ATC 결과를 비교한다.",
            "원장·재고·매출/매입 집계의 건수·금액·통화·기간을 전환 전후 대사한다.",
            "RFC/OData/IDoc 중복·재시도·취소·권한 거부와 배치 선후 관계를 검증한다."
          ],
          "source": "https://help.sap.com/docs/r/product/SAP_S4HANA_ON-PREMISE/1809/en-US"
        },
        {
          "id": "s4-2020-2022",
          "name": "S/4HANA 2020·2021·2022",
          "fact": "연간 release 계열의 차이는 각 release feature scope·업그레이드 가이드로 확인한다.",
          "compatibility": "제품 release와 FPS/SPS patch·SAP Note 적용 상태를 함께 기록한다.",
          "risk": "다른 연도의 simplification 목록을 해당 시스템 검증 근거로 대체하지 않는다.",
          "checks": [
            "기간 마감·배치·CDS/OData 계약과 데이터 대사를 검증한다.",
            "원장·재고·매출/매입 집계의 건수·금액·통화·기간을 전환 전후 대사한다.",
            "RFC/OData/IDoc 중복·재시도·취소·권한 거부와 배치 선후 관계를 검증한다."
          ],
          "source": "https://learning.sap.com/courses/functions-innovations-in-sap-s-4hana-sales/using-the-simplification-item-catalog_a0206f27-5847-4602-a7a6-8f6c82d747ae"
        },
        {
          "id": "s4-2023",
          "name": "S/4HANA 2023",
          "fact": "2023 Conversion Guide와 Upgrade Guide는 원본 시스템 유형에 따라 분리 사용한다.",
          "compatibility": "ECC conversion과 기존 S/4HANA upgrade의 입력·준비 조건을 구분한다.",
          "risk": "전환 성공만으로 사용자 코드·데이터 대사·현업 승인이 완료되지 않는다.",
          "checks": [
            "Simplification Item·CVI·ATC·인터페이스 및 재무 대사를 증적으로 남긴다.",
            "원장·재고·매출/매입 집계의 건수·금액·통화·기간을 전환 전후 대사한다.",
            "RFC/OData/IDoc 중복·재시도·취소·권한 거부와 배치 선후 관계를 검증한다."
          ],
          "source": "https://help.sap.com/doc/2b87656c4eee4284a5eb8976c0fe88fc/2023/en-US/CONV_OP2023.pdf"
        },
        {
          "id": "s4-2025",
          "name": "S/4HANA 2025",
          "fact": "2025 계열은 해당 edition/release의 공식 문서·PAM으로 범위와 지원 경로를 확인한다.",
          "compatibility": "Private Edition·온프레미스의 실제 release/FPS·add-on 인증을 확인한다.",
          "risk": "2023 검증 결과를 2025 환경에 자동 적용하지 않는다.",
          "checks": [
            "대상 release별 simplification·커스텀 확장·Fiori·배치 대사를 새로 검증한다.",
            "원장·재고·매출/매입 집계의 건수·금액·통화·기간을 전환 전후 대사한다.",
            "RFC/OData/IDoc 중복·재시도·취소·권한 거부와 배치 선후 관계를 검증한다."
          ],
          "source": "https://help.sap.com/docs/r/product/SAP_S4HANA_ON-PREMISE/2025/en-US"
        },
        {
          "id": "public-edition",
          "name": "S/4HANA Cloud Public Edition",
          "fact": "Public Edition의 release 번호·표준 확장·정기 업데이트는 온프레미스 연도 계열과 다르다.",
          "compatibility": "해당 tenant release와 공개 API·communication scenario·확장 방식의 지원을 확인한다.",
          "risk": "온프레미스 수정·DB 직접 접근·배포 절차를 그대로 적용하지 않는다.",
          "checks": [
            "업데이트 전후 fit-to-standard 시나리오·공개 API 계약·회귀 자동화를 확인한다.",
            "원장·재고·매출/매입 집계의 건수·금액·통화·기간을 전환 전후 대사한다.",
            "RFC/OData/IDoc 중복·재시도·취소·권한 거부와 배치 선후 관계를 검증한다."
          ],
          "source": "https://help.sap.com/docs/SAP_S4HANA_CLOUD"
        },
        {
          "id": "abap-platform",
          "name": "ABAP Platform·ABAP Cloud",
          "fact": "제품 release와 ABAP 언어 버전·released API 사용 범위를 구분한다.",
          "compatibility": "classic ABAP과 ABAP Cloud의 허용 API·확장 모델을 확인한다.",
          "risk": "기존 unreleased object 호출이 클라우드 확장에서 허용된다고 가정하지 않는다.",
          "checks": [
            "ATC·released API 상태·RAP 권한·트랜잭션 경계를 검증한다.",
            "원장·재고·매출/매입 집계의 건수·금액·통화·기간을 전환 전후 대사한다.",
            "RFC/OData/IDoc 중복·재시도·취소·권한 거부와 배치 선후 관계를 검증한다."
          ],
          "source": "https://help.sap.com/docs/abap-cloud"
        }
      ],
      "additionalSources": [
        "https://help.sap.com/doc/2b87656c4eee4284a5eb8976c0fe88fc/2025/en-US/CONV_OP2025.pdf",
        "https://learning.sap.com/courses/learning-the-basics-of-abap-programming/understanding-abap_f23db09b-dc19-4e60-a7cb-f4d316124565"
      ]
    },
    {
      "id": "cncf",
      "name": "CNCF",
      "domain": "development",
      "scope": "CNCF는 단일 실행 제품 버전이 아니다. 프로젝트 성숙도·landscape·보안 공급망과 실제 제품 릴리스를 분리한다.",
      "source": "https://www.cncf.io/projects/",
      "relatedTechnologies": [
        "kubernetes",
        "prometheus",
        "harbor",
        "argo"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "요구 기능·실제 프로젝트·버전·성숙도·라이선스·운영 주체를 기록한다.",
        "공식 project page·보안 정책·release·호환성 표를 확인한다.",
        "PoC에서 장애·복구·가시성·데이터 이동성과 자원 비용을 비교한다.",
        "공급망·이미지 서명·SBOM·권한·업데이트 책임을 운영 계약으로 정한다."
      ],
      "platform": "프로젝트의 OS 지원과 컨트롤플레인·worker·클라이언트 지원을 분리한다. Windows 지원이 없는 서버는 Linux 또는 문서상 지원 플랫폼에 배치한다.",
      "handoff": "성숙도 확인일·평가 대상 버전·운영 책임·보안 업데이트·대체/철수 조건을 인계한다. CNCF 단계만으로 SLA나 안전성이 보장되지는 않는다.",
      "families": [
        {
          "id": "sandbox",
          "name": "Sandbox",
          "fact": "초기 생태계 프로젝트를 탐색하는 단계이며 제품 운영 적합성은 별도 평가한다.",
          "compatibility": "프로젝트별 API 안정성·릴리스·호환성과 지원 인력을 확인한다.",
          "risk": "Sandbox 편입이 장기 지원·프로덕션 SLA를 보장하지 않는다.",
          "checks": [
            "삭제/중단 시 대체 가능성과 데이터 export·복구를 검증한다.",
            "프로젝트 보안 신고·릴리스·의존성·복구 문서와 실제 운영 담당자를 확인한다.",
            "테넌트 격리·업그레이드·백업 복원·관측을 PoC 평가표로 비교한다."
          ],
          "source": "https://www.cncf.io/projects/"
        },
        {
          "id": "incubating",
          "name": "Incubating",
          "fact": "프로젝트 성숙도를 나타내는 단계이며 해당 버전의 기능·지원 상태와 다르다.",
          "compatibility": "공식 CNCF 프로젝트 페이지의 현행 단계와 프로젝트 release를 각각 기록한다.",
          "risk": "성숙도 표기와 지원 종료일을 혼동하지 않는다.",
          "checks": [
            "유지보수 활동·보안 정책·관리자 역할과 업그레이드 책임을 점검한다.",
            "프로젝트 보안 신고·릴리스·의존성·복구 문서와 실제 운영 담당자를 확인한다.",
            "테넌트 격리·업그레이드·백업 복원·관측을 PoC 평가표로 비교한다."
          ],
          "source": "https://www.cncf.io/projects/"
        },
        {
          "id": "graduated",
          "name": "Graduated",
          "fact": "졸업 단계는 생태계 성숙도 판단 자료로 사용하며 개별 설치의 검증을 대체하지 않는다.",
          "compatibility": "실제 배포판·구성·플러그인과 지원 계약을 별도로 확인한다.",
          "risk": "Graduated 프로젝트를 설치했다는 이유로 보안·가용성 검증을 생략하지 않는다.",
          "checks": [
            "공급망·격리·가용성·장애 복구를 실제 구성 기준으로 검증한다.",
            "프로젝트 보안 신고·릴리스·의존성·복구 문서와 실제 운영 담당자를 확인한다.",
            "테넌트 격리·업그레이드·백업 복원·관측을 PoC 평가표로 비교한다."
          ],
          "source": "https://www.cncf.io/projects/"
        },
        {
          "id": "supply-chain",
          "name": "공급망·프로젝트 선정",
          "fact": "프로젝트 출처와 버전·이미지 digest·서명·SBOM을 연결해 관리한다.",
          "compatibility": "공식 artifact와 재배포 이미지·Helm chart의 소유자/라이선스를 구분한다.",
          "risk": "tag 변경과 서명 누락·취약 의존성의 영향을 점검한다.",
          "checks": [
            "Harbor 서명 정책·CI provenance·런타임 배포 digest가 연결되는지 확인한다.",
            "프로젝트 보안 신고·릴리스·의존성·복구 문서와 실제 운영 담당자를 확인한다.",
            "테넌트 격리·업그레이드·백업 복원·관측을 PoC 평가표로 비교한다."
          ],
          "source": "https://tag-security.cncf.io/community/assessments/"
        }
      ]
    },
    {
      "id": "kubernetes",
      "name": "Kubernetes",
      "domain": "development",
      "scope": "minor별 지원 창·API 제거·control plane/kubelet/kubectl skew·CNI/CSI/CRD 조합을 구분한다.",
      "source": "https://kubernetes.io/releases/",
      "relatedTechnologies": [
        "cncf",
        "argo",
        "harbor",
        "prometheus",
        "loki"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "서버·노드·kubectl·CNI·CSI·CRD·Helm chart 버전을 기록한다.",
        "Version Skew Policy와 대상 minor의 API deprecation guide를 확인한다.",
        "etcd 백업 복구와 drain/PDB·스토리지·네트워크 영향을 시험한다.",
        "공식 순서에 따라 한 minor씩 전환하고 각 단계의 readiness·관측을 검증한다."
      ],
      "platform": "일반 control plane과 Linux worker, Windows worker의 지원 차이를 확인한다. Windows node의 OS build·containerd·이미지 호환성을 별도 점검하고 Linux 전용 DaemonSet을 공통 배치하지 않는다.",
      "handoff": "버전 skew·삭제 API·CRD 변환·CNI/CSI 인증·etcd 복구 증적·작업 순서와 중단 조건을 인계한다.",
      "families": [
        {
          "id": "1-21-1-23",
          "name": "1.21–1.23",
          "fact": "초기 API 정리와 후속 dockershim 제거를 준비하는 이전 계열이다.",
          "compatibility": "해당 릴리스 API deprecation guide와 container runtime을 확인한다.",
          "risk": "지원 종료 계열에서 최신 minor로 한 번에 전환하지 않는다.",
          "checks": [
            "폐기 API manifest와 Docker socket 의존 agent를 목록화한다.",
            "PDB가 있는 workload drain·재스케줄·DNS·Service·Ingress·PVC 재연결을 검증한다.",
            "RBAC 거부·Pod Security·CRD webhook·메트릭 수집과 etcd 복원을 검증한다."
          ],
          "source": "https://kubernetes.io/docs/reference/using-api/deprecation-guide/"
        },
        {
          "id": "1-24",
          "name": "1.24",
          "fact": "내장 dockershim 제거로 CRI runtime과 운영 도구 의존을 점검한다.",
          "compatibility": "containerd/CRI-O 등 지원 runtime과 이미지·로그·모니터링 경로를 확인한다.",
          "risk": "Docker CLI나 socket을 쓰는 agent가 동일하게 동작한다고 가정하지 않는다.",
          "checks": [
            "이미지 pull·컨테이너 시작·로그 수집·노드 재기동을 검증한다.",
            "PDB가 있는 workload drain·재스케줄·DNS·Service·Ingress·PVC 재연결을 검증한다.",
            "RBAC 거부·Pod Security·CRD webhook·메트릭 수집과 etcd 복원을 검증한다."
          ],
          "source": "https://kubernetes.io/docs/tasks/administer-cluster/migrating-from-dockershim/"
        },
        {
          "id": "1-25",
          "name": "1.25",
          "fact": "PodSecurityPolicy 제거와 Pod Security Admission 등 대체 정책을 점검한다.",
          "compatibility": "정책 엔진·admission·namespace label과 예외 승인을 확인한다.",
          "risk": "PSP 삭제만으로 동일 보안 통제가 유지되지 않는다.",
          "checks": [
            "허용/거부 Pod·권한 상승·hostPath·시스템 workload 예외를 검증한다.",
            "PDB가 있는 workload drain·재스케줄·DNS·Service·Ingress·PVC 재연결을 검증한다.",
            "RBAC 거부·Pod Security·CRD webhook·메트릭 수집과 etcd 복원을 검증한다."
          ],
          "source": "https://kubernetes.io/docs/reference/using-api/deprecation-guide/"
        },
        {
          "id": "1-26-1-28",
          "name": "1.26–1.28",
          "fact": "CRI·API 제거·버전 skew 변경은 각 minor 릴리스별 확인한다.",
          "compatibility": "kubelet·runtime·kubectl·CNI/CSI의 실제 지원 범위를 확인한다.",
          "risk": "최신 skew 허용 규칙을 이전 minor에 소급 적용하지 않는다.",
          "checks": [
            "서버/노드 혼합 버전에서 drain·네트워크·스토리지와 webhook을 검증한다.",
            "PDB가 있는 workload drain·재스케줄·DNS·Service·Ingress·PVC 재연결을 검증한다.",
            "RBAC 거부·Pod Security·CRD webhook·메트릭 수집과 etcd 복원을 검증한다."
          ],
          "source": "https://kubernetes.io/releases/version-skew-policy/"
        },
        {
          "id": "1-29-1-31",
          "name": "1.29–1.31",
          "fact": "버전별 기능 gate와 API 수명 주기를 구분하며 beta 기능의 기본값을 대조한다.",
          "compatibility": "CNI/CSI·CRD operator·인증 플러그인의 대상 minor 지원을 확인한다.",
          "risk": "feature gate가 존재한다는 이유로 GA 지원이나 기본 활성화를 추정하지 않는다.",
          "checks": [
            "API dry-run·admission·토큰·노드 교체와 롤링 배포를 비교한다.",
            "PDB가 있는 workload drain·재스케줄·DNS·Service·Ingress·PVC 재연결을 검증한다.",
            "RBAC 거부·Pod Security·CRD webhook·메트릭 수집과 etcd 복원을 검증한다."
          ],
          "source": "https://kubernetes.io/docs/reference/using-api/deprecation-guide/"
        },
        {
          "id": "1-32-1-34",
          "name": "1.32–1.34",
          "fact": "후속 minor도 매 릴리스 API 제거·feature gate·생태계 지원을 확인한다.",
          "compatibility": "minor별 공식 release·skew·배포판 지원표를 각각 확인한다.",
          "risk": "여러 minor를 하나의 상호 호환 구간으로 취급하지 않는다.",
          "checks": [
            "CRD 변환·인증서·스토리지 mount·스케줄링 회귀를 대상 minor별 수행한다.",
            "PDB가 있는 workload drain·재스케줄·DNS·Service·Ingress·PVC 재연결을 검증한다.",
            "RBAC 거부·Pod Security·CRD webhook·메트릭 수집과 etcd 복원을 검증한다."
          ],
          "source": "https://kubernetes.io/releases/version-skew-policy/"
        },
        {
          "id": "1-35-1-36",
          "name": "1.35–1.36",
          "fact": "기준일의 후속 릴리스 계열은 공식 일정과 개별 patch 지원 상태를 확인한다.",
          "compatibility": "프로젝트 일정·실제 배포판 릴리스·클라우드 제공자의 지원 상태를 분리한다.",
          "risk": "계획 날짜를 실제 일반 공개·운영 지원 완료로 단정하지 않는다.",
          "checks": [
            "대상 버전이 실제 제공되는지 확인한 후 격리 클러스터에서 CNI/CSI·GitOps 회귀를 수행한다.",
            "PDB가 있는 workload drain·재스케줄·DNS·Service·Ingress·PVC 재연결을 검증한다.",
            "RBAC 거부·Pod Security·CRD webhook·메트릭 수집과 etcd 복원을 검증한다."
          ],
          "source": "https://kubernetes.io/releases/"
        },
        {
          "id": "1-37",
          "name": "1.37",
          "fact": "기준일 공식 릴리스 페이지는 1.37·1.36·1.35를 유지보수 계열로 표시한다.",
          "compatibility": "실제 patch·배포판·CNI/CSI·Operator 지원과 버전 skew를 확인한다.",
          "risk": "upstream 릴리스와 관리형 서비스의 제공 일정을 혼동하지 않는다.",
          "checks": [
            "CRD·admission·노드 drain·PVC·네트워크와 GitOps 회귀를 검증한다.",
            "etcd 복원·권한 거부·메트릭 수집과 중단 조건을 확인한다."
          ],
          "source": "https://kubernetes.io/releases/"
        }
      ]
    },
    {
      "id": "loki",
      "name": "Grafana Loki",
      "domain": "development",
      "scope": "Loki major·저장 schema·index backend·배포 mode·Helm chart·Grafana/collector 호환을 분리한다.",
      "source": "https://grafana.com/docs/loki/latest/setup/upgrade/",
      "relatedTechnologies": [
        "prometheus",
        "kubernetes",
        "elasticsearch",
        "opensearch"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "Loki·chart·collector·schema_config·object store·retention을 기록한다.",
        "대상 release upgrade guide에서 제거 설정·schema·index 요구를 확인한다.",
        "새 schema 적용 시점은 미래 UTC로 잡고 기존 schema period를 보존한다.",
        "신규 수집·과거 조회·retention·장애 복구와 tenant 격리를 검증한다."
      ],
      "platform": "운영 Loki 서버는 공식 지원 Linux/컨테이너 환경을 따른다. Windows 로그 수집 agent의 지원은 별도 확인하고 서버 native 호환으로 일반화하지 않는다.",
      "handoff": "schema period·버킷·compactor·WAL·retention·라벨 cardinality와 조회/수집 증적을 인계한다. 실제 로그나 인증 정보는 공개 Wiki에 복사하지 않는다.",
      "families": [
        {
          "id": "2-7-2-8",
          "name": "2.7–2.8",
          "fact": "이전 index와 TSDB 전환 조건을 저장 schema별로 확인한다.",
          "compatibility": "schema_config·object store·compactor·query 컴포넌트 버전을 맞춘다.",
          "risk": "기존 schema period를 수정하거나 삭제해 과거 조회를 깨뜨리지 않는다.",
          "checks": [
            "이전 index 기간과 새 기간의 동일 query 결과를 비교한다.",
            "전환 시점 이전/이후 로그를 tenant별 조회하고 누락·중복·타임스탬프를 비교한다.",
            "수집 중단·object store 오류·재시도·retention과 고 cardinality 메모리를 검증한다."
          ],
          "source": "https://grafana.com/docs/loki/latest/operations/storage/tsdb/"
        },
        {
          "id": "2-9",
          "name": "2.9",
          "fact": "Loki 3 전환 준비에서 설정·schema·collector 호환을 점검하는 계열이다.",
          "compatibility": "대상 3.x 가이드와 structured metadata의 요구 조건을 확인한다.",
          "risk": "이미지 tag만 바꾸고 storage/limit 설정을 유지해도 된다고 가정하지 않는다.",
          "checks": [
            "실제 설정의 검증과 샘플 ingest·과거 조회를 수행한다.",
            "전환 시점 이전/이후 로그를 tenant별 조회하고 누락·중복·타임스탬프를 비교한다.",
            "수집 중단·object store 오류·재시도·retention과 고 cardinality 메모리를 검증한다."
          ],
          "source": "https://grafana.com/docs/loki/latest/setup/upgrade/"
        },
        {
          "id": "3-0",
          "name": "3.0",
          "fact": "Structured metadata 기본값과 TSDB/schema v13 조건 등 major 전환을 점검한다.",
          "compatibility": "schema·index type과 관련 limits_config를 함께 확인한다.",
          "risk": "저장 schema 미충족 상태의 기본 기능 활성화로 기동이 실패할 수 있다.",
          "checks": [
            "기동 설정 검증·기존 로그 조회·metadata 포함 수집을 확인한다.",
            "전환 시점 이전/이후 로그를 tenant별 조회하고 누락·중복·타임스탬프를 비교한다.",
            "수집 중단·object store 오류·재시도·retention과 고 cardinality 메모리를 검증한다."
          ],
          "source": "https://grafana.com/docs/loki/latest/setup/upgrade/"
        },
        {
          "id": "3-x",
          "name": "3.1 이후 3.x",
          "fact": "3.x minor별 제거 옵션·배포 컴포넌트·collector 지원을 릴리스 노트로 확인한다.",
          "compatibility": "chart appVersion과 Loki 이미지·Grafana 데이터소스·수집 agent를 구분한다.",
          "risk": "chart 숫자와 Loki 숫자를 같은 버전으로 해석하지 않는다.",
          "checks": [
            "compaction·retention·멀티 tenant query·로그 유입량과 지연을 비교한다.",
            "전환 시점 이전/이후 로그를 tenant별 조회하고 누락·중복·타임스탬프를 비교한다.",
            "수집 중단·object store 오류·재시도·retention과 고 cardinality 메모리를 검증한다."
          ],
          "source": "https://grafana.com/docs/loki/latest/setup/upgrade/"
        },
        {
          "id": "collectors",
          "name": "Collector 전환",
          "fact": "Promtail 등 수집기 수명 주기와 Grafana Alloy 등 이전 경로는 별도로 검토한다.",
          "compatibility": "파일 offset·pipeline stage·라벨·인증·push API 호환을 확인한다.",
          "risk": "새 수집기 도입 시 offset 초기화로 로그 중복·누락이 생길 수 있다.",
          "checks": [
            "같은 샘플 파일에서 라벨·multiline·timestamp·재시작 offset을 비교한다.",
            "전환 시점 이전/이후 로그를 tenant별 조회하고 누락·중복·타임스탬프를 비교한다.",
            "수집 중단·object store 오류·재시도·retention과 고 cardinality 메모리를 검증한다."
          ],
          "source": "https://grafana.com/docs/loki/latest/send-data/promtail/"
        }
      ]
    },
    {
      "id": "prometheus",
      "name": "Prometheus",
      "domain": "development",
      "scope": "Prometheus 2·3, TSDB·PromQL·scrape protocol·Alertmanager·exporter·remote-write 호환을 다룬다.",
      "source": "https://prometheus.io/docs/prometheus/latest/migration/",
      "relatedTechnologies": [
        "loki",
        "kubernetes",
        "spring-boot",
        "cncf"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "서버·Alertmanager·exporter·Operator/chart·scrape 설정과 retention을 기록한다.",
        "promtool로 설정·룰을 검사하고 major migration guide를 대조한다.",
        "TSDB snapshot·remote-write queue·복원 경로를 확인한다.",
        "동일 시간 범위의 쿼리·recording rule·alert firing/resolution을 비교한다."
      ],
      "platform": "서버와 exporter는 각각의 공식 OS 바이너리·권한을 따른다. Windows exporter와 Linux node_exporter는 수집 항목이 다르므로 동일 metric 가정을 피한다.",
      "handoff": "promtool 결과·메트릭/라벨 변화·룰/대시보드 diff·보관/복원·알림 증적을 인계한다.",
      "families": [
        {
          "id": "2-x",
          "name": "2.x",
          "fact": "기존 TSDB·PromQL·설정·룰의 기준을 고정해 3.x 전환을 준비한다.",
          "compatibility": "사용 중인 정확한 patch와 3.x migration guide의 중간 버전 조건을 확인한다.",
          "risk": "모든 2.x 데이터·설정이 최신 3.x와 직접 호환된다고 가정하지 않는다.",
          "checks": [
            "설정·룰 검사와 TSDB 복원·대표 PromQL 결과를 기준으로 남긴다.",
            "동일 fixture에서 PromQL·recording rule·경고 활성/해제와 결측 시나리오를 검증한다.",
            "TSDB 재기동·remote-write 단절·복구 후 backlog와 중복/누락을 확인한다."
          ],
          "source": "https://prometheus.io/docs/prometheus/latest/migration/"
        },
        {
          "id": "3-0",
          "name": "3.0",
          "fact": "주 버전 전환은 라벨·정규식·수집 protocol·UI 등 변경을 검토한다.",
          "compatibility": "exporter 응답 content type과 scrape protocol·remote write를 확인한다.",
          "risk": "수집 endpoint가 이전에 허용되었다는 이유로 3.x에서도 동일하게 처리된다고 가정하지 않는다.",
          "checks": [
            "scrape 실패·정규식 경계·라벨 값·대시보드 query diff를 확인한다.",
            "동일 fixture에서 PromQL·recording rule·경고 활성/해제와 결측 시나리오를 검증한다.",
            "TSDB 재기동·remote-write 단절·복구 후 backlog와 중복/누락을 확인한다."
          ],
          "source": "https://prometheus.io/docs/prometheus/latest/migration/"
        },
        {
          "id": "3-x",
          "name": "3.x minor",
          "fact": "Native histogram 등 기능의 안정성·기본값은 minor별 문서로 확인한다.",
          "compatibility": "Operator CRD·chart·Alertmanager·remote storage의 지원 범위를 대조한다.",
          "risk": "실험 기능의 저장 비용·query 의미와 rollback 제약을 검토한다.",
          "checks": [
            "histogram·cardinality·rule 평가 시간·보관 용량을 이전 결과와 비교한다.",
            "동일 fixture에서 PromQL·recording rule·경고 활성/해제와 결측 시나리오를 검증한다.",
            "TSDB 재기동·remote-write 단절·복구 후 backlog와 중복/누락을 확인한다."
          ],
          "source": "https://prometheus.io/docs/prometheus/latest/feature_flags/"
        },
        {
          "id": "operator",
          "name": "Operator·exporter",
          "fact": "서버 버전과 Operator/chart/CRD·exporter의 버전은 별도다.",
          "compatibility": "ServiceMonitor·PodMonitor CRD와 admission·권한·target discovery를 확인한다.",
          "risk": "서버만 바꿔도 생성 설정과 CRD가 자동 호환된다고 가정하지 않는다.",
          "checks": [
            "target discovery·TLS·RBAC·라벨 relabeling 결과를 검증한다.",
            "동일 fixture에서 PromQL·recording rule·경고 활성/해제와 결측 시나리오를 검증한다.",
            "TSDB 재기동·remote-write 단절·복구 후 backlog와 중복/누락을 확인한다."
          ],
          "source": "https://prometheus-operator.dev/docs/getting-started/compatibility/"
        }
      ]
    },
    {
      "id": "elasticsearch",
      "name": "Elasticsearch",
      "domain": "development",
      "scope": "6·7·8·9 계열과 index 생성 버전·클라이언트·Kibana·플러그인·JDK를 분리한다.",
      "source": "https://www.elastic.co/docs/deploy-manage/upgrade",
      "relatedTechnologies": [
        "opensearch",
        "loki",
        "java"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "노드·index 생성 버전·클라이언트·플러그인·Kibana와 배포 형태를 기록한다.",
        "공식 upgrade path·Upgrade Assistant·deprecation 로그를 확인한다.",
        "복구 가능한 snapshot·복원 시험과 재색인 필요 index를 확인한다.",
        "단계별 노드 전환 후 cluster health·검색·색인·보안·성능을 비교한다."
      ],
      "platform": "공식 지원 OS/JDK 표를 확인한다. Windows/Linux 공통 자동화는 상대 경로·UTF-8·프로세스 차이를 처리하되 서버 지원 인증은 별도 검증한다.",
      "handoff": "지원 경로·snapshot/복원·재색인·client/plugin·보안·검색 품질과 쓰기 차단/재개 조건을 인계한다. 데이터 파일 직접 downgrade는 복구 절차로 사용하지 않는다.",
      "families": [
        {
          "id": "6-x",
          "name": "6.x",
          "fact": "Mapping type 제거를 포함한 후속 major의 전환 준비가 필요하다.",
          "compatibility": "index 생성 버전과 재색인·지원 중간 버전을 공식 경로로 확인한다.",
          "risk": "오래된 index를 새 major에서 바로 읽을 수 있다고 가정하지 않는다.",
          "checks": [
            "다중 type·템플릿·클라이언트 API와 재색인 결과를 비교한다.",
            "동일 문서 집합에서 mapping·분석기·집계·pagination·alias·인증을 비교한다.",
            "snapshot을 새 클러스터에 복원하고 쓰기 중단/재개·정합성을 검증한다."
          ],
          "source": "https://www.elastic.co/guide/en/elasticsearch/reference/7.17/removal-of-types.html"
        },
        {
          "id": "7-17",
          "name": "7.17",
          "fact": "후속 8·9 계열로 가는 경로에서 major별 준비·재색인을 구분한다.",
          "compatibility": "7.17에서 9.x로의 직접 rolling upgrade를 가정하지 않는다.",
          "risk": "클라이언트 REST 호환과 저장 index 호환을 같은 것으로 취급하지 않는다.",
          "checks": [
            "Upgrade Assistant·deprecated API·snapshot 복원과 검색 계약을 확인한다.",
            "동일 문서 집합에서 mapping·분석기·집계·pagination·alias·인증을 비교한다.",
            "snapshot을 새 클러스터에 복원하고 쓰기 중단/재개·정합성을 검증한다."
          ],
          "source": "https://www.elastic.co/docs/deploy-manage/upgrade"
        },
        {
          "id": "8-0-8-17",
          "name": "8.0–8.17",
          "fact": "8 계열의 보안·index·클라이언트 변화와 9 전환 준비를 다룬다.",
          "compatibility": "TLS·인증·클라이언트·Kibana·플러그인을 일관되게 맞춘다.",
          "risk": "8.x 아무 minor에서나 9.x 직접 전환이 가능하다고 가정하지 않는다.",
          "checks": [
            "TLS trust·역할·API client와 ingest pipeline을 검증한다.",
            "동일 문서 집합에서 mapping·분석기·집계·pagination·alias·인증을 비교한다.",
            "snapshot을 새 클러스터에 복원하고 쓰기 중단/재개·정합성을 검증한다."
          ],
          "source": "https://www.elastic.co/guide/en/elasticsearch/reference/8.18/migrating-8.0.html"
        },
        {
          "id": "8-18-8-19",
          "name": "8.18·8.19",
          "fact": "공식 경로에서 9.0은 8.18, 9.1 이상은 8.19를 시작 기준으로 구분한다.",
          "compatibility": "목표 release가 출발 release보다 나중에 공개되었는지도 확인한다.",
          "risk": "버전 숫자 대소만으로 out-of-order release 업그레이드 가능성을 판단하지 않는다.",
          "checks": [
            "대상 경로·client·ingest component·구형 index의 재색인을 확인한다.",
            "동일 문서 집합에서 mapping·분석기·집계·pagination·alias·인증을 비교한다.",
            "snapshot을 새 클러스터에 복원하고 쓰기 중단/재개·정합성을 검증한다."
          ],
          "source": "https://www.elastic.co/docs/deploy-manage/upgrade"
        },
        {
          "id": "9-x",
          "name": "9.x",
          "fact": "주 버전 변화와 제거 기능·index 호환·클라이언트를 개별 릴리스별 점검한다.",
          "compatibility": "Enterprise Search 등 제거된 통합과 실제 배포 형태의 지원 범위를 확인한다.",
          "risk": "major 전환 뒤 이전 바이너리를 데이터 디렉터리에 연결하는 downgrade를 시도하지 않는다.",
          "checks": [
            "검색 품질·벡터/집계·Kibana·권한과 새 클러스터 복원 경로를 검증한다.",
            "동일 문서 집합에서 mapping·분석기·집계·pagination·alias·인증을 비교한다.",
            "snapshot을 새 클러스터에 복원하고 쓰기 중단/재개·정합성을 검증한다."
          ],
          "source": "https://www.elastic.co/docs/deploy-manage/upgrade"
        }
      ]
    },
    {
      "id": "redis",
      "name": "Redis",
      "domain": "development",
      "scope": "Redis 5·6·7·8과 Redis Stack·모듈·Sentinel/Cluster·클라이언트·라이선스를 분리한다.",
      "source": "https://redis.io/docs/latest/operate/oss_and_stack/install/upgrade/",
      "relatedTechnologies": [
        "spring-boot",
        "java",
        "kubernetes"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "서버·클라이언트·모듈·persistence·replica·Cluster/Sentinel 구성을 기록한다.",
        "공식 목표 버전의 호환·ACL·명령·모듈·라이선스 변경을 확인한다.",
        "RDB/AOF 백업을 실제 새 인스턴스에 복원한다.",
        "replica 승격·client reconnect·키 TTL·데이터 구조·지연시간을 비교한다."
      ],
      "platform": "서버는 공식 지원 Linux/컨테이너 또는 문서상 지원 환경을 따른다. Windows 클라이언트 지원과 Redis 서버 native 지원을 혼동하지 않는다. 플랫폼별 파일 경로·권한은 별도 검증한다.",
      "handoff": "RDB/AOF 복원·모듈 버전·ACL·TLS·TTL·장애 전환·클라이언트 reconnect 및 라이선스 확인 결과를 인계한다.",
      "families": [
        {
          "id": "5-x",
          "name": "5.x",
          "fact": "기존 persistence·Streams·replication 기반을 고정한 뒤 후속 계열로 이전한다.",
          "compatibility": "클라이언트 command·데이터 형식·인증 방식을 확인한다.",
          "risk": "오래된 persistence가 이후 버전과 양방향 호환된다고 가정하지 않는다.",
          "checks": [
            "RDB/AOF 복원과 Streams consumer group의 pending·재처리를 확인한다.",
            "TTL·만료·Lua/Function·트랜잭션·캐시 miss/hit·동시 갱신을 검증한다.",
            "재기동·replica 승격·클라이언트 재접속·Cluster slot 이동에서 유실과 중복을 확인한다."
          ],
          "source": "https://redis.io/docs/latest/develop/data-types/streams/"
        },
        {
          "id": "6-x",
          "name": "6.x",
          "fact": "ACL·TLS·RESP3 등의 도입과 클라이언트 대응을 점검한다.",
          "compatibility": "ACL 사용자·TLS 인증서·RESP2/3 클라이언트 조합을 확인한다.",
          "risk": "RESP3 응답 형태를 기존 parser가 그대로 처리한다고 가정하지 않는다.",
          "checks": [
            "최소 권한·인증 실패·TLS·Pub/Sub·응답 타입을 비교한다.",
            "TTL·만료·Lua/Function·트랜잭션·캐시 miss/hit·동시 갱신을 검증한다.",
            "재기동·replica 승격·클라이언트 재접속·Cluster slot 이동에서 유실과 중복을 확인한다."
          ],
          "source": "https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/"
        },
        {
          "id": "7-0",
          "name": "7.0",
          "fact": "Functions와 persistence 변화는 모듈·클라이언트와 함께 확인한다.",
          "compatibility": "RDB/AOF 형식·Lua/Function 권한·모듈 지원 범위를 확인한다.",
          "risk": "스크립트 변경이 원자성·재시도 안전성을 자동 보장하지 않는다.",
          "checks": [
            "Function load·재기동·replication과 재시도 중 중복 갱신을 검증한다.",
            "TTL·만료·Lua/Function·트랜잭션·캐시 miss/hit·동시 갱신을 검증한다.",
            "재기동·replica 승격·클라이언트 재접속·Cluster slot 이동에서 유실과 중복을 확인한다."
          ],
          "source": "https://redis.io/docs/latest/develop/programmability/functions-intro/"
        },
        {
          "id": "7-2-7-4",
          "name": "7.2·7.4/Stack",
          "fact": "서버 계열과 Redis Stack·모듈·라이선스는 배포 artifact별로 구분한다.",
          "compatibility": "모듈이 포함된 7.x에서 8로의 지원 경로를 공식 가이드로 확인한다.",
          "risk": "서버 번호만으로 Search/JSON 등 모듈 데이터가 자동 전환된다고 판단하지 않는다.",
          "checks": [
            "모듈별 index·JSON·검색 결과와 persistence 복원을 검증한다.",
            "TTL·만료·Lua/Function·트랜잭션·캐시 miss/hit·동시 갱신을 검증한다.",
            "재기동·replica 승격·클라이언트 재접속·Cluster slot 이동에서 유실과 중복을 확인한다."
          ],
          "source": "https://redis.io/docs/latest/operate/oss_and_stack/install/upgrade/"
        },
        {
          "id": "8-x",
          "name": "8.x",
          "fact": "7.x·Stack에서 8로 전환할 때 통합 기능·모듈 데이터·업그레이드 절차를 확인한다.",
          "compatibility": "Standalone과 Cluster의 공식 절차·모듈/클라이언트 지원을 각각 확인한다.",
          "risk": "이미지 교체만으로 모듈·권한·라이선스 검토를 대체하지 않는다.",
          "checks": [
            "키/TTL·Search/JSON·failover·AOF 재생·메모리를 비교한다.",
            "TTL·만료·Lua/Function·트랜잭션·캐시 miss/hit·동시 갱신을 검증한다.",
            "재기동·replica 승격·클라이언트 재접속·Cluster slot 이동에서 유실과 중복을 확인한다."
          ],
          "source": "https://redis.io/docs/latest/operate/oss_and_stack/install/upgrade/"
        }
      ]
    },
    {
      "id": "opensearch",
      "name": "OpenSearch",
      "domain": "development",
      "scope": "1·2·3 계열과 Dashboards·플러그인·클라이언트·index·JDK를 분리하고 Elasticsearch와 독립 호환성을 확인한다.",
      "source": "https://docs.opensearch.org/latest/migrate-or-upgrade/",
      "relatedTechnologies": [
        "elasticsearch",
        "loki",
        "java"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "서버·Dashboards·플러그인·클라이언트·index 생성 버전과 보안 구성을 기록한다.",
        "인접 major 경로·breaking changes·지원 JDK·플러그인 매칭을 확인한다.",
        "snapshot/restore·remote reindex·Migration Assistant 중 지원 방법을 선정한다.",
        "검색/색인·RBAC·집계·관측과 장애 복구를 검증한다."
      ],
      "platform": "서버 배포판의 지원 OS/JDK를 확인하고 Windows/Linux 클라이언트 스크립트와 서버 지원 범위를 분리한다. 플러그인은 정확한 서버 버전과 맞춘다.",
      "handoff": "지원 전환 경로·플러그인·snapshot/복원·재색인·보안·client 계약과 데이터 대사를 인계한다.",
      "families": [
        {
          "id": "1-x",
          "name": "1.x",
          "fact": "OpenSearch와 Elasticsearch의 분기 이후 제품/클라이언트 호환은 독립 검증한다.",
          "compatibility": "1.x 플러그인·Dashboards·JDK와 목표 major 경로를 확인한다.",
          "risk": "Elasticsearch API 유사성만으로 모든 client·index를 지원한다고 단정하지 않는다.",
          "checks": [
            "클라이언트 연결·인증·템플릿·index 복원을 검증한다.",
            "동일 fixture의 analyzer·mapping·집계·벡터 검색·보안 필터 결과를 비교한다.",
            "새 클러스터 snapshot 복원·쓰기 재개·재시도와 index/alias 대사를 확인한다."
          ],
          "source": "https://docs.opensearch.org/latest/migrate-or-upgrade/"
        },
        {
          "id": "2-x",
          "name": "2.x",
          "fact": "2.x의 index·플러그인·보안 변화는 대상 minor별 릴리스 노트로 확인한다.",
          "compatibility": "인접 major rolling upgrade와 정확한 플러그인 버전을 맞춘다.",
          "risk": "혼합 major 상태의 장기 운영이나 downgrade를 복구 방식으로 가정하지 않는다.",
          "checks": [
            "노드 순차 교체·shard 복구·Dashboards·보안 역할을 비교한다.",
            "동일 fixture의 analyzer·mapping·집계·벡터 검색·보안 필터 결과를 비교한다.",
            "새 클러스터 snapshot 복원·쓰기 재개·재시도와 index/alias 대사를 확인한다."
          ],
          "source": "https://docs.opensearch.org/latest/migrate-or-upgrade/"
        },
        {
          "id": "3-x",
          "name": "3.x",
          "fact": "Major 전환의 JDK·제거 기능·클라이언트·플러그인 조건을 확인한다.",
          "compatibility": "3.x breaking changes와 실제 지원 JDK를 공식 문서로 고정한다.",
          "risk": "2.x jar·플러그인을 그대로 복사하지 않는다.",
          "checks": [
            "새 JDK 기동·플러그인 로딩·검색/집계·TLS를 검증한다.",
            "동일 fixture의 analyzer·mapping·집계·벡터 검색·보안 필터 결과를 비교한다.",
            "새 클러스터 snapshot 복원·쓰기 재개·재시도와 index/alias 대사를 확인한다."
          ],
          "source": "https://docs.opensearch.org/latest/breaking-changes/"
        },
        {
          "id": "migration",
          "name": "이전 방식별 호환성",
          "fact": "Rolling은 인접 major 조건을 따르고 snapshot·reindex·Migration Assistant는 서로 다른 제약을 가진다.",
          "compatibility": "출발/목표 버전·중단 시간·동기화 지연·데이터 형식을 기준으로 방식을 선택한다.",
          "risk": "snapshot이 임의 major 간 양방향 복원되는 백업이라고 가정하지 않는다.",
          "checks": [
            "복원/재색인 건수·alias·권한·전환 중 변경 데이터 누락을 대사한다.",
            "동일 fixture의 analyzer·mapping·집계·벡터 검색·보안 필터 결과를 비교한다.",
            "새 클러스터 snapshot 복원·쓰기 재개·재시도와 index/alias 대사를 확인한다."
          ],
          "source": "https://docs.opensearch.org/latest/migrate-or-upgrade/"
        }
      ]
    },
    {
      "id": "jenkins",
      "name": "Jenkins",
      "domain": "development",
      "scope": "Jenkins LTS·weekly·Java·controller/agent·플러그인·Jenkinsfile·공급망 버전을 구분한다.",
      "source": "https://www.jenkins.io/doc/upgrade-guide/",
      "relatedTechnologies": [
        "java",
        "harbor",
        "kubernetes",
        "argo"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "controller/agent core·Java·플러그인 잠금·JCasC·Jenkins home·executor 구성을 기록한다.",
        "건너뛴 모든 LTS upgrade guide와 Java support policy를 확인한다.",
        "일관된 Jenkins home 백업과 격리 복원에서 plugin/config 전환을 시험한다.",
        "credential을 출력하지 않고 pipeline·SCM·artifact·권한·agent 연결을 검증한다."
      ],
      "platform": "Windows 서비스 계정·java 경로·bat/powershell과 Linux 사용자·sh·권한·signal 차이를 확인한다. controller/agent 실행 JDK와 애플리케이션 컴파일 JDK는 별도로 관리한다.",
      "handoff": "core/Java/plugin 목록·백업 복원·pipeline 회귀·agent 연결·권한과 rollback 제약을 인계한다.",
      "families": [
        {
          "id": "lts-pre-2-361",
          "name": "2.361 이전 LTS",
          "fact": "오래된 core에서 현재 LTS로 이동할 때 중간 가이드와 플러그인 최소 요구를 확인한다.",
          "compatibility": "구버전 controller/agent와 실행 JDK의 공식 지원 범위를 확인한다.",
          "risk": "오래된 플러그인의 자동 갱신이 설정·데이터 호환을 보장하지 않는다.",
          "checks": [
            "복원한 Jenkins home에서 플러그인 종속·실행 JDK·pipeline을 검증한다.",
            "checkout·빌드·테스트·artifact·승인·실패/재시도 pipeline을 격리 환경에서 검증한다.",
            "기존 agent 재연결·권한 거부·비밀 마스킹·JCasC reload·백업 복원을 확인한다."
          ],
          "source": "https://www.jenkins.io/doc/upgrade-guide/"
        },
        {
          "id": "lts-2-361",
          "name": "2.361.1 LTS",
          "fact": "Jenkins 실행에 Java 11 이상이 필요한 전환점이다.",
          "compatibility": "controller와 agent 실행 Java를 함께 확인하며 빌드 대상 JDK와 분리한다.",
          "risk": "controller만 Java를 갱신하면 agent 연결이 실패할 수 있다.",
          "checks": [
            "노드 연결·remoting·플러그인과 Java 8 대상 빌드를 분리 검증한다.",
            "checkout·빌드·테스트·artifact·승인·실패/재시도 pipeline을 격리 환경에서 검증한다.",
            "기존 agent 재연결·권한 거부·비밀 마스킹·JCasC reload·백업 복원을 확인한다."
          ],
          "source": "https://www.jenkins.io/doc/book/platform-information/support-policy-java/"
        },
        {
          "id": "lts-2-426",
          "name": "2.426.1 LTS",
          "fact": "Java 21 지원 도입 구간을 Java policy의 정확한 core 버전과 대조한다.",
          "compatibility": "플러그인·agent·컨테이너 이미지의 Java 21 지원을 별도로 확인한다.",
          "risk": "core 지원이 모든 plugin의 최신 JDK 호환을 보장하지 않는다.",
          "checks": [
            "agent 이미지와 기존 pipeline의 compiler/tool 설정을 확인한다.",
            "checkout·빌드·테스트·artifact·승인·실패/재시도 pipeline을 격리 환경에서 검증한다.",
            "기존 agent 재연결·권한 거부·비밀 마스킹·JCasC reload·백업 복원을 확인한다."
          ],
          "source": "https://www.jenkins.io/doc/book/platform-information/support-policy-java/"
        },
        {
          "id": "lts-2-479",
          "name": "2.479.1 LTS",
          "fact": "Jenkins 실행 Java 17 이상 요구를 확인하는 주요 전환점이다.",
          "compatibility": "controller/agent 모두 요구 JDK와 plugin 최소 core를 만족해야 한다.",
          "risk": "앱을 Java 8로 빌드한다는 이유로 Jenkins 자체도 Java 8/11로 실행하지 않는다.",
          "checks": [
            "Java 17/21 실행과 별도 toolchain 빌드·SCM 인증을 검증한다.",
            "checkout·빌드·테스트·artifact·승인·실패/재시도 pipeline을 격리 환경에서 검증한다.",
            "기존 agent 재연결·권한 거부·비밀 마스킹·JCasC reload·백업 복원을 확인한다."
          ],
          "source": "https://www.jenkins.io/doc/book/platform-information/support-policy-java/"
        },
        {
          "id": "current-lts",
          "name": "후속 LTS·weekly",
          "fact": "현재 LTS와 weekly의 Java 요구·지원 정책은 공식 버전표에서 확인한다.",
          "compatibility": "목표 core의 최소 Java·플러그인과 모든 중간 LTS 변경을 대조한다.",
          "risk": "weekly를 LTS와 같은 지원·변경 빈도로 취급하지 않는다.",
          "checks": [
            "정확한 목표 core/plugin 잠금으로 복원·전체 pipeline 회귀를 수행한다.",
            "checkout·빌드·테스트·artifact·승인·실패/재시도 pipeline을 격리 환경에서 검증한다.",
            "기존 agent 재연결·권한 거부·비밀 마스킹·JCasC reload·백업 복원을 확인한다."
          ],
          "source": "https://www.jenkins.io/doc/upgrade-guide/"
        },
        {
          "id": "lts-2-541",
          "name": "2.541.1 LTS·Java 25",
          "fact": "공식 Java 25 전환 안내는 LTS 2.541.1·weekly 2.534부터 Java 25 지원을 명시한다.",
          "compatibility": "현행 Java support policy의 최소 core·마지막 지원 core와 plugin·agent 조건을 함께 확인한다.",
          "risk": "Java 25 지원 시작과 Java 17 지원 종료는 서로 다른 core 경계다.",
          "checks": [
            "controller/agent를 선택한 JDK로 실행해 remoting·SCM·플러그인을 확인한다.",
            "빌드 도구 JDK를 별도로 지정해 기존 애플리케이션 target을 검증한다."
          ],
          "source": "https://www.jenkins.io/doc/book/platform-information/upgrade-java-to-25/index.html"
        }
      ]
    },
    {
      "id": "harbor",
      "name": "Harbor",
      "domain": "development",
      "scope": "Registry·core/jobservice·DB/Redis·scanner·Helm chart·OCI artifact·robot account·복제 호환을 구분한다.",
      "source": "https://goharbor.io/docs/2.14.0/administration/upgrade/",
      "relatedTechnologies": [
        "jenkins",
        "kubernetes",
        "argo",
        "redis",
        "cncf"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "Harbor/chart/appVersion·DB/Redis·object storage·scanner·TLS·robot account를 기록한다.",
        "출발/목표 버전에 허용된 upgrade path와 DB schema 변경을 확인한다.",
        "DB·registry storage·설정·키를 일관된 시점으로 백업하고 복원을 시험한다.",
        "push/pull·스캔·서명·복제·GC·권한과 Kubernetes pull을 검증한다."
      ],
      "platform": "Harbor 서버는 공식 Linux/컨테이너 배포 조건을 따른다. Windows Docker/OCI 클라이언트 지원과 서버 native 지원을 구분한다. 인증서 경로와 registry DNS를 각 OS에서 검증한다.",
      "handoff": "지원 경로·DB/스토리지 백업·schema migration·artifact digest·robot 권한·스캔/복제 결과를 인계한다.",
      "families": [
        {
          "id": "1-10",
          "name": "1.10 이전/계열",
          "fact": "Harbor 2 이전 데이터와 artifact 모델은 공식 중간 migration 경로로 전환한다.",
          "compatibility": "이전 release 가이드에서 지원 출발 버전·DB·설정 변환을 확인한다.",
          "risk": "1.x에서 최신 2.x로 직접 image 교체하지 않는다.",
          "checks": [
            "프로젝트·tag·digest·권한·복제 정책을 복원본에서 대사한다.",
            "동일 digest의 image/OCI push·pull·scan·복제와 만료 token/권한 거부를 검증한다.",
            "백업 복원·GC 보존·대용량 layer·서명 정책·Kubernetes imagePull을 확인한다."
          ],
          "source": "https://goharbor.io/docs/2.0.0/administration/upgrade/"
        },
        {
          "id": "2-0-2-5",
          "name": "2.0–2.5",
          "fact": "2.x에서도 DB schema·OCI artifact·scanner·설정의 변화가 있다.",
          "compatibility": "목표별 지원 이전 버전과 외부 DB/Redis 조건을 확인한다.",
          "risk": "chart version과 appVersion을 같은 숫자로 관리하지 않는다.",
          "checks": [
            "OCI artifact·스캔·replication·robot account를 비교한다.",
            "동일 digest의 image/OCI push·pull·scan·복제와 만료 token/권한 거부를 검증한다.",
            "백업 복원·GC 보존·대용량 layer·서명 정책·Kubernetes imagePull을 확인한다."
          ],
          "source": "https://goharbor.io/docs/2.5.0/administration/upgrade/"
        },
        {
          "id": "2-6-2-8",
          "name": "2.6–2.8",
          "fact": "중간 release는 각각의 upgrade notes와 백업/복원 조건을 확인한다.",
          "compatibility": "외부 DB·registry storage·scanner와 TLS 지원을 확인한다.",
          "risk": "DB migration 후 이전 core 바이너리 기동을 단순 rollback으로 취급하지 않는다.",
          "checks": [
            "core migration·jobservice 재시도·복제·artifact retention을 검증한다.",
            "동일 digest의 image/OCI push·pull·scan·복제와 만료 token/권한 거부를 검증한다.",
            "백업 복원·GC 보존·대용량 layer·서명 정책·Kubernetes imagePull을 확인한다."
          ],
          "source": "https://goharbor.io/docs/2.8.0/administration/upgrade/"
        },
        {
          "id": "2-9-2-10",
          "name": "2.9–2.10",
          "fact": "외부 PostgreSQL 요구 등 release별 중요 upgrade note를 적용한다.",
          "compatibility": "2.9의 외부 PostgreSQL 최소 조건은 공식 노트에서 확인한다.",
          "risk": "DB만 부분 복원해 registry storage와 다른 시점으로 만들지 않는다.",
          "checks": [
            "일관된 백업 복원 후 project·artifact·스캔 결과를 대사한다.",
            "동일 digest의 image/OCI push·pull·scan·복제와 만료 token/권한 거부를 검증한다.",
            "백업 복원·GC 보존·대용량 layer·서명 정책·Kubernetes imagePull을 확인한다."
          ],
          "source": "https://goharbor.io/docs/2.10.0/administration/upgrade/"
        },
        {
          "id": "2-11-2-14",
          "name": "2.11–2.14",
          "fact": "확인한 2.14 가이드는 출발 2.11 이상 경로를 명시한다.",
          "compatibility": "그 이전 버전은 이전 release 가이드의 중간 단계를 확인한다.",
          "risk": "2.14 가이드의 출발 조건을 향후 모든 release에 일반화하지 않는다.",
          "checks": [
            "harbor.yml 변환·DB schema·스캔·복제·imagePull을 검증한다.",
            "동일 digest의 image/OCI push·pull·scan·복제와 만료 token/권한 거부를 검증한다.",
            "백업 복원·GC 보존·대용량 layer·서명 정책·Kubernetes imagePull을 확인한다."
          ],
          "source": "https://goharbor.io/docs/2.14.0/administration/upgrade/"
        }
      ]
    },
    {
      "id": "argo",
      "name": "Argo",
      "domain": "development",
      "scope": "Argo CD·Workflows·Rollouts·Events를 독립 제품으로 다룬다. 각 controller·CRD·CLI·Kubernetes 호환 버전은 별도다.",
      "source": "https://argo-cd.readthedocs.io/en/stable/operator-manual/upgrading/overview/",
      "relatedTechnologies": [
        "kubernetes",
        "harbor",
        "jenkins",
        "cncf"
      ],
      "skills": [
        "snc-development-architecture",
        "snc-development-implementation",
        "snc-code-dependency-security",
        "snc-testing-regression"
      ],
      "workflows": [
        "snc-development",
        "snc-code",
        "snc-testing"
      ],
      "procedure": [
        "제품별 controller/CLI/CRD·chart·Kubernetes·repo plugin·SSO 버전을 기록한다.",
        "건너뛴 모든 minor/major upgrade note와 CRD 변경을 확인한다.",
        "Git·Application/Workflow·권한·비밀 관리·백업·복구 정책을 확인한다.",
        "일부 namespace/app에서 sync·실패·rollback·RBAC·webhook을 검증한다."
      ],
      "platform": "controller는 지원 Kubernetes/Linux 환경을 따른다. Windows/Linux CLI는 OS별 공식 바이너리를 사용하고 kubeconfig·SSH·Git 경로·인증서를 따로 검증한다.",
      "handoff": "제품/버전별 CRD·권한·sync/rollout/workflow 동작·artifact·event delivery 증적과 되돌리기 제약을 인계한다.",
      "families": [
        {
          "id": "cd-1-8-2-0",
          "name": "CD 1.8→2.0",
          "fact": "CD major 전환은 공식 upgrade note의 API·설정·권한을 확인한다.",
          "compatibility": "CLI·controller·CRD·repo-server와 Kubernetes 지원을 맞춘다.",
          "risk": "저장 설정만 복사해 동일 sync 동작을 가정하지 않는다.",
          "checks": [
            "Application sync·prune·repo 인증·RBAC을 비교한다.",
            "격리 namespace에서 권한 거부·Git/registry 단절·재시도·중복 요청과 복구를 검증한다.",
            "CRD·controller 교체 전후 상태·리소스 소유권·감사 이벤트를 비교한다."
          ],
          "source": "https://argo-cd.readthedocs.io/en/stable/operator-manual/upgrading/1.8-2.0/"
        },
        {
          "id": "cd-2-x",
          "name": "CD 2.x",
          "fact": "2.x minor별 repo plugin·ApplicationSet·SSO·권한 변경을 각각 확인한다.",
          "compatibility": "출발부터 목표까지 모든 중간 upgrade note와 chart/CRD를 대조한다.",
          "risk": "같은 major라고 건너뛴 minor 변경 검토를 생략하지 않는다.",
          "checks": [
            "ApplicationSet 생성·plugin 렌더링·SSO·diff와 self-heal을 검증한다.",
            "격리 namespace에서 권한 거부·Git/registry 단절·재시도·중복 요청과 복구를 검증한다.",
            "CRD·controller 교체 전후 상태·리소스 소유권·감사 이벤트를 비교한다."
          ],
          "source": "https://argo-cd.readthedocs.io/en/stable/operator-manual/upgrading/overview/"
        },
        {
          "id": "cd-2-14-3-0",
          "name": "CD 2.14→3.0",
          "fact": "CD major 전환의 RBAC·리소스 추적·기본 동작을 공식 가이드로 확인한다.",
          "compatibility": "CLI·controller·CRD와 역할 상속·권한 정책을 함께 확인한다.",
          "risk": "기존 세분화 권한과 sync 동작이 새 기본값에서도 동일하다고 가정하지 않는다.",
          "checks": [
            "역할별 허용/거부·리소스 소유·prune·sync 순서를 비교한다.",
            "격리 namespace에서 권한 거부·Git/registry 단절·재시도·중복 요청과 복구를 검증한다.",
            "CRD·controller 교체 전후 상태·리소스 소유권·감사 이벤트를 비교한다."
          ],
          "source": "https://argo-cd.readthedocs.io/en/stable/operator-manual/upgrading/2.14-3.0/"
        },
        {
          "id": "cd-3-x",
          "name": "CD 3.x minor",
          "fact": "3.x도 minor별 변경과 Kubernetes·Helm/Kustomize 지원을 확인한다.",
          "compatibility": "실제 목표 patch·repo-server 도구·ApplicationSet CRD를 고정한다.",
          "risk": "stable URL의 변경을 기존 설치가 이미 지원하는 것으로 해석하지 않는다.",
          "checks": [
            "manifest 렌더링 diff·wave/hook·SSO·rollback과 drift 복구를 검증한다.",
            "격리 namespace에서 권한 거부·Git/registry 단절·재시도·중복 요청과 복구를 검증한다.",
            "CRD·controller 교체 전후 상태·리소스 소유권·감사 이벤트를 비교한다."
          ],
          "source": "https://argo-cd.readthedocs.io/en/stable/operator-manual/upgrading/overview/"
        },
        {
          "id": "workflows-3-x",
          "name": "Workflows 3.x",
          "fact": "Workflow controller·executor·CRD·CLI와 artifact repository의 호환을 다룬다.",
          "compatibility": "목표 버전별 upgrade note·Kubernetes·executor image를 확인한다.",
          "risk": "CD 버전 번호를 Workflows 버전 번호로 사용하지 않는다.",
          "checks": [
            "DAG·retry·suspend/resume·artifact·종료/정리와 병렬 제한을 검증한다.",
            "격리 namespace에서 권한 거부·Git/registry 단절·재시도·중복 요청과 복구를 검증한다.",
            "CRD·controller 교체 전후 상태·리소스 소유권·감사 이벤트를 비교한다."
          ],
          "source": "https://argo-workflows.readthedocs.io/en/latest/upgrading/"
        },
        {
          "id": "rollouts-1-x",
          "name": "Rollouts 1.x",
          "fact": "점진 배포 controller·CRD·CLI와 metric provider·Ingress integration을 구분한다.",
          "compatibility": "목표 Rollouts와 Kubernetes·서비스 mesh/Ingress·Prometheus 호환을 확인한다.",
          "risk": "트래픽 전환 완료만으로 앱·DB의 rollback 안전성을 보장하지 않는다.",
          "checks": [
            "Canary abort·분석 실패·blue/green 승격·트래픽 복원을 검증한다.",
            "격리 namespace에서 권한 거부·Git/registry 단절·재시도·중복 요청과 복구를 검증한다.",
            "CRD·controller 교체 전후 상태·리소스 소유권·감사 이벤트를 비교한다."
          ],
          "source": "https://argo-rollouts.readthedocs.io/en/stable/"
        },
        {
          "id": "events-1-x",
          "name": "Events 1.x",
          "fact": "EventSource·Sensor·EventBus와 전달/중복 처리 보장을 구분한다.",
          "compatibility": "controller/CRD·NATS 등 EventBus·webhook 인증 조합을 확인한다.",
          "risk": "이벤트 전달을 exactly-once 업무 처리로 가정하지 않는다.",
          "checks": [
            "중복·순서 역전·전달 중단·재시작과 멱등 키 처리를 검증한다.",
            "격리 namespace에서 권한 거부·Git/registry 단절·재시도·중복 요청과 복구를 검증한다.",
            "CRD·controller 교체 전후 상태·리소스 소유권·감사 이벤트를 비교한다."
          ],
          "source": "https://argoproj.github.io/argo-events/"
        }
      ]
    }
  ]
}
```

## wiki/technology-manifest.json
SHA-256: a65dbbb022fa872485e35b109f8d9ebb5a42b86eedd3ee6d747c535fe68ebccd

```json
{
  "schemaVersion": 1,
  "reviewedOn": "2026-11-15",
  "technologies": 18,
  "documents": [
    {
      "id": "snc-version-java",
      "technology": "java",
      "family": "catalog",
      "path": "knowledge/versions/java/index.md",
      "sha256": "9406f9a761ea442eeb11c79eaf90fc96787e14c741cfc967d36cb7412590294b"
    },
    {
      "id": "snc-version-java-8",
      "technology": "java",
      "family": "8 LTS",
      "path": "knowledge/versions/java/8.md",
      "sha256": "531914577f7ed17e2689b8fd254f54ea3f02d3fc4f20a3aab640230e27e15c67"
    },
    {
      "id": "snc-version-java-9-10",
      "technology": "java",
      "family": "9–10",
      "path": "knowledge/versions/java/9-10.md",
      "sha256": "8998923effde9f8961f8434b026601485c938704875de43781302a828a3c55dc"
    },
    {
      "id": "snc-version-java-11",
      "technology": "java",
      "family": "11 LTS",
      "path": "knowledge/versions/java/11.md",
      "sha256": "13d184af93b628ff8f72d48826edcc0fb0072349ba194353f7a742e6d007fe9e"
    },
    {
      "id": "snc-version-java-12-16",
      "technology": "java",
      "family": "12–16",
      "path": "knowledge/versions/java/12-16.md",
      "sha256": "208f0c619b0b2a186d3691b795bf0daf427340009b1fc63ad9acd2c765aa6dea"
    },
    {
      "id": "snc-version-java-17",
      "technology": "java",
      "family": "17 LTS",
      "path": "knowledge/versions/java/17.md",
      "sha256": "07245636a635fdfec333d70aeb9e01ea01da011358687162cd32ae7954b56c88"
    },
    {
      "id": "snc-version-java-18-20",
      "technology": "java",
      "family": "18–20",
      "path": "knowledge/versions/java/18-20.md",
      "sha256": "64238e8d4d5b3c0a4a3267b73e4d17b905343f9508c90acfbfe2e7742d0c2727"
    },
    {
      "id": "snc-version-java-21",
      "technology": "java",
      "family": "21 LTS",
      "path": "knowledge/versions/java/21.md",
      "sha256": "dfd506df7f9805ac47384a26f8738309c09b479e73881a84a9e67af1c3fbf2b2"
    },
    {
      "id": "snc-version-java-22-24",
      "technology": "java",
      "family": "22–24",
      "path": "knowledge/versions/java/22-24.md",
      "sha256": "c68d910578a28775ec27c9d13bcd39880b588203210eddd3e9318c050afc1e56"
    },
    {
      "id": "snc-version-java-25",
      "technology": "java",
      "family": "25 LTS",
      "path": "knowledge/versions/java/25.md",
      "sha256": "2f81ccc6a1d484f41884711c6606c1d451a2f62c1105e0b5707a8a511f9c812f"
    },
    {
      "id": "snc-version-java-26-27",
      "technology": "java",
      "family": "26–27",
      "path": "knowledge/versions/java/26-27.md",
      "sha256": "939ec4c0293f82e746389a93b6d9ae95cf3a0a605917ebaf2f5beaffafba2b85"
    },
    {
      "id": "snc-version-spring",
      "technology": "spring",
      "family": "catalog",
      "path": "knowledge/versions/spring/index.md",
      "sha256": "be6b06fc268ca2ed30f6556973da103556ed4581c2ccffe58b4bf3c62b417aba"
    },
    {
      "id": "snc-version-spring-4-3",
      "technology": "spring",
      "family": "4.3",
      "path": "knowledge/versions/spring/4-3.md",
      "sha256": "774266b28dd72572f25bba29f9915c42356338365f0541285fae9fa58802391d"
    },
    {
      "id": "snc-version-spring-5-0",
      "technology": "spring",
      "family": "5.0",
      "path": "knowledge/versions/spring/5-0.md",
      "sha256": "85de350bf69be17e105e539936f32ed0a9c3b10500e8c5df0f384e3d960921f0"
    },
    {
      "id": "snc-version-spring-5-3",
      "technology": "spring",
      "family": "5.3",
      "path": "knowledge/versions/spring/5-3.md",
      "sha256": "aeedd55c5eb9abe05dd6d50eeb1a4f1b3438dbfed05f755c91f0e03fab547267"
    },
    {
      "id": "snc-version-spring-6-0",
      "technology": "spring",
      "family": "6.0",
      "path": "knowledge/versions/spring/6-0.md",
      "sha256": "2cbc802d0e31cffefcced56577f5011ffbebb2d848ecc3175ffaaa5b9a1cee8c"
    },
    {
      "id": "snc-version-spring-6-1",
      "technology": "spring",
      "family": "6.1",
      "path": "knowledge/versions/spring/6-1.md",
      "sha256": "48880b3d0b61f52de1f9448b79df6e9995fd8dfdba08bbb3e6d86b657171377f"
    },
    {
      "id": "snc-version-spring-6-2",
      "technology": "spring",
      "family": "6.2",
      "path": "knowledge/versions/spring/6-2.md",
      "sha256": "19013087ff45900c1e20792af85b21741782274c02a23c9859526669767e551a"
    },
    {
      "id": "snc-version-spring-7-0",
      "technology": "spring",
      "family": "7.0",
      "path": "knowledge/versions/spring/7-0.md",
      "sha256": "e425cfc5bfcd9b8242d4c14a58b08afa4fa07544db3ebc09a0eb975d14d71b2f"
    },
    {
      "id": "snc-version-spring-boot",
      "technology": "spring-boot",
      "family": "catalog",
      "path": "knowledge/versions/spring-boot/index.md",
      "sha256": "e869d77cdd1dcdf13c905c4496a515126e8e4109051871880ea399d3c3135a96"
    },
    {
      "id": "snc-version-spring-boot-1-5",
      "technology": "spring-boot",
      "family": "1.5",
      "path": "knowledge/versions/spring-boot/1-5.md",
      "sha256": "19c3da921af6039ff8e732b61a86db18312a99c27a2f81a4e28578433ef2b9a6"
    },
    {
      "id": "snc-version-spring-boot-2-0-2-3",
      "technology": "spring-boot",
      "family": "2.0–2.3",
      "path": "knowledge/versions/spring-boot/2-0-2-3.md",
      "sha256": "2bdee250a7f2adae988fa4fb72289a6e7a908d82cd4c019b85ab1cda3550dd36"
    },
    {
      "id": "snc-version-spring-boot-2-4-2-5",
      "technology": "spring-boot",
      "family": "2.4–2.5",
      "path": "knowledge/versions/spring-boot/2-4-2-5.md",
      "sha256": "1cc034d52dcab1495fbe87364492c8d6a329ea7b37015caf4a1780a29abdb503"
    },
    {
      "id": "snc-version-spring-boot-2-6",
      "technology": "spring-boot",
      "family": "2.6",
      "path": "knowledge/versions/spring-boot/2-6.md",
      "sha256": "6bb1ffb5ec90e6fc2af84a708cdc043a1662c8563365aa0cd6caa8f0200f04de"
    },
    {
      "id": "snc-version-spring-boot-2-7",
      "technology": "spring-boot",
      "family": "2.7",
      "path": "knowledge/versions/spring-boot/2-7.md",
      "sha256": "badc442911f94beac738b5156cf8405b0d7e2c47b33a906af474e0eacd675690"
    },
    {
      "id": "snc-version-spring-boot-3-0",
      "technology": "spring-boot",
      "family": "3.0",
      "path": "knowledge/versions/spring-boot/3-0.md",
      "sha256": "8da9a52f28b4f16b1661506f0829cc65bd6f0c0ffcd3d800e5d3eaba6cc3b0f3"
    },
    {
      "id": "snc-version-spring-boot-3-1",
      "technology": "spring-boot",
      "family": "3.1",
      "path": "knowledge/versions/spring-boot/3-1.md",
      "sha256": "e223e57fe84ffd884c8d318451fc0a94ad232d1568fd0c047c6aeeb6840f6a63"
    },
    {
      "id": "snc-version-spring-boot-3-2",
      "technology": "spring-boot",
      "family": "3.2",
      "path": "knowledge/versions/spring-boot/3-2.md",
      "sha256": "1388dab62249088cda599f63e3b2437252aebb44750ab545766f3d9dbdab730e"
    },
    {
      "id": "snc-version-spring-boot-3-3",
      "technology": "spring-boot",
      "family": "3.3",
      "path": "knowledge/versions/spring-boot/3-3.md",
      "sha256": "2e0c371942a94ffb77a1dc21049a76b3a58962063b5cadb2e1b42901427249d0"
    },
    {
      "id": "snc-version-spring-boot-3-4",
      "technology": "spring-boot",
      "family": "3.4",
      "path": "knowledge/versions/spring-boot/3-4.md",
      "sha256": "fdea6d8926850a06972cfe3511404d25eccc3f1122c2c33296195da156f8569b"
    },
    {
      "id": "snc-version-spring-boot-3-5",
      "technology": "spring-boot",
      "family": "3.5",
      "path": "knowledge/versions/spring-boot/3-5.md",
      "sha256": "5808ce648b4c3f21e553f94ff503a620c370a8e78fe958ca01989b814fb52755"
    },
    {
      "id": "snc-version-spring-boot-4-0",
      "technology": "spring-boot",
      "family": "4.0",
      "path": "knowledge/versions/spring-boot/4-0.md",
      "sha256": "10b72a7dc2da89cd25bf09745efd3fd91bcc4fdd318737efc6ca133980fe10e3"
    },
    {
      "id": "snc-version-spring-boot-4-1",
      "technology": "spring-boot",
      "family": "4.1",
      "path": "knowledge/versions/spring-boot/4-1.md",
      "sha256": "5007e38d8f0157ea69883b29931f1f3fe0d9b9ac95dc4297b76483a55c4f2db3"
    },
    {
      "id": "snc-version-python",
      "technology": "python",
      "family": "catalog",
      "path": "knowledge/versions/python/index.md",
      "sha256": "1dc0f63f6d054b70014b288b5acaa9f22c69c98dc22f606e227c919cd987852d"
    },
    {
      "id": "snc-version-python-2-7",
      "technology": "python",
      "family": "2.7",
      "path": "knowledge/versions/python/2-7.md",
      "sha256": "041ce81a2d3780252bb41cc521d6845159d5bd810b30e726d2af6feaf9ba138c"
    },
    {
      "id": "snc-version-python-3-5-3-7",
      "technology": "python",
      "family": "3.5–3.7",
      "path": "knowledge/versions/python/3-5-3-7.md",
      "sha256": "0e9a08a4f614d2dddebd18cc4a09edd3bb36bd67e30a9e21a1855a1271f1b86b"
    },
    {
      "id": "snc-version-python-3-8",
      "technology": "python",
      "family": "3.8",
      "path": "knowledge/versions/python/3-8.md",
      "sha256": "ce197ab6069da848c209ce4ff8ef6f727fe2ce5a168ff32fe128e7495e002757"
    },
    {
      "id": "snc-version-python-3-9",
      "technology": "python",
      "family": "3.9",
      "path": "knowledge/versions/python/3-9.md",
      "sha256": "d7b29a601092beb51295b1797469142157725ab3208560b9f694dd6376851591"
    },
    {
      "id": "snc-version-python-3-10",
      "technology": "python",
      "family": "3.10",
      "path": "knowledge/versions/python/3-10.md",
      "sha256": "7a1d9f6ebfee607b1b1399e3d55b2ddd4284c8f2393852a1a3f66f079a764551"
    },
    {
      "id": "snc-version-python-3-11",
      "technology": "python",
      "family": "3.11",
      "path": "knowledge/versions/python/3-11.md",
      "sha256": "cac2ede11b160248402aae46dd78c1d20a305bcdb9e885037e8946b99f51a8a7"
    },
    {
      "id": "snc-version-python-3-12",
      "technology": "python",
      "family": "3.12",
      "path": "knowledge/versions/python/3-12.md",
      "sha256": "813dfa67e71cd30c09a41efc70f23c631b26225bd0f2f8cf58b9affd338e2079"
    },
    {
      "id": "snc-version-python-3-13",
      "technology": "python",
      "family": "3.13",
      "path": "knowledge/versions/python/3-13.md",
      "sha256": "1a89957e8ce70562319ec1dd0c1a892d26bcdea3da47bbd2bec95a9ed78e7c01"
    },
    {
      "id": "snc-version-python-3-14",
      "technology": "python",
      "family": "3.14",
      "path": "knowledge/versions/python/3-14.md",
      "sha256": "caa42a4e4252a0bf8f9c34b6fbb64da12bae3338241112381bbcede236fc6eeb"
    },
    {
      "id": "snc-version-python-3-15",
      "technology": "python",
      "family": "3.15",
      "path": "knowledge/versions/python/3-15.md",
      "sha256": "6f34c6531880d495e5d35b4bbcdb71675349cd79958ebbb306982c0f7204a283"
    },
    {
      "id": "snc-version-node",
      "technology": "node",
      "family": "catalog",
      "path": "knowledge/versions/node/index.md",
      "sha256": "78ed4721c2ce3484f45ddf65113a0c1b8c400e1996d1121ba0fe34a6bf182a83"
    },
    {
      "id": "snc-version-node-10-12",
      "technology": "node",
      "family": "10–12",
      "path": "knowledge/versions/node/10-12.md",
      "sha256": "71f02af3b83f96f1c9bf96dccdc149ac395a7eedc786825b666bc351cb8336c5"
    },
    {
      "id": "snc-version-node-14-16",
      "technology": "node",
      "family": "14–16",
      "path": "knowledge/versions/node/14-16.md",
      "sha256": "290a8addfadcbac3d5618cf0bc451207ccdda4595b284369e0bab10b7f0d4026"
    },
    {
      "id": "snc-version-node-18",
      "technology": "node",
      "family": "18",
      "path": "knowledge/versions/node/18.md",
      "sha256": "96baa4a4c6dc638c964a5e453c633d4b87434093a0ee14eb36eecdc3832bc547"
    },
    {
      "id": "snc-version-node-20",
      "technology": "node",
      "family": "20",
      "path": "knowledge/versions/node/20.md",
      "sha256": "96a909311baa0849176f46b071814e99b04cbe3465ca21a17f26c99fe5e23194"
    },
    {
      "id": "snc-version-node-22",
      "technology": "node",
      "family": "22",
      "path": "knowledge/versions/node/22.md",
      "sha256": "d194d73cdea294d01d379ee4df1eb280c90c7df582a81307f0285476cfe122c0"
    },
    {
      "id": "snc-version-node-24",
      "technology": "node",
      "family": "24",
      "path": "knowledge/versions/node/24.md",
      "sha256": "e970553faf5eb188c111e81065d9d13ad384dd8ac6b9bdf0160645e303e89b9a"
    },
    {
      "id": "snc-version-node-26",
      "technology": "node",
      "family": "26",
      "path": "knowledge/versions/node/26.md",
      "sha256": "572f003e923de539b124233ae18afe7ce9024062a0b29a2c1dfae28234379665"
    },
    {
      "id": "snc-version-node-27",
      "technology": "node",
      "family": "27 Alpha",
      "path": "knowledge/versions/node/27.md",
      "sha256": "6466966fa6d581bfb36d0b93f4bdec21f84017878c8fdae39944d1ca72e1743f"
    },
    {
      "id": "snc-version-react",
      "technology": "react",
      "family": "catalog",
      "path": "knowledge/versions/react/index.md",
      "sha256": "baa0644574750fcbafabc039642b572e2720b591fdb1654c6a9a32922cd9b1d3"
    },
    {
      "id": "snc-version-react-15",
      "technology": "react",
      "family": "15",
      "path": "knowledge/versions/react/15.md",
      "sha256": "4b4550877301ea26aaf9f1b219537c790c7b71f121a0e7fdf56e5a2f077a2545"
    },
    {
      "id": "snc-version-react-16",
      "technology": "react",
      "family": "16",
      "path": "knowledge/versions/react/16.md",
      "sha256": "a7d52d8678fadff818f03915195e208592d63f9e974aea8a3ebd02b1bc614ad5"
    },
    {
      "id": "snc-version-react-16-8",
      "technology": "react",
      "family": "16.8 Hooks",
      "path": "knowledge/versions/react/16-8.md",
      "sha256": "eca7b380b2c6030a5dd993a9d6b4534a7769ba96d67e4551904a00904bbd917f"
    },
    {
      "id": "snc-version-react-17",
      "technology": "react",
      "family": "17",
      "path": "knowledge/versions/react/17.md",
      "sha256": "8e9609a71203095908a221a895ce58e238442d831de7f61224b36167d36b1b23"
    },
    {
      "id": "snc-version-react-18",
      "technology": "react",
      "family": "18.0–18.2",
      "path": "knowledge/versions/react/18.md",
      "sha256": "0564c23805ca1ba53503b175da05183709845730f1d899a7137ca1d22d5ca470"
    },
    {
      "id": "snc-version-react-18-3",
      "technology": "react",
      "family": "18.3",
      "path": "knowledge/versions/react/18-3.md",
      "sha256": "522bec9fad2fc49b54e1a24b7ee8cdfdf0de3a61f7861f22dc651cc91203b104"
    },
    {
      "id": "snc-version-react-19-0",
      "technology": "react",
      "family": "19.0",
      "path": "knowledge/versions/react/19-0.md",
      "sha256": "360298c6ff96bc6423620aa6f9b8f7d1ede2a80a9352394c8d20777e0c4e9c99"
    },
    {
      "id": "snc-version-react-19-1-19-3",
      "technology": "react",
      "family": "19.1–19.3",
      "path": "knowledge/versions/react/19-1-19-3.md",
      "sha256": "47e2f3acc8846c84ffe9c6877d719e40e4c4ad577e0fe633033d8da57b0b8c88"
    },
    {
      "id": "snc-version-fastapi",
      "technology": "fastapi",
      "family": "catalog",
      "path": "knowledge/versions/fastapi/index.md",
      "sha256": "b8f9503ca100ce629cce1a8008b3ffc7d3893ee46d970e5beab97cc2d7959081"
    },
    {
      "id": "snc-version-fastapi-pre-0-100",
      "technology": "fastapi",
      "family": "0.95–0.99",
      "path": "knowledge/versions/fastapi/pre-0-100.md",
      "sha256": "d9a12a555a153bf1fa4a81968b65b2084c08c64e4d08353e59f9d51859761337"
    },
    {
      "id": "snc-version-fastapi-0-100",
      "technology": "fastapi",
      "family": "0.100",
      "path": "knowledge/versions/fastapi/0-100.md",
      "sha256": "12a2a9cf5fe6b086070f27f229eb44cc25491bb14b51c433ed1e5bab8976b7d8"
    },
    {
      "id": "snc-version-fastapi-0-106-0-110",
      "technology": "fastapi",
      "family": "0.106–0.110",
      "path": "knowledge/versions/fastapi/0-106-0-110.md",
      "sha256": "a43932826167d5503aa4784c7825444ccfc07728af8067c23caf01d27413b727"
    },
    {
      "id": "snc-version-fastapi-0-115",
      "technology": "fastapi",
      "family": "0.115 계열",
      "path": "knowledge/versions/fastapi/0-115.md",
      "sha256": "34bbf0b8c9ac140496ee955ed7095c03174885195e4c80e8f9c3bf4a01cdcb6d"
    },
    {
      "id": "snc-version-fastapi-0-118-0-119",
      "technology": "fastapi",
      "family": "0.118–0.119",
      "path": "knowledge/versions/fastapi/0-118-0-119.md",
      "sha256": "e85803bc64e62119d18512ffab94cf5561a71a72252555b8da041a13325ed249"
    },
    {
      "id": "snc-version-fastapi-0-120-0-163",
      "technology": "fastapi",
      "family": "0.120–0.163",
      "path": "knowledge/versions/fastapi/0-120-0-163.md",
      "sha256": "4f8bf71288596624c74a918fe359a6a03793c2cbf664406f97f597a75b1f27f2"
    },
    {
      "id": "snc-version-sap",
      "technology": "sap",
      "family": "catalog",
      "path": "knowledge/versions/sap/index.md",
      "sha256": "7cd200aa4e852a8e197769cb7996043135d2b401c172eaa1975fc647c10ce9f1"
    },
    {
      "id": "snc-version-sap-ecc-6",
      "technology": "sap",
      "family": "ECC 6.0·EHP0–8",
      "path": "knowledge/versions/sap/ecc-6.md",
      "sha256": "0610646067c8b826c61769b53fe22ef987874cb703297ffebf0296b42ada30de"
    },
    {
      "id": "snc-version-sap-s4-1511-1709",
      "technology": "sap",
      "family": "S/4HANA 1511·1610·1709",
      "path": "knowledge/versions/sap/s4-1511-1709.md",
      "sha256": "673b5ff2bd89588c26ba0b0e5bc0717fa482efc7f58459336de9140d3dd1b054"
    },
    {
      "id": "snc-version-sap-s4-1809-1909",
      "technology": "sap",
      "family": "S/4HANA 1809·1909",
      "path": "knowledge/versions/sap/s4-1809-1909.md",
      "sha256": "382b0b15939b11dc35140927e3dc14c23a18e3394a689c1ec79cf975dddc31cf"
    },
    {
      "id": "snc-version-sap-s4-2020-2022",
      "technology": "sap",
      "family": "S/4HANA 2020·2021·2022",
      "path": "knowledge/versions/sap/s4-2020-2022.md",
      "sha256": "fa00be51e3d3cf6c3270160525ef7cf3337a35257e89c7989d82b900351ae5a5"
    },
    {
      "id": "snc-version-sap-s4-2023",
      "technology": "sap",
      "family": "S/4HANA 2023",
      "path": "knowledge/versions/sap/s4-2023.md",
      "sha256": "7c167f9f4c43651a5011312cfc4ebc54f2be3594172ebb8785eae16df6395c0b"
    },
    {
      "id": "snc-version-sap-s4-2025",
      "technology": "sap",
      "family": "S/4HANA 2025",
      "path": "knowledge/versions/sap/s4-2025.md",
      "sha256": "6712a56689872b3b823ec7029de531ed6dec3ee811191a0ba8f98ecb05b79356"
    },
    {
      "id": "snc-version-sap-public-edition",
      "technology": "sap",
      "family": "S/4HANA Cloud Public Edition",
      "path": "knowledge/versions/sap/public-edition.md",
      "sha256": "b0ce44ddc3c21b1a5ae387a75a87072a0f8e0e29036189988534a719cc114cad"
    },
    {
      "id": "snc-version-sap-abap-platform",
      "technology": "sap",
      "family": "ABAP Platform·ABAP Cloud",
      "path": "knowledge/versions/sap/abap-platform.md",
      "sha256": "d14db2bd831ab3582d99dc73831b59e775a64e15b67a4dfe6afd439a6d40f374"
    },
    {
      "id": "snc-version-cncf",
      "technology": "cncf",
      "family": "catalog",
      "path": "knowledge/versions/cncf/index.md",
      "sha256": "6f0631d6e4d4f1e31b0c8051175798f52d3230f2f9c20f86bb47f21ced7b7214"
    },
    {
      "id": "snc-version-cncf-sandbox",
      "technology": "cncf",
      "family": "Sandbox",
      "path": "knowledge/versions/cncf/sandbox.md",
      "sha256": "26e77644686ddf8ce16a4fe6e10c7a66918c829911e6c5626b2ae814a8247abf"
    },
    {
      "id": "snc-version-cncf-incubating",
      "technology": "cncf",
      "family": "Incubating",
      "path": "knowledge/versions/cncf/incubating.md",
      "sha256": "c8620fb90f604e124800bfb8428df58ce5a15706fa396c8c3be3e38eeb897df6"
    },
    {
      "id": "snc-version-cncf-graduated",
      "technology": "cncf",
      "family": "Graduated",
      "path": "knowledge/versions/cncf/graduated.md",
      "sha256": "f5ccb89ff3a86bf56b5cffb61488ecabd1173df9fca97c24f6c9f30e65892b5d"
    },
    {
      "id": "snc-version-cncf-supply-chain",
      "technology": "cncf",
      "family": "공급망·프로젝트 선정",
      "path": "knowledge/versions/cncf/supply-chain.md",
      "sha256": "df6499901146922fca4ec0b99cd8e1f15beabf50a1a791874fe1bfe168f4408f"
    },
    {
      "id": "snc-version-kubernetes",
      "technology": "kubernetes",
      "family": "catalog",
      "path": "knowledge/versions/kubernetes/index.md",
      "sha256": "4d632106c5e5d996e89f28774e3ca74d49224b593f613a6df67863ce0817f4cf"
    },
    {
      "id": "snc-version-kubernetes-1-21-1-23",
      "technology": "kubernetes",
      "family": "1.21–1.23",
      "path": "knowledge/versions/kubernetes/1-21-1-23.md",
      "sha256": "882085c94f4a44f837efbad0c6ce262e342058f08049abe02b536612b52aa624"
    },
    {
      "id": "snc-version-kubernetes-1-24",
      "technology": "kubernetes",
      "family": "1.24",
      "path": "knowledge/versions/kubernetes/1-24.md",
      "sha256": "754ec13b4f4ade862267f1dc81c58d6dcaeaf716b283e2f88773023914c389c1"
    },
    {
      "id": "snc-version-kubernetes-1-25",
      "technology": "kubernetes",
      "family": "1.25",
      "path": "knowledge/versions/kubernetes/1-25.md",
      "sha256": "5501e7853929eeb875cec14711c288fcf12eb84c70050e25a512d920b79dd9cc"
    },
    {
      "id": "snc-version-kubernetes-1-26-1-28",
      "technology": "kubernetes",
      "family": "1.26–1.28",
      "path": "knowledge/versions/kubernetes/1-26-1-28.md",
      "sha256": "f8a67855120248f438e195dffe7f692d68aa6a5ff6bef8e2aae94dd1046afb4e"
    },
    {
      "id": "snc-version-kubernetes-1-29-1-31",
      "technology": "kubernetes",
      "family": "1.29–1.31",
      "path": "knowledge/versions/kubernetes/1-29-1-31.md",
      "sha256": "59e0bdf509a43b88e99f4db1eaf5a7a34412aac44a2b5d7f9fc912ba2d4b196a"
    },
    {
      "id": "snc-version-kubernetes-1-32-1-34",
      "technology": "kubernetes",
      "family": "1.32–1.34",
      "path": "knowledge/versions/kubernetes/1-32-1-34.md",
      "sha256": "7ac099d6b557240eec8e978aad89380d900a63f928af9460c1f42431522e4a35"
    },
    {
      "id": "snc-version-kubernetes-1-35-1-36",
      "technology": "kubernetes",
      "family": "1.35–1.36",
      "path": "knowledge/versions/kubernetes/1-35-1-36.md",
      "sha256": "0af42ab3fbbaab5a362a3339e7f8bd47ffc6dff53c95e1248553572200277271"
    },
    {
      "id": "snc-version-kubernetes-1-37",
      "technology": "kubernetes",
      "family": "1.37",
      "path": "knowledge/versions/kubernetes/1-37.md",
      "sha256": "7625617f169ed3f9b5ae3103b430d6f83802952ddbb4e5f769dd03372e4e763a"
    },
    {
      "id": "snc-version-loki",
      "technology": "loki",
      "family": "catalog",
      "path": "knowledge/versions/loki/index.md",
      "sha256": "a9424ec20208ca256a378aa409159439d56f19b9e32b9749d92035d7e9a5f2a1"
    },
    {
      "id": "snc-version-loki-2-7-2-8",
      "technology": "loki",
      "family": "2.7–2.8",
      "path": "knowledge/versions/loki/2-7-2-8.md",
      "sha256": "e5a0c68b588a502607e86aadaf9ea4eac26a5c16e926858eff774436191a16c9"
    },
    {
      "id": "snc-version-loki-2-9",
      "technology": "loki",
      "family": "2.9",
      "path": "knowledge/versions/loki/2-9.md",
      "sha256": "be52605e49b4d754fc73721919e99258cd5ce37f355fa575149e6d83d931b855"
    },
    {
      "id": "snc-version-loki-3-0",
      "technology": "loki",
      "family": "3.0",
      "path": "knowledge/versions/loki/3-0.md",
      "sha256": "409f82e8de115651e831da99be3cc54c8dd997507f743e973f44a64904c954b0"
    },
    {
      "id": "snc-version-loki-3-x",
      "technology": "loki",
      "family": "3.1 이후 3.x",
      "path": "knowledge/versions/loki/3-x.md",
      "sha256": "dea9ce8bb0ba91789b21c6f6b0771c2ec64aa2efb67821e89944ba44bcc7cdcf"
    },
    {
      "id": "snc-version-loki-collectors",
      "technology": "loki",
      "family": "Collector 전환",
      "path": "knowledge/versions/loki/collectors.md",
      "sha256": "12c241ef9e735e5ca2d09158df215137d4c227666b19658fad312cfdf2a47cdd"
    },
    {
      "id": "snc-version-prometheus",
      "technology": "prometheus",
      "family": "catalog",
      "path": "knowledge/versions/prometheus/index.md",
      "sha256": "fbfb13942c1452f5ffa2ce5d39aea80427d26398bd3ce9cdd144e163a3781553"
    },
    {
      "id": "snc-version-prometheus-2-x",
      "technology": "prometheus",
      "family": "2.x",
      "path": "knowledge/versions/prometheus/2-x.md",
      "sha256": "da48eeb96327bbe70cf972ebb0be7a03b23bf70d067acd1701f004858d32cc25"
    },
    {
      "id": "snc-version-prometheus-3-0",
      "technology": "prometheus",
      "family": "3.0",
      "path": "knowledge/versions/prometheus/3-0.md",
      "sha256": "ce11c673b0df3538faa4aeab599e4aa59f7cec4b212892de3c6be4d9369596f8"
    },
    {
      "id": "snc-version-prometheus-3-x",
      "technology": "prometheus",
      "family": "3.x minor",
      "path": "knowledge/versions/prometheus/3-x.md",
      "sha256": "292e686505d13e7064ec963411807a70faa72027626f3d7d90ab031433d893e7"
    },
    {
      "id": "snc-version-prometheus-operator",
      "technology": "prometheus",
      "family": "Operator·exporter",
      "path": "knowledge/versions/prometheus/operator.md",
      "sha256": "e2c9d921b545c0db60b0cfd58ce62fa30fbb067cacc21dbe8144c0f7c527ad74"
    },
    {
      "id": "snc-version-elasticsearch",
      "technology": "elasticsearch",
      "family": "catalog",
      "path": "knowledge/versions/elasticsearch/index.md",
      "sha256": "e007113cc0604ddee2e1b71d6bc24cfdcbd0c5b6f5759090fbcd88246dc3e7d4"
    },
    {
      "id": "snc-version-elasticsearch-6-x",
      "technology": "elasticsearch",
      "family": "6.x",
      "path": "knowledge/versions/elasticsearch/6-x.md",
      "sha256": "a0e4eb85a9881584f79a66c744ea94413ed7f4c2011c0d7670837887c02ee22a"
    },
    {
      "id": "snc-version-elasticsearch-7-17",
      "technology": "elasticsearch",
      "family": "7.17",
      "path": "knowledge/versions/elasticsearch/7-17.md",
      "sha256": "bf4898c63f4d460a253cd56127cfbd2748e475ba98df76905988ef9efdf699ab"
    },
    {
      "id": "snc-version-elasticsearch-8-0-8-17",
      "technology": "elasticsearch",
      "family": "8.0–8.17",
      "path": "knowledge/versions/elasticsearch/8-0-8-17.md",
      "sha256": "3641e2337d6ee6bd5105e8060a0665fcb087091e26f1181a655c20ff68c25e1b"
    },
    {
      "id": "snc-version-elasticsearch-8-18-8-19",
      "technology": "elasticsearch",
      "family": "8.18·8.19",
      "path": "knowledge/versions/elasticsearch/8-18-8-19.md",
      "sha256": "c90387e2afdb3c903860d381bc7ec0b9751f8d51a45cf1cc0fa24cd47138890c"
    },
    {
      "id": "snc-version-elasticsearch-9-x",
      "technology": "elasticsearch",
      "family": "9.x",
      "path": "knowledge/versions/elasticsearch/9-x.md",
      "sha256": "66c7771567f9bf7e86c4e7fc7bb7f2c3587d0096811845fa95bf747bdbb9a9d3"
    },
    {
      "id": "snc-version-redis",
      "technology": "redis",
      "family": "catalog",
      "path": "knowledge/versions/redis/index.md",
      "sha256": "32a52b36dcdc54e4ccf16440d3ec4ffa0645ea68f41ed5cc1ff30fb81c54297d"
    },
    {
      "id": "snc-version-redis-5-x",
      "technology": "redis",
      "family": "5.x",
      "path": "knowledge/versions/redis/5-x.md",
      "sha256": "c2ae7e9035a86d6f784c4404eb74e86d4859f55281d9983cb62fdc987ccb7dd9"
    },
    {
      "id": "snc-version-redis-6-x",
      "technology": "redis",
      "family": "6.x",
      "path": "knowledge/versions/redis/6-x.md",
      "sha256": "c4277efe82bafdb2cf6d003bab03f0ef334fd3a5b030132cbc1bd18a68dc97fe"
    },
    {
      "id": "snc-version-redis-7-0",
      "technology": "redis",
      "family": "7.0",
      "path": "knowledge/versions/redis/7-0.md",
      "sha256": "fd66f7a7558ed9d67d25596ab5472b9334f6dccb1ad886a029582b8b6d9329ad"
    },
    {
      "id": "snc-version-redis-7-2-7-4",
      "technology": "redis",
      "family": "7.2·7.4/Stack",
      "path": "knowledge/versions/redis/7-2-7-4.md",
      "sha256": "b01d76403e31f1d7706feded6d351e360f70bd454b40c27fe3574edee1af7fee"
    },
    {
      "id": "snc-version-redis-8-x",
      "technology": "redis",
      "family": "8.x",
      "path": "knowledge/versions/redis/8-x.md",
      "sha256": "b972e92eab61d081d5b6e9bc6d08a3048f2e9897dd89851efeaf1529c90352b6"
    },
    {
      "id": "snc-version-opensearch",
      "technology": "opensearch",
      "family": "catalog",
      "path": "knowledge/versions/opensearch/index.md",
      "sha256": "400075ecf0355a86c195f2c1d2f09aa082e9d87328b9763e3ec56e6bca78fd39"
    },
    {
      "id": "snc-version-opensearch-1-x",
      "technology": "opensearch",
      "family": "1.x",
      "path": "knowledge/versions/opensearch/1-x.md",
      "sha256": "8b1a6b4ebcf9030a435746cfb79432481a9cb8a1d6efb6bb7db699f6ec17f49a"
    },
    {
      "id": "snc-version-opensearch-2-x",
      "technology": "opensearch",
      "family": "2.x",
      "path": "knowledge/versions/opensearch/2-x.md",
      "sha256": "619f136500d43ea379c097f7fdf979a6302ca6d534af769f81aee6c0cc5657b1"
    },
    {
      "id": "snc-version-opensearch-3-x",
      "technology": "opensearch",
      "family": "3.x",
      "path": "knowledge/versions/opensearch/3-x.md",
      "sha256": "16442e0923252f4fe8049539f90ccdfac9089772a17ffbe9f631e5831fbde056"
    },
    {
      "id": "snc-version-opensearch-migration",
      "technology": "opensearch",
      "family": "이전 방식별 호환성",
      "path": "knowledge/versions/opensearch/migration.md",
      "sha256": "a75d7d33242571e725f92d3646c50ae74832f4fb32f440c8a383059221bcf5b3"
    },
    {
      "id": "snc-version-jenkins",
      "technology": "jenkins",
      "family": "catalog",
      "path": "knowledge/versions/jenkins/index.md",
      "sha256": "f16a4ada6aa7ebbeaace9bfdb3e04f289dfc0144e7e7dc136924e15bf0b3f22c"
    },
    {
      "id": "snc-version-jenkins-lts-pre-2-361",
      "technology": "jenkins",
      "family": "2.361 이전 LTS",
      "path": "knowledge/versions/jenkins/lts-pre-2-361.md",
      "sha256": "2974eb0acb0a2a6589f3e191b26e8bdf89540abb7693bdea465aec63ed0e06a7"
    },
    {
      "id": "snc-version-jenkins-lts-2-361",
      "technology": "jenkins",
      "family": "2.361.1 LTS",
      "path": "knowledge/versions/jenkins/lts-2-361.md",
      "sha256": "00284cc0e872712bab907946eb0b138a5e8bf7d678708dc08b589456082fa991"
    },
    {
      "id": "snc-version-jenkins-lts-2-426",
      "technology": "jenkins",
      "family": "2.426.1 LTS",
      "path": "knowledge/versions/jenkins/lts-2-426.md",
      "sha256": "514a15f082d759d960998c3eae36af1bb089c809762d8fdb1510ae4d7e78553c"
    },
    {
      "id": "snc-version-jenkins-lts-2-479",
      "technology": "jenkins",
      "family": "2.479.1 LTS",
      "path": "knowledge/versions/jenkins/lts-2-479.md",
      "sha256": "a4b2cbb6caed1c4f6db3ae8293ac99f99444559a46ff4af781d78911ec3051b9"
    },
    {
      "id": "snc-version-jenkins-current-lts",
      "technology": "jenkins",
      "family": "후속 LTS·weekly",
      "path": "knowledge/versions/jenkins/current-lts.md",
      "sha256": "a903f3cd21d9c7121acf842b5c8bbac1db856476fdb9c67150729ce80c362d17"
    },
    {
      "id": "snc-version-jenkins-lts-2-541",
      "technology": "jenkins",
      "family": "2.541.1 LTS·Java 25",
      "path": "knowledge/versions/jenkins/lts-2-541.md",
      "sha256": "4211b245ab92de127f7ab78c36ef117d0c117b97f418e5752b75cc91304f28e3"
    },
    {
      "id": "snc-version-harbor",
      "technology": "harbor",
      "family": "catalog",
      "path": "knowledge/versions/harbor/index.md",
      "sha256": "55527cd06db20aa91f833295d0c4b7ed1148c7f36b1ffcaebed1081529913fc0"
    },
    {
      "id": "snc-version-harbor-1-10",
      "technology": "harbor",
      "family": "1.10 이전/계열",
      "path": "knowledge/versions/harbor/1-10.md",
      "sha256": "0233cbb4eeedd9928af797f80de111b0fd78c774d1b4c4355274c1157da2a758"
    },
    {
      "id": "snc-version-harbor-2-0-2-5",
      "technology": "harbor",
      "family": "2.0–2.5",
      "path": "knowledge/versions/harbor/2-0-2-5.md",
      "sha256": "44e6b2170cf45a50d2b4b6ac120b3d137ff8b436112170b30ced6ad25e050ab8"
    },
    {
      "id": "snc-version-harbor-2-6-2-8",
      "technology": "harbor",
      "family": "2.6–2.8",
      "path": "knowledge/versions/harbor/2-6-2-8.md",
      "sha256": "556f9b8d7e77837976c6552692546e5fe06cdc683b915eba4115d054d1d659c9"
    },
    {
      "id": "snc-version-harbor-2-9-2-10",
      "technology": "harbor",
      "family": "2.9–2.10",
      "path": "knowledge/versions/harbor/2-9-2-10.md",
      "sha256": "6aceaa134150fba5778a4a1d53384c438861813d14ade25dd752d3a076e0c126"
    },
    {
      "id": "snc-version-harbor-2-11-2-14",
      "technology": "harbor",
      "family": "2.11–2.14",
      "path": "knowledge/versions/harbor/2-11-2-14.md",
      "sha256": "896ce797322b289529704af641b764aaa2690cb5f6c99df86d96b0391cd50f79"
    },
    {
      "id": "snc-version-argo",
      "technology": "argo",
      "family": "catalog",
      "path": "knowledge/versions/argo/index.md",
      "sha256": "1c95db69cafce31825b9722e833cbdc5dab9678f920b41ff591b3f3a59e280e8"
    },
    {
      "id": "snc-version-argo-cd-1-8-2-0",
      "technology": "argo",
      "family": "CD 1.8→2.0",
      "path": "knowledge/versions/argo/cd-1-8-2-0.md",
      "sha256": "c812302b06604c06ecc4619681d75bbfdc422297283c4fbed615c7c0514a71bd"
    },
    {
      "id": "snc-version-argo-cd-2-x",
      "technology": "argo",
      "family": "CD 2.x",
      "path": "knowledge/versions/argo/cd-2-x.md",
      "sha256": "bcde3180163d4765e0d0d1e7fc92ac4458e4ff943a488da4156fc038c431b51a"
    },
    {
      "id": "snc-version-argo-cd-2-14-3-0",
      "technology": "argo",
      "family": "CD 2.14→3.0",
      "path": "knowledge/versions/argo/cd-2-14-3-0.md",
      "sha256": "dfb267f500fa8b0e7bd81263023076a7dbe18011adc79ebc723ba09c86dcc6ac"
    },
    {
      "id": "snc-version-argo-cd-3-x",
      "technology": "argo",
      "family": "CD 3.x minor",
      "path": "knowledge/versions/argo/cd-3-x.md",
      "sha256": "b0348ae081448f52e4525b9edf389508c6e5f131a18e65218b687fbd56b1dd76"
    },
    {
      "id": "snc-version-argo-workflows-3-x",
      "technology": "argo",
      "family": "Workflows 3.x",
      "path": "knowledge/versions/argo/workflows-3-x.md",
      "sha256": "c699318cc10496d881d25268048a37dbd6982c2379ca777523c8b99f5e69e9b2"
    },
    {
      "id": "snc-version-argo-rollouts-1-x",
      "technology": "argo",
      "family": "Rollouts 1.x",
      "path": "knowledge/versions/argo/rollouts-1-x.md",
      "sha256": "ae927f0b6a6a892564eea7a80c5160db2a66d96e0856ba9346ecb6e7f442d9de"
    },
    {
      "id": "snc-version-argo-events-1-x",
      "technology": "argo",
      "family": "Events 1.x",
      "path": "knowledge/versions/argo/events-1-x.md",
      "sha256": "2e4417f17feade364877d2c0c933fca5112490439c215cc9e9ef7d31a921c230"
    }
  ]
}
```
