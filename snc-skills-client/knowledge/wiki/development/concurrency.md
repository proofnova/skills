---
id: snc-development-concurrency
title: 동시 수정과 버전 충돌
domain: development
updated: 2026-11-14
source: https://developer.mozilla.org/en-US/docs/Web/HTTP ; https://www.w3.org/TR/WCAG22/
visibility: public
wiki: true
related: snc-development-playbook, snc-development-timezones
skills: snc-development-architecture
workflows: snc-development
tags: 동시 수정,API 계약
---

# 동시 수정과 버전 충돌

두 사용자가 같은 허가·업무 기록을 편집한다.

## SNC 적용 기준

클라이언트가 읽은 revision 또는 ETag를 서버에서 비교한 뒤 저장한다. 충돌은 명시적으로 반환하고 오래된 값으로 조용히 덮어쓰지 않는다.

## 확인과 근거

동일 revision으로 두 요청을 보내 한 요청만 성공하는지 확인하고, 실패 화면에서 작성 내용을 복구한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
