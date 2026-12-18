---
id: snc-engineering-methodology
title: SNC 방법론으로 프로젝트 수행하기
domain: methodology
updated: 2026-11-30
source: snc-handover-20261129.zip · SNC Engineering v0.9.0 · d686dbcbb2b522c9301aab21a8eea679763dd55c
visibility: public
wiki: true
tags: SNC 방법론, 요구사항 추적, 독립 검증, 승인 증적
workflows: snc-methodology, snc-methodology-spec, snc-methodology-design, snc-methodology-build, snc-methodology-review, snc-methodology-proof, snc-methodology-bugfix, snc-methodology-retro
skills: snc-engineering-start, snc-engineering-spec, snc-engineering-design, snc-engineering-harness, snc-engineering-build-loop, snc-engineering-review, snc-engineering-proof, snc-engineering-bugfix, snc-engineering-retro
---

# SNC 방법론으로 프로젝트 수행하기

SNC 방법론은 요구, 설계, 기능별 구현, 독립 검토, 승인 증적을 같은 개발 과제에서 이어가는 절차입니다. 한 사람이 전체 흐름을 관리하려면 업무 탭의 **SNC 방법론 · 개발 전체**를 준비합니다. 역할을 나눠 인계하려면 프로젝트 탭에서 **SNC 방법론 · 개발 과제**를 선택하고 지시를 한 번 준비합니다.

| 과정 | 배정과 산출물 |
| --- | --- |
| D1 요구사항 담당 | 목표와 변경 범위, REQ-ID·우선순위·EARS 명세, 정상·예외 수용 조건, 독립 범위 검토 → **G1** |
| D2~D3 설계 담당 | 대안 비교, 요구–기능 목록, 범위 밖 확인, 해당되는 경우 화면 시안 비교, 승인 설계 SHA-256 → **G3** |
| D3~D4 구현 담당 | 격리 픽스처, 스모크, 수정 전 실패, 최소 수정, 빠른 검사, 같은 트리 독립 확인 |
| D5 독립 리뷰 담당 | 대상 트리의 전체 회귀, 권한·환경별 경로, 결함과 미실행 기록 |
| D5 증적·승인 담당 | REQ → AC → 테스트 → 실행 결과 → 변경 리비전, 테스트·커버리지 증적, 구현자와 독립 검증자 → **G6** |

## 배정 업무를 진행하는 방법

1. 프로젝트 상세에서 **프로젝트에 지시**를 선택하고 원문과 적용 범위를 입력합니다.
2. 저장한 지시에서 해당 배정의 업무를 열고 준비합니다. 선행 배정이 완료되면 다음 배정의 에이전트 요청문에 완료 근거와 승인 입력 기록이 표시됩니다.
3. 업무 이력에서 실제 결과를 기록합니다. G1·G3·G6 단계는 승인 항목과 결과 근거를 채우고 승인자가 확인한 후 각각 `G1 승인`, `G3 승인`, `G6 승인`을 입력합니다.
4. 같은 업무나 프로젝트 지시에 저장한 G3 해시는 해당 G6에서 대조합니다. 별도로 준비한 증적 업무는 승인 설계서를 찾아 실제 파일의 해시를 대조한 근거를 첨부합니다. 입력 항목에는 접근 가능한 문서 경로나 증적 ID를 사용합니다.
5. 스테이징, UAT, 릴리스의 실행과 결과를 별도로 기록합니다. 결함 수정은 재현과 원인 검증으로, 회고는 실제 완료 기능 10건 단위와 100건 종합 평가로 진행합니다.

업무 이력의 프로젝트·직원·업무 선택에서 연결 경로를 확인할 수 있습니다. 승인 근거는 단계의 변경 이력과 업무 보고서에서도 확인할 수 있습니다.
