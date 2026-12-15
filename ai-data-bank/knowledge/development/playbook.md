---
id: snc-development-playbook
title: SNC 개발 기준
domain: development
updated: 2026-11-14
source: https://snclabs.github.io/ ; SNC 전용 설계 기준
visibility: public
wiki: false
---

# SNC 개발 기준

웹·ESH·기업 시스템 개발에서 요구사항, 화면, API, 데이터를 같은 완료 조건으로 연결한다.

## 업무 시작

대상 저장소와 역할을 확인하고 현재 동작·기대 동작·인수 조건을 정리한다. SNC 공개 사이트는 Vite와 Vanilla JS를 사용한다. 다른 고객 프로젝트의 스택은 저장소에서 별도로 확인한다.

## 처리 기준

요구 → 설계 → 구현 → 웹 경험 점검 → 인수. 로딩·빈 상태·오류·권한 거부를 화면과 서버 양쪽에서 다룬다.

## 확인과 기록

기능 검증 명령·결과·버전·미실행 항목을 남긴다. 배포와 push는 사용자 요청의 범위에 따른다.
