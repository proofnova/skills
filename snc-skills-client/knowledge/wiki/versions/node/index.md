---
id: snc-version-node
title: Node.js 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://nodejs.org/en/about/previous-releases
visibility: public
wiki: true
technology: node
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-node-10-12,snc-version-node-14-16,snc-version-node-18,snc-version-node-20,snc-version-node-22,snc-version-node-24,snc-version-node-26,snc-version-node-27,snc-version-react,snc-version-fastapi,snc-version-jenkins
tags: Node.js,버전 호환성,마이그레이션
---

# Node.js 버전별 지식 목차·호환성

Node.js의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. Node major·LTS 상태와 런타임 ESM/CJS·OpenSSL·native addon·패키지 관리자 조합을 구분한다. 지원 상태는 공식 일정표의 기준일을 따른다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 10–12 | 오래된 LTS 계열은 최신 패키지 engines와 모듈 지원 조건을 충족하지 않을 수 있다. | [10–12](10-12.md) |
| 14–16 | 이전 세대 LTS이며 CJS/ESM·native addon의 전환 기반을 확인한다. | [14–16](14-16.md) |
| 18 | 내장 fetch·테스트 runner 등 런타임 제공 기능과 기존 polyfill 충돌을 점검한다. | [18](18.md) |
| 20 | Permission model·테스트 runner 등 20 계열 도입 기능을 점검한다. | [20](20.md) |
| 22 | ESM/CJS 연동·내장 기능의 변경은 minor별 안정성과 플래그를 구분한다. | [22](22.md) |
| 24 | 해당 LTS 계열의 의존성과 런타임 변경은 릴리스 노트와 API 안정성 표를 따른다. | [24](24.md) |
| 26 | 기준일 공식 일정표에서 LTS로 표시된 계열이다. | [26](26.md) |
| 27 Alpha | 공식 기준일 표에서 Alpha로 구분되며 27 이후 릴리스 주기 변경 안내가 있다. | [27 Alpha](27.md) |

## SNC 적용 절차

1. node·패키지 관리자·OS/CPU·lockfile 및 engines 조건을 기록한다.
2. native addon은 새 런타임 ABI에서 다시 설치·빌드한다.
3. CJS/ESM·exports·TLS·fetch·테스트 runner 동작을 대조한다.
4. 동일 요청에서 event loop 지연·메모리·종료 신호와 요청 유실을 검증한다.

## Windows·Linux 실행 환경

Windows node.exe와 Linux node는 OS별 바이너리를 사용한다. node_modules를 OS 간 공유하지 않고 npm.cmd/프로세스 실행·경로·signal 차이를 확인한다.

## 결과·실패 시 인계

정확한 Node patch·npm/pnpm 버전·잠금 파일·addon 빌드·취약점 및 종료 시험 결과를 인계한다.

## 관련 기술

- [react](../react/index.md)
- [fastapi](../fastapi/index.md)
- [jenkins](../jenkins/index.md)

## 공식 근거와 갱신

- https://nodejs.org/en/about/previous-releases — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
