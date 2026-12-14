# 모니터링·장애 개선

메트릭·로그·트레이스에서 이상을 찾고, 영향·원인·수정·독립 복구 검증과 재발 방지를 하나의 업무로 연결합니다.

## 업무 단계와 스킬

1. 공통 · 목표·범위·금지사항·완료 기준: snc-interpret-intent, snc-intent-scope-guard, snc-specify-work, snc-ui-input-routing, snc-desktop-scope, snc-desktop-observe, snc-desktop-interact, snc-desktop-verify, snc-desktop-recovery
2. 공통 · 상태·세션·기억·Wiki·캐시: snc-memory-session, snc-knowledge-recall, snc-knowledge-update, snc-memory-curation, snc-knowledge-wiki, snc-semantic-cache
3. 공통 · 관계 그래프·코드 구조·요청 압축: snc-context-graph, snc-code-relations, snc-context-headroom, snc-request-control
4. 공통 · 실행 계획·진행 상태·감시: snc-work-orchestration, snc-requirement-context, snc-execution-adapter, snc-task-observer
5. 모니터링 범위·기준선: snc-operations-monitoring-baseline, snc-development-observability
6. 메트릭·로그·트레이스 대조: snc-operations-signal-correlation, snc-code-trace
7. 경보 분류·영향 평가: snc-operations-incident-triage
8. 장애 원인 분석·재현: snc-operations-root-cause, snc-code-debug
9. 원인 수정·되돌리기: snc-operations-controlled-remediation, snc-development-implementation
10. 복구 확인·독립 회귀 검증: snc-operations-recovery-verification, snc-testing-regression, snc-testing-evidence
11. 재발 방지·운영 인계: snc-operations-incident-follow-up, snc-development-delivery
12. 공통 · 요구 일치·아이디어·지시의 양면 검토: snc-positive-review, snc-negative-review
13. 공통 · 필요한 수정과 재검증: snc-repair-iteration
14. 공통 · 근거·산출물·상태·세션·이력 종료: snc-evidence-quality, snc-browser-e2e, snc-delivery-verification, snc-delivery-proof

## 원본 정의

```json
{
  "id": "snc-monitoring",
  "domain": "operations",
  "name": "모니터링·장애 개선",
  "subtitle": "Monitoring & Incident Response",
  "description": "메트릭·로그·트레이스에서 이상을 찾고, 영향·원인·수정·독립 복구 검증과 재발 방지를 하나의 업무로 연결합니다.",
  "inputs": [
    "대상 서비스·환경·버전과 변경 권한",
    "운영 신호·장애 시간·정상 비교 구간",
    "재현 환경과 사용자 영향·복구 완료 기준"
  ],
  "acceptance": [
    "대상 서비스·시간·버전이 고정되고 지표·로그·트레이스의 누락 상태가 드러난다",
    "장애·원인 가설·수정 대상이 추적되고 변경 전 실패와 변경 후 결과가 대조된다",
    "독립 회귀와 사용 경로를 검증하고 재발 감시 조건·담당·기한을 남긴다",
    "승인 범위 밖 운영 변경과 관측되지 않은 결과는 실행 완료로 기록하지 않는다"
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
        "handoffStageId": "monitoring-baseline",
        "sourceHandoffStageId": "review",
        "handoffStageName": "모니터링 범위·기준선"
      },
      "sourceWorkflowId": "snc-common",
      "sourceStageId": "plan",
      "instanceId": null,
      "phase": "common"
    },
    {
      "id": "monitoring-baseline",
      "name": "모니터링 범위·기준선",
      "skills": [
        "snc-operations-monitoring-baseline",
        "snc-development-observability"
      ],
      "mode": "sequential",
      "dependsOn": [],
      "contract": {
        "inputs": [
          "서비스·환경·버전과 조회·변경 범위",
          "시간대·집계 주기·대조할 정상 구간",
          "기존 SLI/SLO·경보·데이터 소스"
        ],
        "outputs": [
          "대상·권한 확인 기록",
          "지표의 정의·분모·기준선·데이터 신선도 표"
        ],
        "checks": [
          "환경·서비스·버전·시간대가 고정됐다",
          "같은 분모·단위·집계 주기의 정상 구간과 비교할 수 있다"
        ],
        "handoffStageId": "signal-correlation",
        "sourceHandoffStageId": "signal-correlation",
        "handoffStageName": "메트릭·로그·트레이스 대조"
      },
      "sourceWorkflowId": "snc-monitoring",
      "sourceStageId": "monitoring-baseline",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "signal-correlation",
      "name": "메트릭·로그·트레이스 대조",
      "skills": [
        "snc-operations-signal-correlation",
        "snc-code-trace"
      ],
      "mode": "sequential",
      "dependsOn": [
        "monitoring-baseline"
      ],
      "contract": {
        "inputs": [
          "기준선과 증상 시각",
          "허용된 지표·로그·트레이스 조회 경로",
          "관측된 서비스·요청 상관 키"
        ],
        "outputs": [
          "관측 시각·조회 식·신호별 결과와 한계",
          "증상·배포·의존성의 시간선"
        ],
        "checks": [
          "두 신호 이상에서 시각과 대상을 대조하거나 한 신호만 확인한 이유를 기록했다",
          "신선도·누락·타임아웃이 결과에 반영됐다"
        ],
        "handoffStageId": "incident-triage",
        "sourceHandoffStageId": "incident-triage",
        "handoffStageName": "경보 분류·영향 평가"
      },
      "sourceWorkflowId": "snc-monitoring",
      "sourceStageId": "signal-correlation",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "incident-triage",
      "name": "경보 분류·영향 평가",
      "skills": [
        "snc-operations-incident-triage"
      ],
      "mode": "sequential",
      "dependsOn": [
        "signal-correlation"
      ],
      "contract": {
        "inputs": [
          "경보·증상 시간선과 영향받은 사용자 경로",
          "현재 SLO·온콜 책임과 복구 범위"
        ],
        "outputs": [
          "심각도·영향 범위·담당·다음 확인 시각",
          "완화 필요 여부와 재평가 조건"
        ],
        "checks": [
          "심각도 근거가 사용자 영향 또는 검증 가능한 서비스 기준과 연결됐다",
          "경보 중복 제거 과정에서 최초 관측과 영향 범위가 보존됐다"
        ],
        "handoffStageId": "root-cause",
        "sourceHandoffStageId": "root-cause",
        "handoffStageName": "장애 원인 분석·재현"
      },
      "sourceWorkflowId": "snc-monitoring",
      "sourceStageId": "incident-triage",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "root-cause",
      "name": "장애 원인 분석·재현",
      "skills": [
        "snc-operations-root-cause",
        "snc-code-debug"
      ],
      "mode": "sequential",
      "dependsOn": [
        "incident-triage"
      ],
      "contract": {
        "inputs": [
          "장애 시간선·증상·버전·변경 이력",
          "격리 환경과 재현용 입력·의존성"
        ],
        "outputs": [
          "재현 절차와 정상 대조군 결과",
          "근거·반증·수정 후보를 담은 원인 기록"
        ],
        "checks": [
          "대상 버전과 재현 입력이 기록됐다",
          "단순 시간 상관과 입증된 원인이 분리됐다"
        ],
        "handoffStageId": "controlled-remediation",
        "sourceHandoffStageId": "controlled-remediation",
        "handoffStageName": "원인 수정·되돌리기"
      },
      "sourceWorkflowId": "snc-monitoring",
      "sourceStageId": "root-cause",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "controlled-remediation",
      "name": "원인 수정·되돌리기",
      "skills": [
        "snc-operations-controlled-remediation",
        "snc-development-implementation"
      ],
      "mode": "sequential",
      "dependsOn": [
        "root-cause"
      ],
      "contract": {
        "inputs": [
          "검증한 원인·재현 테스트",
          "허용된 변경 범위·현재 버전",
          "복구 절차와 중단 조건"
        ],
        "outputs": [
          "변경 파일·설정 또는 완화 작업의 실제 상태",
          "실패 사례 검사·변경 전후·복구 절차"
        ],
        "checks": [
          "재현된 원인과 변경 대상이 연결됐다",
          "운영 반영 상태와 복구 지점이 명확하다"
        ],
        "handoffStageId": "recovery-verification",
        "sourceHandoffStageId": "recovery-verification",
        "handoffStageName": "복구 확인·독립 회귀 검증"
      },
      "sourceWorkflowId": "snc-monitoring",
      "sourceStageId": "controlled-remediation",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "recovery-verification",
      "name": "복구 확인·독립 회귀 검증",
      "skills": [
        "snc-operations-recovery-verification",
        "snc-testing-regression",
        "snc-testing-evidence"
      ],
      "mode": "sequential",
      "dependsOn": [
        "controlled-remediation"
      ],
      "contract": {
        "inputs": [
          "장애 재현 계약·변경 버전·검증 환경",
          "대조 구간·충분한 표본수·관측 종료 조건"
        ],
        "outputs": [
          "재현 및 독립 회귀 결과",
          "시간대·버전·표본수·대조 지표를 담은 복구 근거"
        ],
        "checks": [
          "같은 입력의 전후 결과와 독립 회귀 근거가 있다",
          "관측 도구나 운영 반영이 미확인인 항목이 통과로 집계되지 않았다"
        ],
        "handoffStageId": "incident-follow-up",
        "sourceHandoffStageId": "incident-follow-up",
        "handoffStageName": "재발 방지·운영 인계"
      },
      "sourceWorkflowId": "snc-monitoring",
      "sourceStageId": "recovery-verification",
      "instanceId": null,
      "phase": "business"
    },
    {
      "id": "incident-follow-up",
      "name": "재발 방지·운영 인계",
      "skills": [
        "snc-operations-incident-follow-up",
        "snc-development-delivery"
      ],
      "mode": "sequential",
      "dependsOn": [
        "recovery-verification"
      ],
      "contract": {
        "inputs": [
          "원인·완화·수정·복구 근거",
          "현재 경보·대시보드와 운영 담당자"
        ],
        "outputs": [
          "장애 요약과 재발 방지 과제",
          "경보 검증 결과·담당·기한·운영 인계 기록"
        ],
        "checks": [
          "재발 감시 조건과 담당이 명확하다",
          "운영 이력과 공개 가능한 교훈이 구분됐다"
        ],
        "handoffStageId": "common:review",
        "sourceHandoffStageId": null,
        "handoffStageName": "공통 · 요구 일치·아이디어·지시의 양면 검토"
      },
      "sourceWorkflowId": "snc-monitoring",
      "sourceStageId": "incident-follow-up",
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
  "applicability": "연결되지 않은 관측 도구의 결과는 미실행으로 기록한다. 업무 시작 전 시스템 분석을 안내하고, 코드·리소스 분석이 필요한 경우 Graft·Graphify 자료를 연결한다.",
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
        "id": "snc-monitoring",
        "domain": "operations",
        "name": "모니터링·장애 개선",
        "subtitle": "Monitoring & Incident Response",
        "description": "메트릭·로그·트레이스에서 이상을 찾고, 영향·원인·수정·독립 복구 검증과 재발 방지를 하나의 업무로 연결합니다.",
        "inputs": [
          "대상 서비스·환경·버전과 변경 권한",
          "운영 신호·장애 시간·정상 비교 구간",
          "재현 환경과 사용자 영향·복구 완료 기준"
        ],
        "acceptance": [
          "대상 서비스·시간·버전이 고정되고 지표·로그·트레이스의 누락 상태가 드러난다",
          "장애·원인 가설·수정 대상이 추적되고 변경 전 실패와 변경 후 결과가 대조된다",
          "독립 회귀와 사용 경로를 검증하고 재발 감시 조건·담당·기한을 남긴다",
          "승인 범위 밖 운영 변경과 관측되지 않은 결과는 실행 완료로 기록하지 않는다"
        ],
        "stages": [
          {
            "id": "monitoring-baseline",
            "name": "모니터링 범위·기준선",
            "skills": [
              "snc-operations-monitoring-baseline",
              "snc-development-observability"
            ],
            "mode": "sequential",
            "dependsOn": [],
            "contract": {
              "inputs": [
                "서비스·환경·버전과 조회·변경 범위",
                "시간대·집계 주기·대조할 정상 구간",
                "기존 SLI/SLO·경보·데이터 소스"
              ],
              "outputs": [
                "대상·권한 확인 기록",
                "지표의 정의·분모·기준선·데이터 신선도 표"
              ],
              "checks": [
                "환경·서비스·버전·시간대가 고정됐다",
                "같은 분모·단위·집계 주기의 정상 구간과 비교할 수 있다"
              ],
              "handoffStageId": "signal-correlation"
            }
          },
          {
            "id": "signal-correlation",
            "name": "메트릭·로그·트레이스 대조",
            "skills": [
              "snc-operations-signal-correlation",
              "snc-code-trace"
            ],
            "mode": "sequential",
            "dependsOn": [
              "monitoring-baseline"
            ],
            "contract": {
              "inputs": [
                "기준선과 증상 시각",
                "허용된 지표·로그·트레이스 조회 경로",
                "관측된 서비스·요청 상관 키"
              ],
              "outputs": [
                "관측 시각·조회 식·신호별 결과와 한계",
                "증상·배포·의존성의 시간선"
              ],
              "checks": [
                "두 신호 이상에서 시각과 대상을 대조하거나 한 신호만 확인한 이유를 기록했다",
                "신선도·누락·타임아웃이 결과에 반영됐다"
              ],
              "handoffStageId": "incident-triage"
            }
          },
          {
            "id": "incident-triage",
            "name": "경보 분류·영향 평가",
            "skills": [
              "snc-operations-incident-triage"
            ],
            "mode": "sequential",
            "dependsOn": [
              "signal-correlation"
            ],
            "contract": {
              "inputs": [
                "경보·증상 시간선과 영향받은 사용자 경로",
                "현재 SLO·온콜 책임과 복구 범위"
              ],
              "outputs": [
                "심각도·영향 범위·담당·다음 확인 시각",
                "완화 필요 여부와 재평가 조건"
              ],
              "checks": [
                "심각도 근거가 사용자 영향 또는 검증 가능한 서비스 기준과 연결됐다",
                "경보 중복 제거 과정에서 최초 관측과 영향 범위가 보존됐다"
              ],
              "handoffStageId": "root-cause"
            }
          },
          {
            "id": "root-cause",
            "name": "장애 원인 분석·재현",
            "skills": [
              "snc-operations-root-cause",
              "snc-code-debug"
            ],
            "mode": "sequential",
            "dependsOn": [
              "incident-triage"
            ],
            "contract": {
              "inputs": [
                "장애 시간선·증상·버전·변경 이력",
                "격리 환경과 재현용 입력·의존성"
              ],
              "outputs": [
                "재현 절차와 정상 대조군 결과",
                "근거·반증·수정 후보를 담은 원인 기록"
              ],
              "checks": [
                "대상 버전과 재현 입력이 기록됐다",
                "단순 시간 상관과 입증된 원인이 분리됐다"
              ],
              "handoffStageId": "controlled-remediation"
            }
          },
          {
            "id": "controlled-remediation",
            "name": "원인 수정·되돌리기",
            "skills": [
              "snc-operations-controlled-remediation",
              "snc-development-implementation"
            ],
            "mode": "sequential",
            "dependsOn": [
              "root-cause"
            ],
            "contract": {
              "inputs": [
                "검증한 원인·재현 테스트",
                "허용된 변경 범위·현재 버전",
                "복구 절차와 중단 조건"
              ],
              "outputs": [
                "변경 파일·설정 또는 완화 작업의 실제 상태",
                "실패 사례 검사·변경 전후·복구 절차"
              ],
              "checks": [
                "재현된 원인과 변경 대상이 연결됐다",
                "운영 반영 상태와 복구 지점이 명확하다"
              ],
              "handoffStageId": "recovery-verification"
            }
          },
          {
            "id": "recovery-verification",
            "name": "복구 확인·독립 회귀 검증",
            "skills": [
              "snc-operations-recovery-verification",
              "snc-testing-regression",
              "snc-testing-evidence"
            ],
            "mode": "sequential",
            "dependsOn": [
              "controlled-remediation"
            ],
            "contract": {
              "inputs": [
                "장애 재현 계약·변경 버전·검증 환경",
                "대조 구간·충분한 표본수·관측 종료 조건"
              ],
              "outputs": [
                "재현 및 독립 회귀 결과",
                "시간대·버전·표본수·대조 지표를 담은 복구 근거"
              ],
              "checks": [
                "같은 입력의 전후 결과와 독립 회귀 근거가 있다",
                "관측 도구나 운영 반영이 미확인인 항목이 통과로 집계되지 않았다"
              ],
              "handoffStageId": "incident-follow-up"
            }
          },
          {
            "id": "incident-follow-up",
            "name": "재발 방지·운영 인계",
            "skills": [
              "snc-operations-incident-follow-up",
              "snc-development-delivery"
            ],
            "mode": "sequential",
            "dependsOn": [
              "recovery-verification"
            ],
            "contract": {
              "inputs": [
                "원인·완화·수정·복구 근거",
                "현재 경보·대시보드와 운영 담당자"
              ],
              "outputs": [
                "장애 요약과 재발 방지 과제",
                "경보 검증 결과·담당·기한·운영 인계 기록"
              ],
              "checks": [
                "재발 감시 조건과 담당이 명확하다",
                "운영 이력과 공개 가능한 교훈이 구분됐다"
              ],
              "handoffStageId": null
            }
          }
        ],
        "requiredWorkflowId": "snc-common",
        "pipelines": [],
        "contentVersion": 1,
        "applicability": "연결되지 않은 관측 도구의 결과는 미실행으로 기록한다. 업무 시작 전 시스템 분석을 안내하고, 코드·리소스 분석이 필요한 경우 Graft·Graphify 자료를 연결한다."
      }
    ]
  }
}
```
