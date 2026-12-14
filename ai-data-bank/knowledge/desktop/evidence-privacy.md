---
id: snc-desktop-evidence-privacy
title: Desktop 증거의 저장 범위
domain: common
updated: 2026-11-14
source: https://agent-browser.dev/desktop ; https://learn.microsoft.com/en-us/windows/win32/winauto/entry-uiauto-win32
visibility: public
wiki: true
related: snc-desktop-playbook, snc-desktop-render-review
skills: snc-desktop-interact
workflows: snc-common
tags: 테스트 격리,검증 근거
---

# Desktop 증거의 저장 범위

화면 캡처에 개인·고객 데이터가 포함될 수 있다.

## SNC 적용 기준

업무 원본과 캡처·접근성 트리·실행 기록은 ai-data-bank runtime에 보관한다. Git에 올릴 지식에는 필요한 범위의 정제된 요약만 둔다.

## 확인과 근거

공개 inventory에 runtime 파일이 포함되지 않는지, 로컬 OpenViking 전체 동기화에는 필요한 원본이 포함되는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
