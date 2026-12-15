---
id: snc-openviking-snapshot-history
title: 업무 그래프의 시점별 스냅샷
domain: openviking
updated: 2026-11-14
source: https://github.com/volcengine/OpenViking ; https://docs.openviking.ai/en/guides/01-configuration
visibility: public
wiki: true
related: openviking-integration, snc-openviking-public-private
skills: snc-knowledge-recall
workflows: 
tags: 변경 이력,업무 그래프
---

# 업무 그래프의 시점별 스냅샷

업무 정의가 바뀌어도 과거 이력을 당시 구성으로 보고 싶다.

## SNC 적용 기준

업무 생성 때 단계·연결 스킬 ID·원문 해시·업무 정의를 복사해 보존한다. 매 변경 이벤트에 당시 업무 상태를 함께 남기고 요청문도 저장한 정의에서 만든다.

## 확인과 근거

현재 템플릿을 수정한 뒤 과거 revision의 그래프·상태·스킬이 바뀌지 않는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
