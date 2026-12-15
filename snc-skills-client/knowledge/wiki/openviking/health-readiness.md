---
id: snc-openviking-health-readiness
title: 서버 설치·생존·준비·조회 구분
domain: openviking
updated: 2026-11-14
source: https://github.com/volcengine/OpenViking ; https://docs.openviking.ai/en/guides/01-configuration
visibility: public
wiki: true
related: openviking-integration, snc-openviking-sync-recovery
skills: snc-knowledge-update
workflows: 
tags: 결과 확인,OpenViking
---

# 서버 설치·생존·준비·조회 구분

화면에서 연결됨을 표시할 근거가 필요하다.

## SNC 적용 기준

설치 버전, 프로세스, /health, /ready, 테넌트 접근과 실제 자료 읽기·검색을 구분해 기록한다. 생존 응답만으로 모든 자료의 색인 완료를 선언하지 않는다.

## 확인과 근거

최근 확인 시각과 상태를 표시하고 서버 중단 때 오래된 성공 표시를 계속 사용하지 않는다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
