---
id: snc-development-boundaries
title: 화면·API·저장소의 책임 경계
domain: development
updated: 2026-11-14
source: https://developer.mozilla.org/en-US/docs/Web/HTTP ; https://www.w3.org/TR/WCAG22/
visibility: public
wiki: true
related: snc-development-playbook, snc-development-acceptance
skills: snc-development-architecture
workflows: snc-development
tags: API 계약,상태 전이
---

# 화면·API·저장소의 책임 경계

화면의 상태와 서버의 업무 상태가 달라지는 결함을 다룬다.

## SNC 적용 기준

버튼 활성화는 안내이며 최종 권한·상태 검사는 서버가 수행한다. 도메인 규칙을 여러 화면에 복사하지 않고 서비스 경계에 둔다.

## 확인과 근거

화면을 거치지 않은 API 요청과 동시에 열린 두 화면에서도 같은 규칙이 유지되는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
