---
id: snc-desktop-focus-keyboard
title: 창에 바인딩한 키보드 입력
domain: common
updated: 2026-11-14
source: https://agent-browser.dev/desktop ; https://learn.microsoft.com/en-us/windows/win32/winauto/entry-uiauto-win32
visibility: public
wiki: true
related: snc-desktop-playbook, snc-desktop-stale-references
skills: snc-desktop-verify
workflows: snc-common
tags: 대상 식별,입력 검증
---

# 창에 바인딩한 키보드 입력

다른 앱으로 포커스가 이동한 뒤 붙여넣기가 전달된다.

## SNC 적용 기준

물리 입력이 필요한 경우 현재 대상 창과 포커스를 확인하고 그 창에 바인딩한다. 주소·파일·업무 값을 입력한 뒤 실제 값을 재확인한다.

## 확인과 근거

대상 창이 바뀐 상태에서는 입력하지 않고 올바른 창을 다시 식별하는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
