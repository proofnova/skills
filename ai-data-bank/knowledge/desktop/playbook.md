---
id: snc-desktop-playbook
title: SNC Desktop Agent 지식
domain: common
updated: 2026-11-14
source: https://snclabs.github.io/ ; SNC 전용 설계 기준
visibility: public
wiki: false
---

# SNC Desktop Agent 지식

데스크톱 앱의 현재 화면을 관측하고 요청된 동작 후 실제 결과를 검증한다. 특정 도구의 설치·세션 가용성을 별도로 확인한다.

## 업무 시작

전용 API·파일 도구로 목적을 직접 달성할 수 있으면 우선 사용한다. 화면이 필요한 경우 대상 앱·창·문서와 현재 세션을 고정한다.

## 처리 기준

관측 → 고유 대상 선택 → 허용 동작 → 재관측을 따른다. stale 참조는 새로 얻고 입력·키보드·붙여넣기를 대상 창에 바인딩한다. 전달 불명은 상태·이력을 조회한 뒤 재시도를 판단한다.

## 확인과 기록

저장·전송·삭제·기표를 구분한다. 입력 전달 성공을 처리 완료로 표시하지 않는다. UI 캡처·원본 트리·클립보드·고객 데이터는 공개 지식에서 제외한다.
