---
id: snc-desktop-stale-references
title: 오래된 UI 참조와 재관측
domain: common
updated: 2026-11-14
source: https://agent-browser.dev/desktop ; https://learn.microsoft.com/en-us/windows/win32/winauto/entry-uiauto-win32
visibility: public
wiki: true
related: snc-desktop-playbook, snc-desktop-semantic-actions
skills: snc-desktop-interact
workflows: snc-common
tags: 현재 관측,오류 복구
---

# 오래된 UI 참조와 재관측

화면 갱신 후 같은 참조로 조작하다 실패한다.

## SNC 적용 기준

대상 트리를 다시 관측해 현재 문서와 고유 대상을 확인한다. 같은 실패 입력을 반복하며 상태를 추정하지 않는다.

## 확인과 근거

새 스냅샷에서 대상이 존재하는지, 이름·역할·창이 같은지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
