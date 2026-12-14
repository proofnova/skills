---
id: snc-testing-playbook
title: SNC 테스트 기준
domain: testing
updated: 2026-11-14
source: https://snclabs.github.io/ ; SNC 전용 설계 기준
visibility: public
wiki: false
---

# SNC 테스트 기준

업무 규칙과 데이터 불변 조건을 관측하는 테스트를 선택한다.

## 업무 시작

정상·경계·실패·권한·동시성 중 변경 위험과 직접 연결되는 사례를 고른다. 구현 문구만 비교하는 테스트를 피한다.

## 처리 기준

단위·통합·브라우저 검증을 목적에 맞게 선택한다. ESH 상태 전이, ERP 중복 기표·응답 유실, Desktop 전달 불명을 각각 검증한다.

## 확인과 기록

PASS·FAIL·BLOCKED·NOT_RUN을 구분하고 환경·대상 버전·시각·명령·근거를 함께 기록한다. 모의 서버 통과는 실제 ERP 또는 OpenViking 연동 통과가 아니다.
