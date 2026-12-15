---
id: snc-code-paths
title: 파일 경로와 자료 범위
domain: code
updated: 2026-11-14
source: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html ; https://developer.mozilla.org/en-US/docs/Web/HTTP
visibility: public
wiki: true
related: snc-code-playbook, snc-code-outbox
skills: snc-code-trace
workflows: snc-code
tags: 권한,파일 경로
---

# 파일 경로와 자료 범위

브라우저 문서 ID가 서버 파일 경로로 사용된다.

## SNC 적용 기준

등록된 ID를 내부 경로로 매핑하고 realpath가 소유 루트 안인지 검사한다. 문자열 prefix 비교만으로 형제 폴더나 심볼릭 링크를 허용하지 않는다.

## 확인과 근거

상위 경로, 인코딩된 경로, 루트 밖 링크와 비등록 파일 요청을 거부하는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
