---
id: snc-projects-employees-guide
title: SNC 프로젝트·직원 구성과 대상 지정 지시 안내
domain: snc
updated: 2026-11-20
source: SNC scripts/organization-store.mjs;src/organization-model.mjs;web/organization.js
visibility: public
wiki: false
skills: snc-work-orchestration,snc-interpret-intent,snc-knowledge-recall,snc-delivery-verification
workflows: snc-development,snc-code,snc-testing,snc-esh,snc-erp
---

# SNC 프로젝트·직원 구성과 대상 지정 지시

프로젝트 → 직원 → 전문 업무 → 조각 스킬 순서로 연결한다. 프로젝트·직원은 실제 고용·성과·자율 실행 상태가 아닌 역할과 배정 구성이다. 배정한 업무의 필수 공통 단계·검토·수정·전달 계약은 기존 단일 소유자 구조를 유지한다.

## 구성과 지도

- 프로젝트는 등록된 직원만 배정한다. 배정별 담당 지시·인계 산출물·완료 기준을 입력한다.
- 직원은 등록된 전문 업무만 배정한다. 필수 공통 업무·개별 조각 스킬은 직접 배정하지 않는다.
- 단계 순서를 바꾸고 단계 안에서 순차·병렬을 선택한다. 병렬 단계의 모든 산출물·검증을 확인한 뒤 다음 단계로 인계한다.
- 2D 지도의 양끝에는 프로젝트 또는 직원 이름을 표시한다. 중앙은 ID별 한 객체이며 프로젝트 지도는 직원, 직원 지도는 업무 이니셜을 표시한다.
- 선택한 경로는 중앙에 강조하고 다른 경로는 흐리게 표시한다. 선택하지 않았을 때 중립 상태를 유지한다. 중간 객체는 호버 설명·클릭 고정·재클릭/Escape 해제를 지원한다.
- 편집 중 배정 대상 조회는 초안을 유지한다. 프로젝트에서 사용 중인 직원은 먼저 배정을 해제해야 삭제할 수 있다. 삭제는 다른 직원·업무·스킬·기존 이력을 지우지 않는다.

## SNC 기본 구성

기본 가상 담당은 요구 계획·개발·독립 테스트·코드/운영 검토·ESH·ERP·기술 근거 검토의 7개 역할이다. 기본 프로젝트는 제품 개발·독립 검증, ERP 연계 변경·대사, ESH 업무 개선·통제 검증의 3개다. 처음 기능을 설치할 때 생성하며 이후 이름·배정·삭제를 서버 재시작으로 덮어쓰거나 자동 재등록하지 않는다.

## 대상 지정 지시

화면 위 지시하기 또는 상세의 프로젝트에 지시/직원에 지시에서 대상과 원문을 준비한다. 다음과 같이 명시할 수도 있다.

```text
프로젝트 제품 개발·독립 검증: 현재 API를 개선하고 독립 테스트해줘
직원 도윤: 확정 범위만 구현하고 기존 기능을 유지해줘
업무 snc-testing: 현재 변경의 오류·회귀 경로를 검증해줘
```

정확한 ID 또는 등록 이름으로 찾는다. 없는 대상·중복 이름은 다른 직원이나 프로젝트로 대체하지 않는다. 일반적인 설명을 모두 대상 지정 명령으로 해석하지 않는다. 사용자 원문의 경로·조건·유지·금지 범위를 바꾸지 않는다.

저장한 지시에는 당시 조직·업무 revision, 대상 구성, 선행 배정, 담당 조건, 배정된 전문 업무 후보, 소스 해시가 포함된다. 현재 요청에 필요한 업무만 선택해 기존 업무 준비 화면으로 인계한다. 각 담당·하위 업무마다 새 실행기·권한·모델 예산을 만드는 기능이 아니다. 지시 준비만으로 실제 업무 완료·백그라운드 모델 실행을 기록하지 않는다.

작업 전에 시스템 분석을 안내하고 Graft 파일·심볼 지도, Graphify API·패키지·설정 자원과 Wiki 근거를 확인한다. 실제 업무 수행 결과는 기존 업무 기록과 증거 저장 절차를 사용한다.

무모델 CLI는 snc-skills 루트에서 실행하며 JSON 준비 결과만 출력한다. 사용자 문장을 셸 코드에 이어 붙이지 않고 인자로 전달한다. Node 구현은 Windows/Linux에서 동일하며 등록 데이터는 현재 체크아웃의 인접 ai-data-bank 또는 SNC_DATA_BANK를 사용한다.

```text
node scripts/command.mjs --type project --target snc-project-product --request "현재 범위의 API 개선과 독립 검증"
node scripts/command.mjs --type employee --target snc-staff-development --request "기존 기능을 보존하고 변경"
node scripts/command.mjs --prompt "업무 snc-testing: 오류·회귀를 확인해줘"
```

## 저장과 보존

원본은 ai-data-bank/runtime/organization.json이다. 같은 잠금·revision·원자적 저장과 저장 후 읽기 확인을 사용한다. 프로젝트·직원·구성 변경 이력·지시 준비 기록은 runtime/records/organization 아래에서 개별 조회와 전체 OpenViking 동기화에 포함된다. 과거 준비 당시의 대상·업무 스냅샷은 현재 구성 변경·삭제로 덮어쓰지 않는다.

runtime 기록은 비공개 범위이며 public inventory·Git에서 제외한다. 이 안내와 기술 Wiki는 공개 가능 범위다. 프로젝트·직원·개인 지시를 Wiki 기술 지식 지도에 섞지 않는다. 로컬 연결이 꺼져 있으면 저장·로컬 조회와 원격 동기화 확인을 구분한다.
