# 개발 업무

업무의 맥락을, 작동하는 제품으로.

## 업무 단계와 스킬

1. 공통 · 목표·범위·금지사항·완료 기준: snc-interpret-intent, snc-intent-scope-guard, snc-specify-work, snc-ui-input-routing, snc-desktop-scope, snc-desktop-observe, snc-desktop-interact, snc-desktop-verify, snc-desktop-recovery
2. 공통 · 상태·세션·기억·Wiki·캐시: snc-memory-session, snc-knowledge-recall, snc-knowledge-update, snc-memory-curation, snc-knowledge-wiki, snc-semantic-cache
3. 공통 · 관계 그래프·코드 구조·요청 압축: snc-context-graph, snc-code-relations, snc-context-headroom, snc-request-control
4. 공통 · 실행 계획·진행 상태·감시: snc-work-orchestration, snc-requirement-context, snc-execution-adapter, snc-task-observer
5. 요구사항: snc-development-requirements, snc-testing-plan
6. 설계: snc-development-architecture, snc-code-trace, snc-code-api-contract
7. 구현: snc-development-data-change, snc-development-security, snc-development-implementation, snc-code-concurrency
8. 웹 경험: snc-development-web-experience, snc-testing-accessibility, snc-testing-browser
9. 인수 정리: snc-development-observability, snc-testing-unit-integration, snc-testing-regression, snc-development-nexus-repository, snc-development-delivery
10. 공통 · 요구 일치·아이디어·지시의 양면 검토: snc-positive-review, snc-negative-review
11. 공통 · 필요한 수정과 재검증: snc-repair-iteration
12. 공통 · 근거·산출물·상태·세션·이력 종료: snc-evidence-quality, snc-browser-e2e, snc-delivery-verification, snc-delivery-proof

## 원본 정의

```json
{
  "id": "snc-development",
  "domain": "development",
  "name": "개발 업무",
  "subtitle": "Development",
  "description": "업무의 맥락을, 작동하는 제품으로.",
  "inputs": [
    "현재 업무 목표·범위·요구 버전",
    "실제 대상·역할·데이터/문서 기준",
    "사용 가능한 도구·시험 환경·관측 가능한 완료 조건",
    "업무 목표",
    "대상 저장소·시스템",
    "완료 조건"
  ],
  "acceptance": [
    "필수 요구마다 관측 가능한 결과와 시험 방법이 있다",
    "인증·객체 권한·저장 경계·외부 실패가 연결된다",
    "정상·거부·중복·충돌에서 불변 조건이 유지된다",
    "390/768/1440px·선택/해제·오류 복구를 실제 확인한다",
    "현재 버전의 결과와 미실행·고객 확인 항목이 분리된다",
    "개발 요청 범위에 맞는 결과와 근거가 연결됨",
    "검증한 항목과 미검증 항목이 구분됨",
    "업무 결과·참고 지식·남은 제약이 인계됨"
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
        "handoffStageId": "requirements",
        "sourceHandoffStageId": "review",
        "handoffStageName": "요구사항"
      },
      "sourceWorkflowId": "snc-common",
      "sourceStageId": "plan",
      "instanceId": null,
      "phase": "common"
    },
    {
      "id": "requirements",
      "name": "요구사항",
      "skills": [
        "snc-development-requirements",
        "snc-testing-plan"
      ],
      "mode": "sequential",
      "dependsOn": [],
      "contract": {
        "inputs": [
          "요청",
          "사용자 역할",
          "범위"
        ],
        "outputs": [
          "인수 조건 ID",
          "상태/거부 사례",
          "시험 계획"
        ],
        "checks": [
          "필수 요구마다 관측 가능한 결과와 시험 방법이 있다"
        ],
        "handoffStageId": "architecture",
        "sourceHandoffStageId": "architecture",
        "handoffStageName": "설계"
      },
      "sourceWorkflowId": "snc-development",
      "sourceStageId": "requirements",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "architecture",
      "name": "설계",
      "skills": [
        "snc-development-architecture",
        "snc-code-trace",
        "snc-code-api-contract"
      ],
      "mode": "sequential",
      "dependsOn": [
        "requirements"
      ],
      "contract": {
        "inputs": [
          "인수 조건",
          "실제 호출 경로",
          "저장 구조"
        ],
        "outputs": [
          "화면/API/저장소 경계",
          "호환/원자성",
          "복구 설계"
        ],
        "checks": [
          "인증·객체 권한·저장 경계·외부 실패가 연결된다"
        ],
        "handoffStageId": "implementation",
        "sourceHandoffStageId": "implementation",
        "handoffStageName": "구현"
      },
      "sourceWorkflowId": "snc-development",
      "sourceStageId": "architecture",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "implementation",
      "name": "구현",
      "skills": [
        "snc-development-data-change",
        "snc-development-security",
        "snc-development-implementation",
        "snc-code-concurrency"
      ],
      "mode": "sequential",
      "dependsOn": [
        "architecture"
      ],
      "contract": {
        "inputs": [
          "확정 설계",
          "변경 전 기준",
          "시험 데이터"
        ],
        "outputs": [
          "구현",
          "입력/권한 검사",
          "이행안",
          "동시성 결과"
        ],
        "checks": [
          "정상·거부·중복·충돌에서 불변 조건이 유지된다"
        ],
        "handoffStageId": "web-experience",
        "sourceHandoffStageId": "web-experience",
        "handoffStageName": "웹 경험"
      },
      "sourceWorkflowId": "snc-development",
      "sourceStageId": "implementation",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "web-experience",
      "name": "웹 경험",
      "skills": [
        "snc-development-web-experience",
        "snc-testing-accessibility",
        "snc-testing-browser"
      ],
      "mode": "sequential",
      "dependsOn": [
        "implementation"
      ],
      "contract": {
        "inputs": [
          "핵심 UI 경로",
          "상태",
          "지원 화면 크기"
        ],
        "outputs": [
          "상태별 화면",
          "키보드/접근성",
          "초안 보존 증거"
        ],
        "checks": [
          "390/768/1440px·선택/해제·오류 복구를 실제 확인한다"
        ],
        "handoffStageId": "delivery",
        "sourceHandoffStageId": "delivery",
        "handoffStageName": "인수 정리"
      },
      "sourceWorkflowId": "snc-development",
      "sourceStageId": "web-experience",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "delivery",
      "name": "인수 정리",
      "skills": [
        "snc-development-observability",
        "snc-testing-unit-integration",
        "snc-testing-regression",
        "snc-development-nexus-repository",
        "snc-development-delivery"
      ],
      "mode": "sequential",
      "dependsOn": [
        "web-experience"
      ],
      "contract": {
        "inputs": [
          "최종 변경",
          "검증",
          "관측/복구 절차",
          "Nexus 사용 시 저장소·권한·패키지 버전"
        ],
        "outputs": [
          "요구별 인수 결과",
          "실행/복구 안내",
          "실제 화면",
          "Nexus 사용 시 실제 해석 버전·체크섬·게시 상태"
        ],
        "checks": [
          "현재 버전의 결과와 미실행·고객 확인 항목이 분리된다",
          "Nexus 사용 시 아티팩트 버전·출처·무결성을 대조하고 실제 게시 여부를 구분한다"
        ],
        "handoffStageId": "common:review",
        "sourceHandoffStageId": null,
        "handoffStageName": "공통 · 요구 일치·아이디어·지시의 양면 검토"
      },
      "sourceWorkflowId": "snc-development",
      "sourceStageId": "delivery",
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
  "contentVersion": 3,
  "applicability": "요청에 실제로 해당하는 조각을 실행한다. 대상이 없으면 NOT_APPLICABLE과 이유를 남긴다. 대상은 있으나 도구·자료가 없어 실행하지 못한 항목은 NOT_RUN 또는 BLOCKED로 구분하며 통과로 세지 않는다.",
  "composition": {
    "definitionRevision": 7,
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
        "id": "snc-development",
        "domain": "development",
        "name": "개발 업무",
        "subtitle": "Development",
        "description": "업무의 맥락을, 작동하는 제품으로.",
        "inputs": [
          "현재 업무 목표·범위·요구 버전",
          "실제 대상·역할·데이터/문서 기준",
          "사용 가능한 도구·시험 환경·관측 가능한 완료 조건",
          "업무 목표",
          "대상 저장소·시스템",
          "완료 조건"
        ],
        "acceptance": [
          "필수 요구마다 관측 가능한 결과와 시험 방법이 있다",
          "인증·객체 권한·저장 경계·외부 실패가 연결된다",
          "정상·거부·중복·충돌에서 불변 조건이 유지된다",
          "390/768/1440px·선택/해제·오류 복구를 실제 확인한다",
          "현재 버전의 결과와 미실행·고객 확인 항목이 분리된다",
          "개발 요청 범위에 맞는 결과와 근거가 연결됨",
          "검증한 항목과 미검증 항목이 구분됨",
          "업무 결과·참고 지식·남은 제약이 인계됨"
        ],
        "stages": [
          {
            "id": "requirements",
            "name": "요구사항",
            "skills": [
              "snc-development-requirements",
              "snc-testing-plan"
            ],
            "mode": "sequential",
            "dependsOn": [],
            "contract": {
              "inputs": [
                "요청",
                "사용자 역할",
                "범위"
              ],
              "outputs": [
                "인수 조건 ID",
                "상태/거부 사례",
                "시험 계획"
              ],
              "checks": [
                "필수 요구마다 관측 가능한 결과와 시험 방법이 있다"
              ],
              "handoffStageId": "architecture"
            }
          },
          {
            "id": "architecture",
            "name": "설계",
            "skills": [
              "snc-development-architecture",
              "snc-code-trace",
              "snc-code-api-contract"
            ],
            "mode": "sequential",
            "dependsOn": [
              "requirements"
            ],
            "contract": {
              "inputs": [
                "인수 조건",
                "실제 호출 경로",
                "저장 구조"
              ],
              "outputs": [
                "화면/API/저장소 경계",
                "호환/원자성",
                "복구 설계"
              ],
              "checks": [
                "인증·객체 권한·저장 경계·외부 실패가 연결된다"
              ],
              "handoffStageId": "implementation"
            }
          },
          {
            "id": "implementation",
            "name": "구현",
            "skills": [
              "snc-development-data-change",
              "snc-development-security",
              "snc-development-implementation",
              "snc-code-concurrency"
            ],
            "mode": "sequential",
            "dependsOn": [
              "architecture"
            ],
            "contract": {
              "inputs": [
                "확정 설계",
                "변경 전 기준",
                "시험 데이터"
              ],
              "outputs": [
                "구현",
                "입력/권한 검사",
                "이행안",
                "동시성 결과"
              ],
              "checks": [
                "정상·거부·중복·충돌에서 불변 조건이 유지된다"
              ],
              "handoffStageId": "web-experience"
            }
          },
          {
            "id": "web-experience",
            "name": "웹 경험",
            "skills": [
              "snc-development-web-experience",
              "snc-testing-accessibility",
              "snc-testing-browser"
            ],
            "mode": "sequential",
            "dependsOn": [
              "implementation"
            ],
            "contract": {
              "inputs": [
                "핵심 UI 경로",
                "상태",
                "지원 화면 크기"
              ],
              "outputs": [
                "상태별 화면",
                "키보드/접근성",
                "초안 보존 증거"
              ],
              "checks": [
                "390/768/1440px·선택/해제·오류 복구를 실제 확인한다"
              ],
              "handoffStageId": "delivery"
            }
          },
          {
            "id": "delivery",
            "name": "인수 정리",
            "skills": [
              "snc-development-observability",
              "snc-testing-unit-integration",
              "snc-testing-regression",
              "snc-development-nexus-repository",
              "snc-development-delivery"
            ],
            "mode": "sequential",
            "dependsOn": [
              "web-experience"
            ],
            "contract": {
              "inputs": [
                "최종 변경",
                "검증",
                "관측/복구 절차",
                "Nexus 사용 시 저장소·권한·패키지 버전"
              ],
              "outputs": [
                "요구별 인수 결과",
                "실행/복구 안내",
                "실제 화면",
                "Nexus 사용 시 실제 해석 버전·체크섬·게시 상태"
              ],
              "checks": [
                "현재 버전의 결과와 미실행·고객 확인 항목이 분리된다",
                "Nexus 사용 시 아티팩트 버전·출처·무결성을 대조하고 실제 게시 여부를 구분한다"
              ],
              "handoffStageId": null
            }
          }
        ],
        "requiredWorkflowId": "snc-common",
        "pipelines": [],
        "contentVersion": 3,
        "applicability": "요청에 실제로 해당하는 조각을 실행한다. 대상이 없으면 NOT_APPLICABLE과 이유를 남긴다. 대상은 있으나 도구·자료가 없어 실행하지 못한 항목은 NOT_RUN 또는 BLOCKED로 구분하며 통과로 세지 않는다."
      }
    ]
  }
}
```
