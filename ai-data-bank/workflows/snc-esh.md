# ESH 업무

현장의 안전을, 시스템의 원칙으로.

## 업무 단계와 스킬

1. 공통 · 목표·범위·금지사항·완료 기준: snc-interpret-intent, snc-intent-scope-guard, snc-specify-work, snc-ui-input-routing, snc-desktop-scope, snc-desktop-observe, snc-desktop-interact, snc-desktop-verify, snc-desktop-recovery
2. 공통 · 상태·세션·기억·Wiki·캐시: snc-memory-session, snc-knowledge-recall, snc-knowledge-update, snc-memory-curation, snc-knowledge-wiki, snc-semantic-cache
3. 공통 · 관계 그래프·코드 구조·요청 압축: snc-context-graph, snc-code-relations, snc-context-headroom, snc-request-control
4. 공통 · 실행 계획·진행 상태·감시: snc-work-orchestration, snc-requirement-context, snc-execution-adapter, snc-task-observer
5. ESH 업무 분석: snc-esh-process, snc-esh-obligations
6. 안전작업허가: snc-esh-permit, snc-esh-control-verification
7. 위험성평가: snc-esh-risk, snc-esh-control-verification
8. ESH 이력·감사: snc-esh-audit, snc-esh-incident
9. ESH 시나리오 검증: snc-esh-validation, snc-testing-security
10. 공통 · 요구 일치·아이디어·지시의 양면 검토: snc-positive-review, snc-negative-review
11. 공통 · 필요한 수정과 재검증: snc-repair-iteration
12. 공통 · 근거·산출물·상태·세션·이력 종료: snc-evidence-quality, snc-browser-e2e, snc-delivery-verification, snc-delivery-proof

## 원본 정의

```json
{
  "id": "snc-esh",
  "domain": "esh",
  "name": "ESH 업무",
  "subtitle": "Environment · Safety · Health",
  "description": "현장의 안전을, 시스템의 원칙으로.",
  "inputs": [
    "현재 업무 목표·범위·요구 버전",
    "실제 대상·역할·데이터/문서 기준",
    "사용 가능한 도구·시험 환경·관측 가능한 완료 조건",
    "업무 목표",
    "대상 저장소·시스템",
    "완료 조건"
  ],
  "acceptance": [
    "일반 공개 지침과 실제 사업장 기준을 구분한다",
    "만료·조건 누락·자기 승인·동시 승인이 서버에서 검증된다",
    "근거 없는 점수·허용 위험·통제 효력을 만들지 않는다",
    "행위자·시각·원본·정정·접근 범위가 보존된다",
    "서버·UI·저장 값이 일치하며 실제 현장 확인은 별도다",
    "ESH 요청 범위에 맞는 결과와 근거가 연결됨",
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
        "handoffStageId": "process",
        "sourceHandoffStageId": "review",
        "handoffStageName": "ESH 업무 분석"
      },
      "sourceWorkflowId": "snc-common",
      "sourceStageId": "plan",
      "instanceId": null,
      "phase": "common"
    },
    {
      "id": "process",
      "name": "ESH 업무 분석",
      "skills": [
        "snc-esh-process",
        "snc-esh-obligations"
      ],
      "mode": "sequential",
      "dependsOn": [],
      "contract": {
        "inputs": [
          "사업장",
          "작업",
          "역할",
          "적용 원문"
        ],
        "outputs": [
          "상태 전이",
          "기준→시스템 조건",
          "미확정 목록"
        ],
        "checks": [
          "일반 공개 지침과 실제 사업장 기준을 구분한다"
        ],
        "handoffStageId": "permit",
        "sourceHandoffStageId": "permit",
        "handoffStageName": "안전작업허가"
      },
      "sourceWorkflowId": "snc-esh",
      "sourceStageId": "process",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "permit",
      "name": "안전작업허가",
      "skills": [
        "snc-esh-permit",
        "snc-esh-control-verification"
      ],
      "mode": "sequential",
      "dependsOn": [
        "process"
      ],
      "contract": {
        "inputs": [
          "작업/설비",
          "시각",
          "권한",
          "통제 증거"
        ],
        "outputs": [
          "허가 전이",
          "거부/충돌 조건",
          "통제 이행 기록"
        ],
        "checks": [
          "만료·조건 누락·자기 승인·동시 승인이 서버에서 검증된다"
        ],
        "handoffStageId": "risk",
        "sourceHandoffStageId": "risk",
        "handoffStageName": "위험성평가"
      },
      "sourceWorkflowId": "snc-esh",
      "sourceStageId": "permit",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "risk",
      "name": "위험성평가",
      "skills": [
        "snc-esh-risk",
        "snc-esh-control-verification"
      ],
      "mode": "sequential",
      "dependsOn": [
        "permit"
      ],
      "contract": {
        "inputs": [
          "작업 단계",
          "노출",
          "현장 평가 척도"
        ],
        "outputs": [
          "위험/통제",
          "책임",
          "기한",
          "잔여 위험 확인"
        ],
        "checks": [
          "근거 없는 점수·허용 위험·통제 효력을 만들지 않는다"
        ],
        "handoffStageId": "audit",
        "sourceHandoffStageId": "audit",
        "handoffStageName": "ESH 이력·감사"
      },
      "sourceWorkflowId": "snc-esh",
      "sourceStageId": "risk",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "audit",
      "name": "ESH 이력·감사",
      "skills": [
        "snc-esh-audit",
        "snc-esh-incident"
      ],
      "mode": "sequential",
      "dependsOn": [
        "risk"
      ],
      "contract": {
        "inputs": [
          "업무 키",
          "변경 이벤트",
          "사고/첨부 원본"
        ],
        "outputs": [
          "당시 조건 재구성",
          "사건/조치",
          "원본 정정 이력"
        ],
        "checks": [
          "행위자·시각·원본·정정·접근 범위가 보존된다"
        ],
        "handoffStageId": "validation",
        "sourceHandoffStageId": "validation",
        "handoffStageName": "ESH 시나리오 검증"
      },
      "sourceWorkflowId": "snc-esh",
      "sourceStageId": "audit",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "validation",
      "name": "ESH 시나리오 검증",
      "skills": [
        "snc-esh-validation",
        "snc-testing-security"
      ],
      "mode": "sequential",
      "dependsOn": [
        "audit"
      ],
      "contract": {
        "inputs": [
          "전이/권한 기준",
          "시험용 작업",
          "증적"
        ],
        "outputs": [
          "정상/거부/만료/중지/재개",
          "이력 검증"
        ],
        "checks": [
          "서버·UI·저장 값이 일치하며 실제 현장 확인은 별도다"
        ],
        "handoffStageId": "common:review",
        "sourceHandoffStageId": null,
        "handoffStageName": "공통 · 요구 일치·아이디어·지시의 양면 검토"
      },
      "sourceWorkflowId": "snc-esh",
      "sourceStageId": "validation",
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
  "contentVersion": 2,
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
        "id": "snc-esh",
        "domain": "esh",
        "name": "ESH 업무",
        "subtitle": "Environment · Safety · Health",
        "description": "현장의 안전을, 시스템의 원칙으로.",
        "inputs": [
          "현재 업무 목표·범위·요구 버전",
          "실제 대상·역할·데이터/문서 기준",
          "사용 가능한 도구·시험 환경·관측 가능한 완료 조건",
          "업무 목표",
          "대상 저장소·시스템",
          "완료 조건"
        ],
        "acceptance": [
          "일반 공개 지침과 실제 사업장 기준을 구분한다",
          "만료·조건 누락·자기 승인·동시 승인이 서버에서 검증된다",
          "근거 없는 점수·허용 위험·통제 효력을 만들지 않는다",
          "행위자·시각·원본·정정·접근 범위가 보존된다",
          "서버·UI·저장 값이 일치하며 실제 현장 확인은 별도다",
          "ESH 요청 범위에 맞는 결과와 근거가 연결됨",
          "검증한 항목과 미검증 항목이 구분됨",
          "업무 결과·참고 지식·남은 제약이 인계됨"
        ],
        "stages": [
          {
            "id": "process",
            "name": "ESH 업무 분석",
            "skills": [
              "snc-esh-process",
              "snc-esh-obligations"
            ],
            "mode": "sequential",
            "dependsOn": [],
            "contract": {
              "inputs": [
                "사업장",
                "작업",
                "역할",
                "적용 원문"
              ],
              "outputs": [
                "상태 전이",
                "기준→시스템 조건",
                "미확정 목록"
              ],
              "checks": [
                "일반 공개 지침과 실제 사업장 기준을 구분한다"
              ],
              "handoffStageId": "permit"
            }
          },
          {
            "id": "permit",
            "name": "안전작업허가",
            "skills": [
              "snc-esh-permit",
              "snc-esh-control-verification"
            ],
            "mode": "sequential",
            "dependsOn": [
              "process"
            ],
            "contract": {
              "inputs": [
                "작업/설비",
                "시각",
                "권한",
                "통제 증거"
              ],
              "outputs": [
                "허가 전이",
                "거부/충돌 조건",
                "통제 이행 기록"
              ],
              "checks": [
                "만료·조건 누락·자기 승인·동시 승인이 서버에서 검증된다"
              ],
              "handoffStageId": "risk"
            }
          },
          {
            "id": "risk",
            "name": "위험성평가",
            "skills": [
              "snc-esh-risk",
              "snc-esh-control-verification"
            ],
            "mode": "sequential",
            "dependsOn": [
              "permit"
            ],
            "contract": {
              "inputs": [
                "작업 단계",
                "노출",
                "현장 평가 척도"
              ],
              "outputs": [
                "위험/통제",
                "책임",
                "기한",
                "잔여 위험 확인"
              ],
              "checks": [
                "근거 없는 점수·허용 위험·통제 효력을 만들지 않는다"
              ],
              "handoffStageId": "audit"
            }
          },
          {
            "id": "audit",
            "name": "ESH 이력·감사",
            "skills": [
              "snc-esh-audit",
              "snc-esh-incident"
            ],
            "mode": "sequential",
            "dependsOn": [
              "risk"
            ],
            "contract": {
              "inputs": [
                "업무 키",
                "변경 이벤트",
                "사고/첨부 원본"
              ],
              "outputs": [
                "당시 조건 재구성",
                "사건/조치",
                "원본 정정 이력"
              ],
              "checks": [
                "행위자·시각·원본·정정·접근 범위가 보존된다"
              ],
              "handoffStageId": "validation"
            }
          },
          {
            "id": "validation",
            "name": "ESH 시나리오 검증",
            "skills": [
              "snc-esh-validation",
              "snc-testing-security"
            ],
            "mode": "sequential",
            "dependsOn": [
              "audit"
            ],
            "contract": {
              "inputs": [
                "전이/권한 기준",
                "시험용 작업",
                "증적"
              ],
              "outputs": [
                "정상/거부/만료/중지/재개",
                "이력 검증"
              ],
              "checks": [
                "서버·UI·저장 값이 일치하며 실제 현장 확인은 별도다"
              ],
              "handoffStageId": null
            }
          }
        ],
        "requiredWorkflowId": "snc-common",
        "pipelines": [],
        "contentVersion": 2,
        "applicability": "요청에 실제로 해당하는 조각을 실행한다. 대상이 없으면 NOT_APPLICABLE과 이유를 남긴다. 대상은 있으나 도구·자료가 없어 실행하지 못한 항목은 NOT_RUN 또는 BLOCKED로 구분하며 통과로 세지 않는다."
      }
    ]
  }
}
```
