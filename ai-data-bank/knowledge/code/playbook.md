---
id: snc-code-playbook
title: SNC 코드 변경 기준
domain: code
updated: 2026-11-14
source: https://snclabs.github.io/ ; SNC 전용 설계 기준
visibility: public
wiki: false
---

# SNC 코드 변경 기준

원인과 영향 경로를 확인하고 작은 변경으로 검토 가능한 결과를 만든다.

## 업무 시작

실제 화면·요청·핸들러·서비스·저장소 호출을 연결한다. 파일·심볼·행 번호를 원인 근거로 남긴다.

## 처리 기준

API 계약의 필수값·nullable·날짜·통화 정밀도와 오류 형식을 맞춘다. 동시 수정과 중복 요청은 서버에서 처리한다.

## 확인과 기록

리뷰에는 재현 입력, 영향, 수정 위치를 적는다. 검증되지 않은 추정을 결함 사실로 확정하지 않는다.
