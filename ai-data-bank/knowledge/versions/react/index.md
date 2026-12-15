---
id: snc-version-react
title: React 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://react.dev/versions
visibility: public
wiki: true
technology: react
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-react-15,snc-version-react-16,snc-version-react-16-8,snc-version-react-17,snc-version-react-18,snc-version-react-18-3,snc-version-react-19-0,snc-version-react-19-1-19-3,snc-version-node,snc-version-spring,snc-version-fastapi
tags: React,버전 호환성,마이그레이션
---

# React 버전별 지식 목차·호환성

React의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. React 15부터 19 계열과 DOM renderer·타입·라우터·SSR/RSC 프레임워크 호환을 구분한다. React의 major와 프레임워크 버전을 혼동하지 않는다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 15 | 레거시 문서 계열의 class component·DOM 동작을 이전 기준으로 보관한다. | [15](15.md) |
| 16 | 렌더러 전환·Error Boundary·Fragment 계열 기능은 minor별 도입 시점을 구분한다. | [16](16.md) |
| 16.8 Hooks | Hooks 도입 계열이며 Hook 호출 순서와 effect 의존성이 핵심이다. | [16.8 Hooks](16-8.md) |
| 17 | 점진적 업그레이드를 위한 이벤트 처리 경계와 새 JSX transform을 확인한다. | [17](17.md) |
| 18.0–18.2 | createRoot·자동 batching·개발 StrictMode의 effect 재실행을 점검한다. | [18.0–18.2](18.md) |
| 18.3 | React 19로 이전하기 위한 deprecated API 경고를 확인할 수 있는 계열이다. | [18.3](18-3.md) |
| 19.0 | Actions·ref 전달 등 새 API와 제거 API의 영향을 구분한다. | [19.0](19-0.md) |
| 19.1–19.3 | 19 계열 minor와 보안 patch는 공식 버전 목록·각 릴리스 노트에서 구분한다. | [19.1–19.3](19-1-19-3.md) |

## SNC 적용 절차

1. react·react-dom·타입 패키지·라우터·프레임워크 버전을 확인한다.
2. major별 upgrade guide와 deprecated 경고를 확인한다.
3. 렌더링·effect·서버 hydration·폼·에러 경로를 계약으로 비교한다.
4. 접근성·키보드·초기 로딩·상태 보존·실사용 경로를 검증한다.

## Windows·Linux 실행 환경

빌드 스크립트는 Node 공통 구현을 사용하며 node_modules는 OS별로 설치한다. Linux의 import 대소문자·정적 자산 경로와 Windows 파일 감시 차이를 확인한다.

## 결과·실패 시 인계

정확한 React/DOM/프레임워크 패치·보안 권고·렌더링 경고·브라우저/SSR 검증을 인계한다.

## 관련 기술

- [node](../node/index.md)
- [spring](../spring/index.md)
- [fastapi](../fastapi/index.md)

## 공식 근거와 갱신

- https://react.dev/versions — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
