# SNC 방법론 · 개발 전체

D1~D5 개발을 하나의 업무에서 관리할 때 사용합니다.

## 업무 단계와 스킬

1. 공통 · 목표·범위·금지사항·완료 기준: snc-interpret-intent, snc-intent-scope-guard, snc-specify-work, snc-ui-input-routing, snc-desktop-scope, snc-desktop-observe, snc-desktop-interact, snc-desktop-verify, snc-desktop-recovery
2. 공통 · 상태·세션·기억·Wiki·캐시: snc-memory-session, snc-knowledge-recall, snc-knowledge-update, snc-memory-curation, snc-knowledge-wiki, snc-semantic-cache
3. 공통 · 관계 그래프·코드 구조·요청 압축: snc-context-graph, snc-code-relations, snc-context-headroom, snc-request-control
4. 공통 · 실행 계획·진행 상태·감시: snc-work-orchestration, snc-requirement-context, snc-execution-adapter, snc-task-observer
5. 목표·변경 범위 합의: snc-engineering-start
6. 요구사항 명세·G1 승인: snc-engineering-spec
7. 설계 비교·G3 승인: snc-engineering-design
8. 검증 환경·하네스 준비: snc-engineering-harness
9. 기능별 구현·독립 재검증: snc-engineering-build-loop
10. 전체 회귀·독립 리뷰: snc-engineering-review
11. 검증 증적·G6 승인: snc-engineering-proof
12. 공통 · 요구 일치·아이디어·지시의 양면 검토: snc-positive-review, snc-negative-review
13. 공통 · 필요한 수정과 재검증: snc-repair-iteration
14. 공통 · 근거·산출물·상태·세션·이력 종료: snc-evidence-quality, snc-browser-e2e, snc-delivery-verification, snc-delivery-proof

## 원본 정의

```json
{
  "id": "snc-methodology",
  "domain": "methodology",
  "name": "SNC 방법론 · 개발 전체",
  "subtitle": "SNC Engineering Delivery",
  "description": "D1~D5 개발을 하나의 업무에서 관리할 때 사용합니다.",
  "inputs": [
    "사용자 요청과 현재 시스템",
    "작업 폴더·기준 리비전 및 관련 이력"
  ],
  "acceptance": [
    "요구·검사·리비전과 검토 결과가 같은 변경을 가리킨다",
    "구현자와 검증자를 구분하고 Critical·High 미해결 0건을 확인한다",
    "UI 차이는 동일·의도한 차이·결함으로 구분한다",
    "실패·미실행 수용 조건과 결함으로 판정한 화면 차이가 0건이다"
  ],
  "stages": [
    {
      "id": "common:scope",
      "name": "공통 · 목표·범위·금지사항·완료 기준",
      "label": "목표·범위·금지사항·완료 기준",
      "mode": "sequential",
      "dependsOn": [],
      "tasks": [
        {
          "id": "scope-1",
          "pieceId": "snc-interpret-intent",
          "label": "원문과 최신 정정 이해"
        },
        {
          "id": "scope-2",
          "pieceId": "snc-intent-scope-guard",
          "label": "현재 대상·범위·금지사항"
        },
        {
          "id": "scope-3",
          "pieceId": "snc-specify-work",
          "label": "요구·산출물·완료 기준"
        },
        {
          "id": "scope-4",
          "pieceId": "snc-ui-input-routing",
          "label": "상황별 화면 입력 선택",
          "supportSkills": [
            "snc-desktop-scope",
            "snc-desktop-observe",
            "snc-desktop-interact",
            "snc-desktop-verify",
            "snc-desktop-recovery"
          ]
        }
      ],
      "skills": [
        "snc-interpret-intent",
        "snc-intent-scope-guard",
        "snc-specify-work",
        "snc-ui-input-routing",
        "snc-desktop-scope",
        "snc-desktop-observe",
        "snc-desktop-interact",
        "snc-desktop-verify",
        "snc-desktop-recovery"
      ],
      "contract": {
        "inputs": [
          "현재 요청",
          "정정",
          "대상"
        ],
        "outputs": [
          "목표",
          "범위",
          "금지",
          "완료 조건",
          "입력 경로"
        ],
        "checks": [
          "현재 요청의 권한과 대상이 일치한다"
        ],
        "handoffStageId": "common:recall",
        "sourceHandoffStageId": "recall",
        "handoffStageName": "공통 · 상태·세션·기억·Wiki·캐시"
      },
      "sourceWorkflowId": "snc-common",
      "sourceStageId": "scope",
      "instanceId": null,
      "phase": "common"
    },
    {
      "id": "common:recall",
      "name": "공통 · 상태·세션·기억·Wiki·캐시",
      "label": "상태·세션·기억·Wiki·캐시",
      "mode": "sequential",
      "dependsOn": [
        "scope"
      ],
      "tasks": [
        {
          "id": "recall-1",
          "pieceId": "snc-memory-session",
          "label": "작업 상태·세션 기억",
          "supportSkills": [
            "snc-knowledge-recall",
            "snc-knowledge-update"
          ]
        },
        {
          "id": "recall-2",
          "pieceId": "snc-memory-curation",
          "label": "현재 작업의 기억 선별"
        },
        {
          "id": "recall-3",
          "pieceId": "snc-knowledge-wiki",
          "label": "용어·절차·검증 지식"
        },
        {
          "id": "recall-4",
          "pieceId": "snc-semantic-cache",
          "label": "캐시 적합성과 무효화"
        }
      ],
      "skills": [
        "snc-memory-session",
        "snc-knowledge-recall",
        "snc-knowledge-update",
        "snc-memory-curation",
        "snc-knowledge-wiki",
        "snc-semantic-cache"
      ],
      "contract": {
        "inputs": [
          "작업 ID",
          "지식 질문",
          "기준 버전"
        ],
        "outputs": [
          "현재 상태",
          "채택 기억",
          "Wiki/원문",
          "캐시 판단"
        ],
        "checks": [
          "출처·현재 버전·공개 범위를 확인한다"
        ],
        "handoffStageId": "common:context",
        "sourceHandoffStageId": "context",
        "handoffStageName": "공통 · 관계 그래프·코드 구조·요청 압축"
      },
      "sourceWorkflowId": "snc-common",
      "sourceStageId": "recall",
      "instanceId": null,
      "phase": "common"
    },
    {
      "id": "common:context",
      "name": "공통 · 관계 그래프·코드 구조·요청 압축",
      "label": "관계 그래프·코드 구조·요청 압축",
      "mode": "sequential",
      "dependsOn": [
        "recall"
      ],
      "tasks": [
        {
          "id": "context-1",
          "pieceId": "snc-context-graph",
          "label": "스킬·지식·코드 관계"
        },
        {
          "id": "context-2",
          "pieceId": "snc-code-relations",
          "label": "파일·심볼·호출 관계"
        },
        {
          "id": "context-3",
          "pieceId": "snc-context-headroom",
          "label": "지시를 보존한 요청 압축"
        },
        {
          "id": "context-4",
          "pieceId": "snc-request-control",
          "label": "모델 요청 예산·한도"
        }
      ],
      "skills": [
        "snc-context-graph",
        "snc-code-relations",
        "snc-context-headroom",
        "snc-request-control"
      ],
      "contract": {
        "inputs": [
          "요구",
          "파일/자원 관계",
          "실제 도구 한도"
        ],
        "outputs": [
          "지도/코드 근거",
          "압축 문맥",
          "요청 제어 상태"
        ],
        "checks": [
          "분석 안내와 근거 종류 분리가 유지된다"
        ],
        "handoffStageId": "common:plan",
        "sourceHandoffStageId": "plan",
        "handoffStageName": "공통 · 실행 계획·진행 상태·감시"
      },
      "sourceWorkflowId": "snc-common",
      "sourceStageId": "context",
      "instanceId": null,
      "phase": "common"
    },
    {
      "id": "common:plan",
      "name": "공통 · 실행 계획·진행 상태·감시",
      "label": "실행 계획·진행 상태·감시",
      "mode": "sequential",
      "dependsOn": [
        "context"
      ],
      "tasks": [
        {
          "id": "plan-1",
          "pieceId": "snc-work-orchestration",
          "label": "의존 관계와 실행 계획"
        },
        {
          "id": "plan-2",
          "pieceId": "snc-requirement-context",
          "label": "요구와 프로젝트 문맥 연결"
        },
        {
          "id": "plan-3",
          "pieceId": "snc-execution-adapter",
          "label": "기존 실행기와 결과 연결"
        },
        {
          "id": "plan-4",
          "pieceId": "snc-task-observer",
          "label": "계획 대비 진행·실패 관찰"
        }
      ],
      "skills": [
        "snc-work-orchestration",
        "snc-requirement-context",
        "snc-execution-adapter",
        "snc-task-observer"
      ],
      "contract": {
        "inputs": [
          "현재 명세",
          "단계 입출력",
          "실제 실행기"
        ],
        "outputs": [
          "의존 계획",
          "요구 연결",
          "실행/관측 계약"
        ],
        "checks": [
          "공통 단일 소유자와 하위 업무 인스턴스를 보존한다"
        ],
        "handoffStageId": "start",
        "sourceHandoffStageId": "review",
        "handoffStageName": "목표·변경 범위 합의"
      },
      "sourceWorkflowId": "snc-common",
      "sourceStageId": "plan",
      "instanceId": null,
      "phase": "common"
    },
    {
      "id": "start",
      "name": "목표·변경 범위 합의",
      "skills": [
        "snc-engineering-start"
      ],
      "mode": "sequential",
      "dependsOn": [],
      "contract": {
        "inputs": [
          "사용자 요청과 현재 시스템",
          "작업 폴더·기준 리비전 및 관련 이력"
        ],
        "outputs": [
          "목표·대상 사용자·실행 환경",
          "포함·제외 범위와 보존 조건",
          "질문 및 위험 목록"
        ],
        "checks": [
          "가정·미확인 정보·합의 사항을 구분한다",
          "현재 동작과 보존할 항목을 남긴다"
        ],
        "handoffStageId": "spec",
        "sourceHandoffStageId": "spec",
        "handoffStageName": "요구사항 명세·G1 승인"
      },
      "sourceWorkflowId": "snc-methodology",
      "sourceStageId": "start",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "spec",
      "name": "요구사항 명세·G1 승인",
      "skills": [
        "snc-engineering-spec"
      ],
      "mode": "sequential",
      "dependsOn": [
        "start"
      ],
      "contract": {
        "inputs": [
          "합의된 목표·범위와 미결 질문",
          "현행 동작·대상 사용자·위험"
        ],
        "outputs": [
          "REQ-ID·P1~P3·EARS 명세",
          "정상·필수 예외 수용 조건",
          "독립 범위 검토와 G1 승인 기록"
        ],
        "checks": [
          "각 요구를 검증 가능한 조건에 연결한다",
          "대상 밖 가정과 미해결 위험을 확인한다",
          "독립 범위 검토와 명시 승인으로 G1을 통과한다"
        ],
        "handoffStageId": "design",
        "sourceHandoffStageId": "design",
        "handoffStageName": "설계 비교·G3 승인"
      },
      "gate": {
        "code": "G1",
        "fields": [
          {
            "id": "requirements",
            "label": "요구사항·수용 조건 명세",
            "type": "reference"
          },
          {
            "id": "scopeReview",
            "label": "독립 범위 검토 근거",
            "type": "reference"
          },
          {
            "id": "approver",
            "label": "승인자",
            "type": "reference"
          },
          {
            "id": "approval",
            "label": "G1 승인 문구",
            "type": "approval"
          }
        ]
      },
      "sourceWorkflowId": "snc-methodology",
      "sourceStageId": "spec",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "design",
      "name": "설계 비교·G3 승인",
      "skills": [
        "snc-engineering-design"
      ],
      "mode": "sequential",
      "dependsOn": [
        "spec"
      ],
      "contract": {
        "inputs": [
          "G1 승인 명세와 요구·수용 조건 ID",
          "기존 구성·화면 및 기술 제약"
        ],
        "outputs": [
          "설계서와 요구↔기능 목록",
          "대안 비교 및 범위 밖 질문 5건",
          "G3 승인과 승인본 SHA-256"
        ],
        "checks": [
          "대안별 비용·위험·적용 조건과 선택 근거를 기록한다",
          "기능 목록에서 각 요구를 추적하고 독립 범위 검사를 완료한다",
          "UI가 포함되면 4가지 시안을 실제 사용 흐름과 비교한다"
        ],
        "handoffStageId": "harness",
        "sourceHandoffStageId": "harness",
        "handoffStageName": "검증 환경·하네스 준비"
      },
      "gate": {
        "code": "G3",
        "fields": [
          {
            "id": "design",
            "label": "승인 설계서",
            "type": "reference"
          },
          {
            "id": "featureList",
            "label": "요구–기능 목록",
            "type": "reference"
          },
          {
            "id": "scopeReview",
            "label": "독립 명세 검토 근거",
            "type": "reference"
          },
          {
            "id": "designSha256",
            "label": "승인 설계 SHA-256",
            "type": "sha256"
          },
          {
            "id": "approver",
            "label": "승인자",
            "type": "reference"
          },
          {
            "id": "approval",
            "label": "G3 승인 문구",
            "type": "approval"
          }
        ]
      },
      "sourceWorkflowId": "snc-methodology",
      "sourceStageId": "design",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "harness",
      "name": "검증 환경·하네스 준비",
      "skills": [
        "snc-engineering-harness"
      ],
      "mode": "sequential",
      "dependsOn": [
        "design"
      ],
      "contract": {
        "inputs": [
          "G3 승인 설계·기능 목록과 대상 리비전",
          "실행 환경·기존 검사·테스트 데이터 제약"
        ],
        "outputs": [
          "스모크·빠른 검사·전체 검사 진입점",
          "빈 DB·시드 DB 등 격리 픽스처",
          "재현 절차·결과 보관 위치"
        ],
        "checks": [
          "초기 스모크와 빠른 검사 및 전체 검사 방법을 구분한다",
          "각 검사에 픽스처·실행 명령·기대 결과를 연결한다",
          "격리 데이터로 실패를 반복해 재현할 수 있다"
        ],
        "handoffStageId": "build-loop",
        "sourceHandoffStageId": "build-loop",
        "handoffStageName": "기능별 구현·독립 재검증"
      },
      "sourceWorkflowId": "snc-methodology",
      "sourceStageId": "harness",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "build-loop",
      "name": "기능별 구현·독립 재검증",
      "skills": [
        "snc-engineering-build-loop"
      ],
      "mode": "sequential",
      "dependsOn": [
        "harness"
      ],
      "contract": {
        "inputs": [
          "승인 설계·기능 ID와 동작 가능한 하네스",
          "기준 트리·대상 변경 범위"
        ],
        "outputs": [
          "스모크·변경 전 실패·최소 수정·빠른 검사 결과",
          "같은 변경 트리의 독립 확인 기록",
          "기능별 완료·보류 상태"
        ],
        "checks": [
          "수정 전 실패가 해당 AC의 실제 위반을 보여 준다",
          "수정 후 같은 사례와 관련 회귀를 다시 실행한다",
          "독립 확인과 구현 결과의 리비전 및 트리 식별자가 일치한다"
        ],
        "handoffStageId": "review",
        "sourceHandoffStageId": "review",
        "handoffStageName": "전체 회귀·독립 리뷰"
      },
      "sourceWorkflowId": "snc-methodology",
      "sourceStageId": "build-loop",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "review",
      "name": "전체 회귀·독립 리뷰",
      "skills": [
        "snc-engineering-review"
      ],
      "mode": "sequential",
      "dependsOn": [
        "build-loop"
      ],
      "contract": {
        "inputs": [
          "구현·실패 재현·빠른 검사 기록",
          "동일 트리 식별자와 승인된 설계"
        ],
        "outputs": [
          "전체 회귀·역할별 경로 검사 결과",
          "독립 검토자·결함 심각도·미실행 기록"
        ],
        "checks": [
          "독립 검토자가 동일 트리의 실제 근거를 확인했다",
          "미해결 Critical·High 결함이 0건이다",
          "미실행을 통과로 포함하지 않는다"
        ],
        "handoffStageId": "proof",
        "sourceHandoffStageId": "proof",
        "handoffStageName": "검증 증적·G6 승인"
      },
      "sourceWorkflowId": "snc-methodology",
      "sourceStageId": "review",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "proof",
      "name": "검증 증적·G6 승인",
      "skills": [
        "snc-engineering-proof"
      ],
      "mode": "sequential",
      "dependsOn": [
        "review"
      ],
      "contract": {
        "inputs": [
          "독립 전체 검토 결과와 승인된 설계",
          "같은 트리의 검사 결과·변경 식별자"
        ],
        "outputs": [
          "REQ→AC→테스트→실행 결과→변경 리비전 추적표",
          "테스트·커버리지 근거와 승인 설계 해시",
          "독립 검증자와 G6 승인 기록"
        ],
        "checks": [
          "요구·검사·리비전과 검토 결과가 같은 변경을 가리킨다",
          "구현자와 검증자를 구분하고 Critical·High 미해결 0건을 확인한다",
          "UI 차이는 동일·의도한 차이·결함으로 구분한다",
          "실패·미실행 수용 조건과 결함으로 판정한 화면 차이가 0건이다"
        ],
        "handoffStageId": "common:review",
        "sourceHandoffStageId": null,
        "handoffStageName": "공통 · 요구 일치·아이디어·지시의 양면 검토"
      },
      "gate": {
        "code": "G6",
        "fields": [
          {
            "id": "traceability",
            "label": "요구–검사–결과 추적표",
            "type": "reference"
          },
          {
            "id": "revision",
            "label": "검증한 변경 리비전",
            "type": "reference"
          },
          {
            "id": "results",
            "label": "독립 전체 검사·커버리지 근거",
            "type": "reference"
          },
          {
            "id": "testSha256",
            "label": "전체 테스트 결과 SHA-256",
            "type": "sha256"
          },
          {
            "id": "coverageSha256",
            "label": "커버리지 SHA-256",
            "type": "sha256"
          },
          {
            "id": "pendingAcceptance",
            "label": "실패·미실행 수용 조건 건수",
            "type": "zero"
          },
          {
            "id": "openDesignDefects",
            "label": "미해결 화면 설계 차이 건수 (UI 미대상은 0)",
            "type": "zero"
          },
          {
            "id": "designSha256",
            "label": "승인 설계 SHA-256",
            "type": "sha256"
          },
          {
            "id": "implementer",
            "label": "구현자",
            "type": "reference"
          },
          {
            "id": "verifier",
            "label": "독립 검증자",
            "type": "reference"
          },
          {
            "id": "openCriticalHigh",
            "label": "미해결 Critical·High 건수",
            "type": "zero"
          },
          {
            "id": "approver",
            "label": "승인자",
            "type": "reference"
          },
          {
            "id": "approval",
            "label": "G6 승인 문구",
            "type": "approval"
          }
        ]
      },
      "sourceWorkflowId": "snc-methodology",
      "sourceStageId": "proof",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "common:review",
      "name": "공통 · 요구 일치·아이디어·지시의 양면 검토",
      "label": "요구 일치·아이디어·지시의 양면 검토",
      "mode": "sequential",
      "dependsOn": [
        "plan"
      ],
      "tasks": [
        {
          "id": "review-1",
          "pieceId": "snc-positive-review",
          "label": "충족한 요구와 장점 검토"
        },
        {
          "id": "review-2",
          "pieceId": "snc-negative-review",
          "label": "누락·반례·범위 이탈 검토"
        }
      ],
      "skills": [
        "snc-positive-review",
        "snc-negative-review"
      ],
      "contract": {
        "inputs": [
          "현재 산출물",
          "요구별 증거"
        ],
        "outputs": [
          "세 관점의 긍정/부정 검토",
          "수정 목록"
        ],
        "checks": [
          "장점과 누락·반례를 같은 요구 버전에서 검토한다"
        ],
        "handoffStageId": "common:repair",
        "sourceHandoffStageId": "repair",
        "handoffStageName": "공통 · 필요한 수정과 재검증"
      },
      "sourceWorkflowId": "snc-common",
      "sourceStageId": "review",
      "instanceId": null,
      "phase": "common"
    },
    {
      "id": "common:repair",
      "name": "공통 · 필요한 수정과 재검증",
      "label": "필요한 수정과 재검증",
      "mode": "sequential",
      "dependsOn": [
        "review"
      ],
      "tasks": [
        {
          "id": "repair-1",
          "pieceId": "snc-repair-iteration",
          "label": "실패 수정과 재검증"
        }
      ],
      "skills": [
        "snc-repair-iteration"
      ],
      "contract": {
        "inputs": [
          "확인된 실패",
          "재현",
          "영향 범위"
        ],
        "outputs": [
          "원인 수정",
          "원래 반례 재검증",
          "남은 상태"
        ],
        "checks": [
          "실패를 숨기거나 검증 제거로 통과시키지 않는다"
        ],
        "handoffStageId": "common:verify",
        "sourceHandoffStageId": "verify",
        "handoffStageName": "공통 · 근거·산출물·상태·세션·이력 종료"
      },
      "sourceWorkflowId": "snc-common",
      "sourceStageId": "repair",
      "instanceId": null,
      "phase": "common"
    },
    {
      "id": "common:verify",
      "name": "공통 · 근거·산출물·상태·세션·이력 종료",
      "label": "근거·산출물·상태·세션·이력 종료",
      "mode": "sequential",
      "dependsOn": [
        "repair"
      ],
      "tasks": [
        {
          "id": "verify-1",
          "pieceId": "snc-evidence-quality",
          "label": "주장과 실제 근거 확인"
        },
        {
          "id": "verify-2",
          "pieceId": "snc-delivery-verification",
          "label": "산출물과 전달 조건 검증"
        },
        {
          "id": "verify-3",
          "pieceId": "snc-delivery-proof",
          "label": "요구별 완료·미완료와 종료"
        }
      ],
      "skills": [
        "snc-evidence-quality",
        "snc-browser-e2e",
        "snc-delivery-verification",
        "snc-delivery-proof"
      ],
      "contract": {
        "inputs": [
          "최종 요구",
          "산출물",
          "전달 경로"
        ],
        "outputs": [
          "증거 적합성",
          "실제 열기/전달",
          "종료/재개 판정"
        ],
        "checks": [
          "필수 항목 미완료를 전체 완료로 표시하지 않는다"
        ],
        "handoffStageId": null,
        "sourceHandoffStageId": null,
        "handoffStageName": null
      },
      "sourceWorkflowId": "snc-common",
      "sourceStageId": "verify",
      "instanceId": null,
      "phase": "common"
    }
  ],
  "requiredWorkflowId": "snc-common",
  "pipelines": [],
  "contentVersion": 1,
  "applicability": "D1~D5 개발을 하나의 업무에서 관리할 때 사용합니다.",
  "composition": {
    "definitionRevision": 6,
    "commonWorkflowId": "snc-common",
    "coreExecution": "SINGLE_OWNER_WITH_RECURRING_EVENTS",
    "coreEvents": {
      "BEFORE_MODEL_REQUEST": [
        "snc-context-headroom",
        "snc-request-control"
      ],
      "STATE_CHANGED": [
        "snc-task-observer",
        "snc-memory-session"
      ],
      "REQUIREMENTS_CHANGED": [
        "snc-intent-scope-guard",
        "snc-specify-work",
        "snc-semantic-cache"
      ],
      "RESULT_SUBMITTED": [
        "snc-positive-review",
        "snc-negative-review",
        "snc-evidence-quality"
      ],
      "ARTIFACT_CHANGED": [
        "snc-positive-review",
        "snc-negative-review",
        "snc-evidence-quality"
      ]
    },
    "reviewContract": [
      {
        "id": "requirements",
        "label": "요구사항을 올바르게 분석·이해했는가",
        "requiredReviews": [
          "positive",
          "negative"
        ]
      },
      {
        "id": "idea",
        "label": "아이디어가 근거·실현 가능성·위험 측면에서 타당한가",
        "requiredReviews": [
          "positive",
          "negative"
        ]
      },
      {
        "id": "routing",
        "label": "요구사항에 맞는 업무·스킬·지시인가",
        "requiredReviews": [
          "positive",
          "negative"
        ]
      }
    ],
    "execution": "NOT_STARTED",
    "pipelines": [],
    "definitions": [
      {
        "id": "snc-common",
        "domain": "common",
        "name": "필수 공통 업무",
        "subtitle": "SNC Common Work Harness",
        "required": true,
        "description": "목표·범위·기억·관계 문맥·계획을 한 공통 소유자에서 관리하고, 결과 검토·보완·증거·전달 확인으로 종료합니다. Desktop Agent는 공통 화면 입력 역량으로 사용합니다.",
        "inputs": [
          "현재 업무 목표·범위·요구 버전",
          "실제 대상·역할·데이터/문서 기준",
          "사용 가능한 도구·시험 환경·관측 가능한 완료 조건"
        ],
        "acceptance": [
          "현재 요청과 정정, 목표·계획·범위·금지사항·완료 기준을 같은 작업 식별자와 버전에 연결한다",
          "확정된 입력·기억·출처를 필요한 범위만 재사용하고 조건 변경 시 관련 캐시와 검증을 무효화한다",
          "모델 호출 전 캐시·문맥 압축·예산을 확인하며 실제 연결이 없는 기능은 미실행으로 남긴다",
          "단일 코어 소유자를 공유하되 각 LLM 요청 전 문맥·한도 검사, 상태 전이 저장, 결과 제출·수정 후 검토를 반복하며 하위 업무의 범위·기준을 보존한다",
          "검증 근거와 현재 상태를 대조해 종료·보류를 결정하고 기존 세션·이력 소유자로 저장한다"
        ],
        "pipelines": [],
        "lifecycle": {
          "beforeWork": [
            "scope",
            "recall",
            "context",
            "plan"
          ],
          "afterWork": [
            "review",
            "repair",
            "verify"
          ]
        },
        "stages": [
          {
            "id": "scope",
            "name": "목표·범위·금지사항·완료 기준",
            "label": "목표·범위·금지사항·완료 기준",
            "mode": "sequential",
            "dependsOn": [],
            "tasks": [
              {
                "id": "scope-1",
                "pieceId": "snc-interpret-intent",
                "label": "원문과 최신 정정 이해"
              },
              {
                "id": "scope-2",
                "pieceId": "snc-intent-scope-guard",
                "label": "현재 대상·범위·금지사항"
              },
              {
                "id": "scope-3",
                "pieceId": "snc-specify-work",
                "label": "요구·산출물·완료 기준"
              },
              {
                "id": "scope-4",
                "pieceId": "snc-ui-input-routing",
                "label": "상황별 화면 입력 선택",
                "supportSkills": [
                  "snc-desktop-scope",
                  "snc-desktop-observe",
                  "snc-desktop-interact",
                  "snc-desktop-verify",
                  "snc-desktop-recovery"
                ]
              }
            ],
            "skills": [
              "snc-interpret-intent",
              "snc-intent-scope-guard",
              "snc-specify-work",
              "snc-ui-input-routing",
              "snc-desktop-scope",
              "snc-desktop-observe",
              "snc-desktop-interact",
              "snc-desktop-verify",
              "snc-desktop-recovery"
            ],
            "contract": {
              "inputs": [
                "현재 요청",
                "정정",
                "대상"
              ],
              "outputs": [
                "목표",
                "범위",
                "금지",
                "완료 조건",
                "입력 경로"
              ],
              "checks": [
                "현재 요청의 권한과 대상이 일치한다"
              ],
              "handoffStageId": "recall"
            }
          },
          {
            "id": "recall",
            "name": "상태·세션·기억·Wiki·캐시",
            "label": "상태·세션·기억·Wiki·캐시",
            "mode": "sequential",
            "dependsOn": [
              "scope"
            ],
            "tasks": [
              {
                "id": "recall-1",
                "pieceId": "snc-memory-session",
                "label": "작업 상태·세션 기억",
                "supportSkills": [
                  "snc-knowledge-recall",
                  "snc-knowledge-update"
                ]
              },
              {
                "id": "recall-2",
                "pieceId": "snc-memory-curation",
                "label": "현재 작업의 기억 선별"
              },
              {
                "id": "recall-3",
                "pieceId": "snc-knowledge-wiki",
                "label": "용어·절차·검증 지식"
              },
              {
                "id": "recall-4",
                "pieceId": "snc-semantic-cache",
                "label": "캐시 적합성과 무효화"
              }
            ],
            "skills": [
              "snc-memory-session",
              "snc-knowledge-recall",
              "snc-knowledge-update",
              "snc-memory-curation",
              "snc-knowledge-wiki",
              "snc-semantic-cache"
            ],
            "contract": {
              "inputs": [
                "작업 ID",
                "지식 질문",
                "기준 버전"
              ],
              "outputs": [
                "현재 상태",
                "채택 기억",
                "Wiki/원문",
                "캐시 판단"
              ],
              "checks": [
                "출처·현재 버전·공개 범위를 확인한다"
              ],
              "handoffStageId": "context"
            }
          },
          {
            "id": "context",
            "name": "관계 그래프·코드 구조·요청 압축",
            "label": "관계 그래프·코드 구조·요청 압축",
            "mode": "sequential",
            "dependsOn": [
              "recall"
            ],
            "tasks": [
              {
                "id": "context-1",
                "pieceId": "snc-context-graph",
                "label": "스킬·지식·코드 관계"
              },
              {
                "id": "context-2",
                "pieceId": "snc-code-relations",
                "label": "파일·심볼·호출 관계"
              },
              {
                "id": "context-3",
                "pieceId": "snc-context-headroom",
                "label": "지시를 보존한 요청 압축"
              },
              {
                "id": "context-4",
                "pieceId": "snc-request-control",
                "label": "모델 요청 예산·한도"
              }
            ],
            "skills": [
              "snc-context-graph",
              "snc-code-relations",
              "snc-context-headroom",
              "snc-request-control"
            ],
            "contract": {
              "inputs": [
                "요구",
                "파일/자원 관계",
                "실제 도구 한도"
              ],
              "outputs": [
                "지도/코드 근거",
                "압축 문맥",
                "요청 제어 상태"
              ],
              "checks": [
                "분석 안내와 근거 종류 분리가 유지된다"
              ],
              "handoffStageId": "plan"
            }
          },
          {
            "id": "plan",
            "name": "실행 계획·진행 상태·감시",
            "label": "실행 계획·진행 상태·감시",
            "mode": "sequential",
            "dependsOn": [
              "context"
            ],
            "tasks": [
              {
                "id": "plan-1",
                "pieceId": "snc-work-orchestration",
                "label": "의존 관계와 실행 계획"
              },
              {
                "id": "plan-2",
                "pieceId": "snc-requirement-context",
                "label": "요구와 프로젝트 문맥 연결"
              },
              {
                "id": "plan-3",
                "pieceId": "snc-execution-adapter",
                "label": "기존 실행기와 결과 연결"
              },
              {
                "id": "plan-4",
                "pieceId": "snc-task-observer",
                "label": "계획 대비 진행·실패 관찰"
              }
            ],
            "skills": [
              "snc-work-orchestration",
              "snc-requirement-context",
              "snc-execution-adapter",
              "snc-task-observer"
            ],
            "contract": {
              "inputs": [
                "현재 명세",
                "단계 입출력",
                "실제 실행기"
              ],
              "outputs": [
                "의존 계획",
                "요구 연결",
                "실행/관측 계약"
              ],
              "checks": [
                "공통 단일 소유자와 하위 업무 인스턴스를 보존한다"
              ],
              "handoffStageId": "review"
            }
          },
          {
            "id": "review",
            "name": "요구 일치·아이디어·지시의 양면 검토",
            "label": "요구 일치·아이디어·지시의 양면 검토",
            "mode": "sequential",
            "dependsOn": [
              "plan"
            ],
            "tasks": [
              {
                "id": "review-1",
                "pieceId": "snc-positive-review",
                "label": "충족한 요구와 장점 검토"
              },
              {
                "id": "review-2",
                "pieceId": "snc-negative-review",
                "label": "누락·반례·범위 이탈 검토"
              }
            ],
            "skills": [
              "snc-positive-review",
              "snc-negative-review"
            ],
            "contract": {
              "inputs": [
                "현재 산출물",
                "요구별 증거"
              ],
              "outputs": [
                "세 관점의 긍정/부정 검토",
                "수정 목록"
              ],
              "checks": [
                "장점과 누락·반례를 같은 요구 버전에서 검토한다"
              ],
              "handoffStageId": "repair"
            }
          },
          {
            "id": "repair",
            "name": "필요한 수정과 재검증",
            "label": "필요한 수정과 재검증",
            "mode": "sequential",
            "dependsOn": [
              "review"
            ],
            "tasks": [
              {
                "id": "repair-1",
                "pieceId": "snc-repair-iteration",
                "label": "실패 수정과 재검증"
              }
            ],
            "skills": [
              "snc-repair-iteration"
            ],
            "contract": {
              "inputs": [
                "확인된 실패",
                "재현",
                "영향 범위"
              ],
              "outputs": [
                "원인 수정",
                "원래 반례 재검증",
                "남은 상태"
              ],
              "checks": [
                "실패를 숨기거나 검증 제거로 통과시키지 않는다"
              ],
              "handoffStageId": "verify"
            }
          },
          {
            "id": "verify",
            "name": "근거·산출물·상태·세션·이력 종료",
            "label": "근거·산출물·상태·세션·이력 종료",
            "mode": "sequential",
            "dependsOn": [
              "repair"
            ],
            "tasks": [
              {
                "id": "verify-1",
                "pieceId": "snc-evidence-quality",
                "label": "주장과 실제 근거 확인"
              },
              {
                "id": "verify-2",
                "pieceId": "snc-delivery-verification",
                "label": "산출물과 전달 조건 검증"
              },
              {
                "id": "verify-3",
                "pieceId": "snc-delivery-proof",
                "label": "요구별 완료·미완료와 종료"
              }
            ],
            "skills": [
              "snc-evidence-quality",
              "snc-browser-e2e",
              "snc-delivery-verification",
              "snc-delivery-proof"
            ],
            "contract": {
              "inputs": [
                "최종 요구",
                "산출물",
                "전달 경로"
              ],
              "outputs": [
                "증거 적합성",
                "실제 열기/전달",
                "종료/재개 판정"
              ],
              "checks": [
                "필수 항목 미완료를 전체 완료로 표시하지 않는다"
              ],
              "handoffStageId": null
            }
          }
        ],
        "reviewContract": [
          {
            "id": "requirements",
            "label": "요구사항을 올바르게 분석·이해했는가",
            "requiredReviews": [
              "positive",
              "negative"
            ]
          },
          {
            "id": "idea",
            "label": "아이디어가 근거·실현 가능성·위험 측면에서 타당한가",
            "requiredReviews": [
              "positive",
              "negative"
            ]
          },
          {
            "id": "routing",
            "label": "요구사항에 맞는 업무·스킬·지시인가",
            "requiredReviews": [
              "positive",
              "negative"
            ]
          }
        ],
        "events": {
          "BEFORE_MODEL_REQUEST": [
            "snc-context-headroom",
            "snc-request-control"
          ],
          "STATE_CHANGED": [
            "snc-task-observer",
            "snc-memory-session"
          ],
          "REQUIREMENTS_CHANGED": [
            "snc-intent-scope-guard",
            "snc-specify-work",
            "snc-semantic-cache"
          ],
          "RESULT_SUBMITTED": [
            "snc-positive-review",
            "snc-negative-review",
            "snc-evidence-quality"
          ],
          "ARTIFACT_CHANGED": [
            "snc-positive-review",
            "snc-negative-review",
            "snc-evidence-quality"
          ]
        },
        "managedSkills": [
          "snc-interpret-intent",
          "snc-intent-scope-guard",
          "snc-specify-work",
          "snc-ui-input-routing",
          "snc-desktop-scope",
          "snc-desktop-observe",
          "snc-desktop-interact",
          "snc-desktop-verify",
          "snc-desktop-recovery",
          "snc-memory-session",
          "snc-knowledge-recall",
          "snc-knowledge-update",
          "snc-memory-curation",
          "snc-knowledge-wiki",
          "snc-semantic-cache",
          "snc-context-graph",
          "snc-code-relations",
          "snc-context-headroom",
          "snc-request-control",
          "snc-work-orchestration",
          "snc-requirement-context",
          "snc-execution-adapter",
          "snc-task-observer",
          "snc-positive-review",
          "snc-negative-review",
          "snc-repair-iteration",
          "snc-evidence-quality",
          "snc-browser-e2e",
          "snc-delivery-verification",
          "snc-delivery-proof"
        ],
        "contentVersion": 2
      },
      {
        "id": "snc-methodology",
        "domain": "methodology",
        "name": "SNC 방법론 · 개발 전체",
        "subtitle": "SNC Engineering Delivery",
        "description": "D1~D5 개발을 하나의 업무에서 관리할 때 사용합니다.",
        "inputs": [
          "사용자 요청과 현재 시스템",
          "작업 폴더·기준 리비전 및 관련 이력"
        ],
        "acceptance": [
          "요구·검사·리비전과 검토 결과가 같은 변경을 가리킨다",
          "구현자와 검증자를 구분하고 Critical·High 미해결 0건을 확인한다",
          "UI 차이는 동일·의도한 차이·결함으로 구분한다",
          "실패·미실행 수용 조건과 결함으로 판정한 화면 차이가 0건이다"
        ],
        "stages": [
          {
            "id": "start",
            "name": "목표·변경 범위 합의",
            "skills": [
              "snc-engineering-start"
            ],
            "mode": "sequential",
            "dependsOn": [],
            "contract": {
              "inputs": [
                "사용자 요청과 현재 시스템",
                "작업 폴더·기준 리비전 및 관련 이력"
              ],
              "outputs": [
                "목표·대상 사용자·실행 환경",
                "포함·제외 범위와 보존 조건",
                "질문 및 위험 목록"
              ],
              "checks": [
                "가정·미확인 정보·합의 사항을 구분한다",
                "현재 동작과 보존할 항목을 남긴다"
              ],
              "handoffStageId": "spec"
            }
          },
          {
            "id": "spec",
            "name": "요구사항 명세·G1 승인",
            "skills": [
              "snc-engineering-spec"
            ],
            "mode": "sequential",
            "dependsOn": [
              "start"
            ],
            "contract": {
              "inputs": [
                "합의된 목표·범위와 미결 질문",
                "현행 동작·대상 사용자·위험"
              ],
              "outputs": [
                "REQ-ID·P1~P3·EARS 명세",
                "정상·필수 예외 수용 조건",
                "독립 범위 검토와 G1 승인 기록"
              ],
              "checks": [
                "각 요구를 검증 가능한 조건에 연결한다",
                "대상 밖 가정과 미해결 위험을 확인한다",
                "독립 범위 검토와 명시 승인으로 G1을 통과한다"
              ],
              "handoffStageId": "design"
            },
            "gate": {
              "code": "G1",
              "fields": [
                {
                  "id": "requirements",
                  "label": "요구사항·수용 조건 명세",
                  "type": "reference"
                },
                {
                  "id": "scopeReview",
                  "label": "독립 범위 검토 근거",
                  "type": "reference"
                },
                {
                  "id": "approver",
                  "label": "승인자",
                  "type": "reference"
                },
                {
                  "id": "approval",
                  "label": "G1 승인 문구",
                  "type": "approval"
                }
              ]
            }
          },
          {
            "id": "design",
            "name": "설계 비교·G3 승인",
            "skills": [
              "snc-engineering-design"
            ],
            "mode": "sequential",
            "dependsOn": [
              "spec"
            ],
            "contract": {
              "inputs": [
                "G1 승인 명세와 요구·수용 조건 ID",
                "기존 구성·화면 및 기술 제약"
              ],
              "outputs": [
                "설계서와 요구↔기능 목록",
                "대안 비교 및 범위 밖 질문 5건",
                "G3 승인과 승인본 SHA-256"
              ],
              "checks": [
                "대안별 비용·위험·적용 조건과 선택 근거를 기록한다",
                "기능 목록에서 각 요구를 추적하고 독립 범위 검사를 완료한다",
                "UI가 포함되면 4가지 시안을 실제 사용 흐름과 비교한다"
              ],
              "handoffStageId": "harness"
            },
            "gate": {
              "code": "G3",
              "fields": [
                {
                  "id": "design",
                  "label": "승인 설계서",
                  "type": "reference"
                },
                {
                  "id": "featureList",
                  "label": "요구–기능 목록",
                  "type": "reference"
                },
                {
                  "id": "scopeReview",
                  "label": "독립 명세 검토 근거",
                  "type": "reference"
                },
                {
                  "id": "designSha256",
                  "label": "승인 설계 SHA-256",
                  "type": "sha256"
                },
                {
                  "id": "approver",
                  "label": "승인자",
                  "type": "reference"
                },
                {
                  "id": "approval",
                  "label": "G3 승인 문구",
                  "type": "approval"
                }
              ]
            }
          },
          {
            "id": "harness",
            "name": "검증 환경·하네스 준비",
            "skills": [
              "snc-engineering-harness"
            ],
            "mode": "sequential",
            "dependsOn": [
              "design"
            ],
            "contract": {
              "inputs": [
                "G3 승인 설계·기능 목록과 대상 리비전",
                "실행 환경·기존 검사·테스트 데이터 제약"
              ],
              "outputs": [
                "스모크·빠른 검사·전체 검사 진입점",
                "빈 DB·시드 DB 등 격리 픽스처",
                "재현 절차·결과 보관 위치"
              ],
              "checks": [
                "초기 스모크와 빠른 검사 및 전체 검사 방법을 구분한다",
                "각 검사에 픽스처·실행 명령·기대 결과를 연결한다",
                "격리 데이터로 실패를 반복해 재현할 수 있다"
              ],
              "handoffStageId": "build-loop"
            }
          },
          {
            "id": "build-loop",
            "name": "기능별 구현·독립 재검증",
            "skills": [
              "snc-engineering-build-loop"
            ],
            "mode": "sequential",
            "dependsOn": [
              "harness"
            ],
            "contract": {
              "inputs": [
                "승인 설계·기능 ID와 동작 가능한 하네스",
                "기준 트리·대상 변경 범위"
              ],
              "outputs": [
                "스모크·변경 전 실패·최소 수정·빠른 검사 결과",
                "같은 변경 트리의 독립 확인 기록",
                "기능별 완료·보류 상태"
              ],
              "checks": [
                "수정 전 실패가 해당 AC의 실제 위반을 보여 준다",
                "수정 후 같은 사례와 관련 회귀를 다시 실행한다",
                "독립 확인과 구현 결과의 리비전 및 트리 식별자가 일치한다"
              ],
              "handoffStageId": "review"
            }
          },
          {
            "id": "review",
            "name": "전체 회귀·독립 리뷰",
            "skills": [
              "snc-engineering-review"
            ],
            "mode": "sequential",
            "dependsOn": [
              "build-loop"
            ],
            "contract": {
              "inputs": [
                "구현·실패 재현·빠른 검사 기록",
                "동일 트리 식별자와 승인된 설계"
              ],
              "outputs": [
                "전체 회귀·역할별 경로 검사 결과",
                "독립 검토자·결함 심각도·미실행 기록"
              ],
              "checks": [
                "독립 검토자가 동일 트리의 실제 근거를 확인했다",
                "미해결 Critical·High 결함이 0건이다",
                "미실행을 통과로 포함하지 않는다"
              ],
              "handoffStageId": "proof"
            }
          },
          {
            "id": "proof",
            "name": "검증 증적·G6 승인",
            "skills": [
              "snc-engineering-proof"
            ],
            "mode": "sequential",
            "dependsOn": [
              "review"
            ],
            "contract": {
              "inputs": [
                "독립 전체 검토 결과와 승인된 설계",
                "같은 트리의 검사 결과·변경 식별자"
              ],
              "outputs": [
                "REQ→AC→테스트→실행 결과→변경 리비전 추적표",
                "테스트·커버리지 근거와 승인 설계 해시",
                "독립 검증자와 G6 승인 기록"
              ],
              "checks": [
                "요구·검사·리비전과 검토 결과가 같은 변경을 가리킨다",
                "구현자와 검증자를 구분하고 Critical·High 미해결 0건을 확인한다",
                "UI 차이는 동일·의도한 차이·결함으로 구분한다",
                "실패·미실행 수용 조건과 결함으로 판정한 화면 차이가 0건이다"
              ],
              "handoffStageId": null
            },
            "gate": {
              "code": "G6",
              "fields": [
                {
                  "id": "traceability",
                  "label": "요구–검사–결과 추적표",
                  "type": "reference"
                },
                {
                  "id": "revision",
                  "label": "검증한 변경 리비전",
                  "type": "reference"
                },
                {
                  "id": "results",
                  "label": "독립 전체 검사·커버리지 근거",
                  "type": "reference"
                },
                {
                  "id": "testSha256",
                  "label": "전체 테스트 결과 SHA-256",
                  "type": "sha256"
                },
                {
                  "id": "coverageSha256",
                  "label": "커버리지 SHA-256",
                  "type": "sha256"
                },
                {
                  "id": "pendingAcceptance",
                  "label": "실패·미실행 수용 조건 건수",
                  "type": "zero"
                },
                {
                  "id": "openDesignDefects",
                  "label": "미해결 화면 설계 차이 건수 (UI 미대상은 0)",
                  "type": "zero"
                },
                {
                  "id": "designSha256",
                  "label": "승인 설계 SHA-256",
                  "type": "sha256"
                },
                {
                  "id": "implementer",
                  "label": "구현자",
                  "type": "reference"
                },
                {
                  "id": "verifier",
                  "label": "독립 검증자",
                  "type": "reference"
                },
                {
                  "id": "openCriticalHigh",
                  "label": "미해결 Critical·High 건수",
                  "type": "zero"
                },
                {
                  "id": "approver",
                  "label": "승인자",
                  "type": "reference"
                },
                {
                  "id": "approval",
                  "label": "G6 승인 문구",
                  "type": "approval"
                }
              ]
            }
          }
        ],
        "requiredWorkflowId": "snc-common",
        "pipelines": [],
        "contentVersion": 1,
        "applicability": "D1~D5 개발을 하나의 업무에서 관리할 때 사용합니다."
      }
    ]
  }
}
```
