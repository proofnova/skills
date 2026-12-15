---
id: snc-openviking-explicit-graph
title: 근거가 있는 관계 그래프
domain: openviking
updated: 2026-11-14
source: https://github.com/volcengine/OpenViking ; https://docs.openviking.ai/en/guides/01-configuration
visibility: public
wiki: true
related: openviking-integration, snc-openviking-snapshot-history
skills: snc-knowledge-update
workflows: 
tags: 지식 그래프,업무 그래프
---

# 근거가 있는 관계 그래프

단순 분야 지도보다 실제 문서·스킬·업무 관계가 필요하다.

## SNC 적용 기준

명시적인 frontmatter와 registry의 연결을 그래프로 만든다. 노드 ID·종류·출처·해시와 연결의 근거를 보존한다. 추론한 의미 관계를 사실로 위장하지 않는다.

## 확인과 근거

고아 연결·중복 ID·존재하지 않는 스킬을 검사하고 선택한 객체의 이웃과 근거를 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
