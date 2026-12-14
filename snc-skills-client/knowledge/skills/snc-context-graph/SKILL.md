---
name: snc-context-graph
description: "SNC 시스템 분석과 관계 조회 시 Wiki·Graphify·Graft를 근거 종류에 따라 분리한다."
---

# 스킬·지식·코드 관계

SNC 시스템 분석과 관계 조회 시 Wiki·Graphify·Graft를 근거 종류에 따라 분리한다.

## 입력

- 현재 질문·작업 범위
- Wiki/Graphify/Graft 지도 버전
- 관계의 실제 출처

## 수행

1. 작업 전 분석 필요와 범위를 사용자에게 안내한다
2. 기술 지식은 Wiki, 자원은 Graphify, 파일·심볼은 Graft에서 조회한다
3. 선택 객체의 직접 관계와 확인된 경로를 질문 범위로 좁힌다
4. 관계 근거·분석 시점·추정 한계를 기록한다

## 산출물과 인계

- 선택한 관계·근거·지도 revision
- 미분석·오래된 경계·추가 확인

다음 검토·인계 조각: [snc-work-orchestration](../snc-work-orchestration/SKILL.md).

## 통과 기준

- 정적 추출과 실제 호출 관측을 혼동하지 않는다
- 세 지도를 하나의 근거 집합으로 섞지 않는다

## 실패·재개

지도나 엔진이 없으면 원문 기반 분석을 진행하며 분석 미실행과 필요한 실행 경로를 안내한다.

## 점검 사례

API 리소스가 Graphify에 있어도 실제로 그 함수가 호출됐다는 증거는 Graft 소스 참조나 실행 관측으로 따로 확인한다.

## 분석 실행

작업 전에 사용자에게 분석 필요와 대상을 안내한다. 데이터 뱅크에서 Windows는 `python scripts/analyze.py --root <대상> --project SNC`, Linux는 `python3`로 같은 명령을 실행한다. SNC 정적 추출의 분석 ID·revision·제외 범위를 기록한다. 외부 엔진이나 런타임 호출을 실행한 것으로 표시하지 않는다.
