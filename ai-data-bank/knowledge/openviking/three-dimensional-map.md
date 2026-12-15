---
id: snc-openviking-three-dimensional-map
title: SNC 지도와 선택 관계 강조
domain: openviking
updated: 2026-11-14
source: https://github.com/volcengine/OpenViking ; https://docs.openviking.ai/en/guides/01-configuration
visibility: public
wiki: false
related: openviking-integration, snc-openviking-backup-portability
skills: snc-knowledge-update
workflows: 
tags: 지식 그래프,업무 그래프
---

# SNC 지도와 선택 관계 강조

업무는 2D 이니셜 객체 지도로 읽고 지식 객체는 3D 공간에서 탐색한다.

## SNC 적용 기준

업무·이력 지도는 양쪽 업무 시작·끝과 원형 이니셜 스킬 객체·곡선 연결선의 2D 지도다. 전체 스킬을 유지하며 선택 업무 경로를 중앙에 강조한다. 업무 객체만 선택할 수 있다. 중간 스킬은 호버 설명과 클릭 고정·재클릭 해제만 제공하며 선택 업무와 지도 시점을 바꾸지 않는다. 지식 지도는 3D 이니셜 객체로 표시하고 선택 객체·양방향 직접 연결 객체·연결선만 강조하며 나머지는 연하게 표시한다.

## 확인과 근거

업무·이력 지도에 3D 캔버스가 없음을 확인한다. 지식 지도에서 클릭·목록 선택·이웃 선택·선택 해제와 지도·상세·안내 복원이 일치하는지 검증한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.

중앙의 스킬·업무는 ID마다 한 객체만 표시한다. 양끝 업무 시작·끝은 예외이며, 선택 업무의 관련 객체를 중앙 가로줄과 화면 중심에 배치한다. 반복 실행은 원본 파이프라인·스냅샷에 그대로 보존하고 지도 표시만 하나로 합친다.
