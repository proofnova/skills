---
id: snc-desktop
title: Desktop Agent 공통 스킬 전환 기록
domain: common
updated: 2026-11-14
source: SNC config/workflows.json ; config/catalog.json
visibility: public
wiki: false
related: snc-common-playbook
skills: snc-ui-input-routing,snc-desktop-scope,snc-desktop-observe,snc-desktop-interact,snc-desktop-verify,snc-desktop-recovery
workflows: snc-common
tags: 공통 코어,Desktop Agent,구성 변경
---

# Desktop Agent 공통 스킬 전환 기록

Desktop Agent는 현재 독립 업무로 등록하지 않는다. 5개 Desktop 지원 조각은 필수 공통 코어의 snc-ui-input-routing 아래에 연결한다. 현행 업무 등록 목록의 기준은 registry/workflows.json이며 전문 업무는 개발·코드·테스트·ESH·ERP 다섯 개다.

이 문서는 이전 독립 업무 자료의 URI를 공통 전환 기록으로 갱신한다. 아래 자료는 전환 전 참고 원본이며 현재 실행 구성으로 사용하지 않는다. 실제 업무·변경 이력의 저장된 스냅샷은 수정하지 않았다.

## 전환 전 참고 원본 · 현재 등록 아님

# Desktop Agent 업무

화면을 이해하고, 결과를 확인합니다.

## 업무 단계와 스킬

1. 대상·권한: snc-desktop-scope
2. 화면 관측: snc-desktop-observe
3. 앱 조작: snc-desktop-interact
4. 화면 결과 검증: snc-desktop-verify
5. UI 실패 복구: snc-desktop-recovery

## 원본 정의

```json
{
  "id": "snc-desktop",
  "domain": "desktop",
  "name": "Desktop Agent 업무",
  "subtitle": "Desktop Automation",
  "description": "화면을 이해하고, 결과를 확인합니다.",
  "inputs": [
    "업무 목표",
    "대상 저장소·시스템",
    "완료 조건"
  ],
  "acceptance": [
    "Desktop Agent 요청 범위에 맞는 결과와 근거가 연결됨",
    "검증한 항목과 미검증 항목이 구분됨",
    "업무 결과·참고 지식·남은 제약이 인계됨"
  ],
  "stages": [
    {
      "id": "scope",
      "name": "대상·권한",
      "skills": [
        "snc-desktop-scope"
      ]
    },
    {
      "id": "observe",
      "name": "화면 관측",
      "skills": [
        "snc-desktop-observe"
      ]
    },
    {
      "id": "interact",
      "name": "앱 조작",
      "skills": [
        "snc-desktop-interact"
      ]
    },
    {
      "id": "verify",
      "name": "화면 결과 검증",
      "skills": [
        "snc-desktop-verify"
      ]
    },
    {
      "id": "recovery",
      "name": "UI 실패 복구",
      "skills": [
        "snc-desktop-recovery"
      ]
    }
  ]
}
```
