---
id: snc-code-authorization
title: 매 요청의 객체별 권한 검사
domain: code
updated: 2026-11-14
source: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html ; https://developer.mozilla.org/en-US/docs/Web/HTTP
visibility: public
wiki: true
related: snc-code-playbook
skills: snc-code-trace
workflows: snc-code
tags: 권한,입력 검증
---

# 매 요청의 객체별 권한 검사

목록 접근은 가능하지만 다른 사용자의 문서 ID를 직접 요청할 수 있다.

## SNC 적용 기준

로그인 여부와 객체 접근 권한을 별도로 검사한다. 조회·수정·첨부 다운로드·내보내기에 같은 범위의 검사를 적용한다.

## 확인과 근거

다른 역할·다른 조직의 ID, 존재하지 않는 ID와 직접 API 호출을 검증한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
