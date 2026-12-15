---
id: snc-openviking-sync-recovery
title: 동기화 체크포인트와 오류 재개
domain: openviking
updated: 2026-11-14
source: https://github.com/volcengine/OpenViking ; https://docs.openviking.ai/en/guides/01-configuration
visibility: public
wiki: true
related: openviking-integration, snc-openviking-vectors-only
skills: snc-knowledge-recall
workflows: 
tags: 재처리,멱등성
---

# 동기화 체크포인트와 오류 재개

많은 자료를 업로드하다 일부에서 실패한다.

## SNC 적용 기준

완료 확인한 콘텐츠 해시와 대상 URI만 체크포인트에 기록한다. 대기·진행·실패를 보존하고 서버 재시작 후 미완료 항목을 다시 처리한다.

## 확인과 근거

실패 후 완료 항목을 건너뛰고 변경 항목만 갱신하는지 확인한다. 삭제 원본의 원격 잔존은 별도로 보고한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
