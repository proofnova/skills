---
id: snc-version-jenkins
title: Jenkins 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://www.jenkins.io/doc/upgrade-guide/
visibility: public
wiki: true
technology: jenkins
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-jenkins-lts-pre-2-361,snc-version-jenkins-lts-2-361,snc-version-jenkins-lts-2-426,snc-version-jenkins-lts-2-479,snc-version-jenkins-current-lts,snc-version-jenkins-lts-2-541,snc-version-java,snc-version-harbor,snc-version-kubernetes,snc-version-argo
tags: Jenkins,버전 호환성,마이그레이션
---

# Jenkins 버전별 지식 목차·호환성

Jenkins의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. Jenkins LTS·weekly·Java·controller/agent·플러그인·Jenkinsfile·공급망 버전을 구분한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 2.361 이전 LTS | 오래된 core에서 현재 LTS로 이동할 때 중간 가이드와 플러그인 최소 요구를 확인한다. | [2.361 이전 LTS](lts-pre-2-361.md) |
| 2.361.1 LTS | Jenkins 실행에 Java 11 이상이 필요한 전환점이다. | [2.361.1 LTS](lts-2-361.md) |
| 2.426.1 LTS | Java 21 지원 도입 구간을 Java policy의 정확한 core 버전과 대조한다. | [2.426.1 LTS](lts-2-426.md) |
| 2.479.1 LTS | Jenkins 실행 Java 17 이상 요구를 확인하는 주요 전환점이다. | [2.479.1 LTS](lts-2-479.md) |
| 후속 LTS·weekly | 현재 LTS와 weekly의 Java 요구·지원 정책은 공식 버전표에서 확인한다. | [후속 LTS·weekly](current-lts.md) |
| 2.541.1 LTS·Java 25 | 공식 Java 25 전환 안내는 LTS 2.541.1·weekly 2.534부터 Java 25 지원을 명시한다. | [2.541.1 LTS·Java 25](lts-2-541.md) |

## SNC 적용 절차

1. controller/agent core·Java·플러그인 잠금·JCasC·Jenkins home·executor 구성을 기록한다.
2. 건너뛴 모든 LTS upgrade guide와 Java support policy를 확인한다.
3. 일관된 Jenkins home 백업과 격리 복원에서 plugin/config 전환을 시험한다.
4. credential을 출력하지 않고 pipeline·SCM·artifact·권한·agent 연결을 검증한다.

## Windows·Linux 실행 환경

Windows 서비스 계정·java 경로·bat/powershell과 Linux 사용자·sh·권한·signal 차이를 확인한다. controller/agent 실행 JDK와 애플리케이션 컴파일 JDK는 별도로 관리한다.

## 결과·실패 시 인계

core/Java/plugin 목록·백업 복원·pipeline 회귀·agent 연결·권한과 rollback 제약을 인계한다.

## 관련 기술

- [java](../java/index.md)
- [harbor](../harbor/index.md)
- [kubernetes](../kubernetes/index.md)
- [argo](../argo/index.md)

## 공식 근거와 갱신

- https://www.jenkins.io/doc/upgrade-guide/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
