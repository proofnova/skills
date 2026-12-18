---
id: snc-version-fastapi
title: FastAPI 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://fastapi.tiangolo.com/release-notes/
visibility: public
wiki: true
technology: fastapi
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-fastapi-pre-0-100,snc-version-fastapi-0-100,snc-version-fastapi-0-106-0-110,snc-version-fastapi-0-115,snc-version-fastapi-0-118-0-119,snc-version-fastapi-0-120-0-163,snc-version-python,snc-version-node,snc-version-react
tags: FastAPI,버전 호환성,마이그레이션
---

# FastAPI 버전별 지식 목차·호환성

FastAPI의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. FastAPI 0.x를 Pydantic·Starlette·Python·ASGI 서버의 전환 구간별로 구분한다. 존재하지 않는 FastAPI 1/2 계열로 분류하지 않는다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 0.95–0.99 | Pydantic 1 기반 기존 모델에서 0.100 이후로 이전하는 경계를 확인한다. | [0.95–0.99](pre-0-100.md) |
| 0.100 | Pydantic 2 지원 도입을 기준으로 모델 전환을 구분한다. | [0.100](0-100.md) |
| 0.106–0.110 | yield dependency의 종료·예외 처리 변화가 있는 전환 구간이다. | [0.106–0.110](0-106-0-110.md) |
| 0.115 계열 | Query parameter model 등 입력 모델 기능은 도입 버전을 확인한다. | [0.115 계열](0-115.md) |
| 0.118–0.119 | Streaming과 yield 수명, Pydantic 전환 지원을 해당 릴리스별로 확인한다. | [0.118–0.119](0-118-0-119.md) |
| 0.120–0.163 | 후속 0.x는 릴리스 노트의 Python·Pydantic 요구 조건과 제거 항목을 버전별로 확인한다. | [0.120–0.163](0-120-0-163.md) |

## SNC 적용 절차

1. FastAPI·Starlette·Pydantic·Uvicorn·Python의 정확한 버전과 잠금 파일을 기록한다.
2. OpenAPI·입출력 모델·dependency yield 수명·lifespan을 대조한다.
3. 동기 DB 호출과 async 이벤트 루프 경계를 점검한다.
4. 인증·스키마·에러 응답·스트리밍·요청 취소를 회귀 검증한다.

## Windows·Linux 실행 환경

Windows/Linux별 새 venv를 사용한다. ASGI worker·signal·파일 reload 차이를 확인하고 Linux 전용 프로세스 서버를 Windows의 공통 실행기로 가정하지 않는다.

## 결과·실패 시 인계

OpenAPI diff·의존성 버전·Pydantic 입력/출력 차이·자원 해제·ASGI 부하 결과를 인계한다.

## 관련 기술

- [python](../python/index.md)
- [node](../node/index.md)
- [react](../react/index.md)

## 공식 근거와 갱신

- https://fastapi.tiangolo.com/release-notes/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
