---
id: snc-code-refactoring
title: 외부 계약을 보존하는 구조 변경
domain: code
updated: 2026-11-14
source: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html ; https://developer.mozilla.org/en-US/docs/Web/HTTP
visibility: public
wiki: true
related: snc-code-playbook, snc-code-observability
skills: snc-code-debug
workflows: snc-code
tags: API 계약,회귀 검증
---

# 외부 계약을 보존하는 구조 변경

중복 코드와 과도한 결합 때문에 변경 위험이 커진다.

## SNC 적용 기준

외부 입력·출력·오류·저장 형식을 고정한 뒤 한 경계씩 분리한다. 호출자 확인 없이 공개 함수를 지우거나 도메인 동작을 함께 바꾸지 않는다.

## 확인과 근거

원래 결함 사례와 인접 정상·실패 경로를 다시 실행하고 계약 차이가 없는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
