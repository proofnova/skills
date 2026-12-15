---
id: snc-guide-development-security
title: 서버 권한·데이터 보호 설계·검증 기준
domain: development
updated: 2026-11-14
source: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
visibility: public
wiki: true
skills: snc-development-security
workflows: snc-development
related: snc-development-playbook
tags: 서버 권한·데이터 보호,입출력 계약,검증 근거
---

# 서버 권한·데이터 보호 설계·검증 기준

API와 데이터 접근을 변경할 때 역할·객체 소유권·테넌트·민감 값 노출을 점검한다.

## 적용할 입력

- 역할·인증 경로
- 객체 소유권·조직/테넌트 키
- 노출 가능한 필드

## 처리와 결정

- 모든 읽기·쓰기 진입점에서 서버 권한 조건을 확인한다
- 사용자가 전달한 ID·조직 값과 인증 문맥을 대조한다
- 입력 허용 목록·출력 필드·로그 마스킹을 점검한다
- 다른 사용자·조직·비로그인 사례로 거부 결과를 확인한다

## 결과를 판정할 근거

- UI를 우회한 직접 요청도 접근 범위를 지킨다
- 비밀·민감 필드가 응답·오류·로그에 섞이지 않는다

## 반례 점검

사용자 A가 B의 업무 ID를 입력해도 조회·변경 결과가 노출되지 않아야 한다.

## 자료가 부족할 때

역할 매핑이 없으면 관련 허용 판정은 보류하고 로컬 시험용 역할로 경계 동작부터 확인한다.

## 출처와 적용 경계

공개 기술 자료를 바탕으로 SNC의 구현·검증 판단을 정리한 참고 지식이다. 이 문서는 특정 고객 환경의 구현·운영 검증 결과가 아니다. 제품·기술 버전, 관할 및 현장 기준과 ERP 모듈·조직·역할은 실제 대상에서 확인한다. PostgreSQL·npm·k6 등 제품 문서는 해당 제품을 사용하는 경우의 참고이며 다른 스택에 설치를 요구하지 않는다. 출처 날짜만으로 최신 규정이나 고객 인수가 검증되었다고 표시하지 않는다.
