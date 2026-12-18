---
id: snc-version-python
title: Python 버전별 지식 목차·호환성
domain: development
updated: 2026-11-15
source: https://devguide.python.org/versions/
visibility: public
wiki: true
technology: python
versionFamily: catalog
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-python-2-7,snc-version-python-3-5-3-7,snc-version-python-3-8,snc-version-python-3-9,snc-version-python-3-10,snc-version-python-3-11,snc-version-python-3-12,snc-version-python-3-13,snc-version-python-3-14,snc-version-python-3-15,snc-version-fastapi,snc-version-node,snc-version-java
tags: Python,버전 호환성,마이그레이션
---

# Python 버전별 지식 목차·호환성

Python의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. Python 2.7·3.5–3.15 계열을 구분하며 CPython 언어·표준 라이브러리와 C extension ABI를 함께 관리한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 버전 계열별 조회

| 버전 계열 | 주요 변경점 | 문서 |
| --- | --- | --- |
| 2.7 | Python 2 계열은 Python 3의 문자열·바이트·나눗셈·라이브러리 차이를 별도로 다룬다. | [2.7](2-7.md) |
| 3.5–3.7 | async/await·f-string·dataclass의 도입 경계는 각각의 minor로 구분한다. | [3.5–3.7](3-5-3-7.md) |
| 3.8 | Assignment expression·positional-only parameter 등 언어 기능의 도입 계열이다. | [3.8](3-8.md) |
| 3.9 | 내장 컬렉션 generic 표기와 dict 병합을 사용하는 전환 계열이다. | [3.9](3-9.md) |
| 3.10 | Structural pattern matching과 union type 표기가 주요 언어 변화다. | [3.10](3-10.md) |
| 3.11 | ExceptionGroup·TaskGroup·tomllib 등 표준 기능이 추가된 계열이다. | [3.11](3-11.md) |
| 3.12 | distutils 제거와 typing 구문·패키징 전환을 점검한다. | [3.12](3-12.md) |
| 3.13 | 실험적 free-threaded 빌드와 표준 빌드를 구분하고 제거된 모듈을 검토한다. | [3.13](3-13.md) |
| 3.14 | 타입 annotation 평가·동시 실행 관련 변경은 버전별 What’s New로 대조한다. | [3.14](3-14.md) |
| 3.15 | 기준일 공식 상태표의 bugfix 계열이며 변경 세부는 3.15 What’s New를 기준으로 검토한다. | [3.15](3-15.md) |

## SNC 적용 절차

1. python --version·구현·ABI·OS/CPU와 requirements 잠금 파일을 기록한다.
2. 버전별 What’s New·제거 모듈·deprecated 경고를 확인한다.
3. 각 OS에서 새 venv를 만들고 wheel 가용성을 검증한다.
4. 직렬화·시간대·async 취소·동시성·CLI 인코딩을 회귀 검증한다.

## Windows·Linux 실행 환경

Windows python과 Linux python3는 같은 소스를 사용하되 venv는 공유하지 않는다. pathlib·UTF-8·sys.executable을 사용하고 파일 대소문자와 subprocess 인자 배열을 확인한다.

## 결과·실패 시 인계

Python patch·wheel/ABI·잠금 파일·OS별 실행 로그와 삭제 모듈 대체 경로를 인계한다.

## 관련 기술

- [fastapi](../fastapi/index.md)
- [node](../node/index.md)
- [java](../java/index.md)

## 공식 근거와 갱신

- https://devguide.python.org/versions/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
