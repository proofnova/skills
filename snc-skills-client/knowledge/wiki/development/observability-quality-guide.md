---
id: snc-guide-development-observability
title: 운영 관측·장애 진단 설계·검증 기준
domain: development
updated: 2026-11-14
source: https://opentelemetry.io/docs/concepts/signals/
visibility: public
wiki: true
skills: snc-development-observability
workflows: snc-development
related: snc-development-playbook
tags: 운영 관측·장애 진단,입출력 계약,검증 근거
---

# 운영 관측·장애 진단 설계·검증 기준

새 기능의 상태·오류·지연을 관측할 로그·지표·상관 키와 진단 절차를 정한다.

## 적용할 입력

- 핵심 사용자 경로
- 실패·지연·중복 위험
- 기존 로그·지표·추적 도구

## 처리와 결정

- 사용자 요청·업무 키·외부 문서 키를 상관 키로 연결한다
- 성공·실패·결과 불명·대기 상태와 지연을 관측한다
- 로그에서 비밀·개인 값을 제외하고 필요한 오류 코드를 유지한다
- 운영자가 조회·재처리·복구를 판단할 최소 진단 순서를 정한다

## 결과를 판정할 근거

- health 응답과 실제 저장/검색 준비 상태를 구분한다
- 상관 키로 요청부터 최종 저장까지 추적할 수 있다

## 반례 점검

OpenViking health가 살아 있어도 동기화가 실패하면 화면에 동기화 완료로 표시하지 않는다.

## 자료가 부족할 때

관측 도구가 미연결이면 필요한 이벤트와 확인 명령을 남기고 실제 경보가 동작했다고 기록하지 않는다.

## 출처와 적용 경계

공개 기술 자료를 바탕으로 SNC의 구현·검증 판단을 정리한 참고 지식이다. 이 문서는 특정 고객 환경의 구현·운영 검증 결과가 아니다. 제품·기술 버전, 관할 및 현장 기준과 ERP 모듈·조직·역할은 실제 대상에서 확인한다. PostgreSQL·npm·k6 등 제품 문서는 해당 제품을 사용하는 경우의 참고이며 다른 스택에 설치를 요구하지 않는다. 출처 날짜만으로 최신 규정이나 고객 인수가 검증되었다고 표시하지 않는다.
