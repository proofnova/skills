# 보관 자료 · 현재 등록 업무 아님

Desktop Agent는 필수 공통 코어의 지원 스킬로 전환했다. 현행 기준은 registry/workflows.json과 knowledge/common/desktop-transition.md다.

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
