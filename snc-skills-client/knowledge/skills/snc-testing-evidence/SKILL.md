---
name: snc-testing-evidence
description: "SNC 검증 결과를 실행 환경과 연결해 인수 자료로 남긴다."
---

# 검증 근거 정리

SNC 검증 결과를 실행 환경과 연결해 인수 자료로 남긴다.

## 입력

- 실행 명령과 원본 결과
- 대상 코드·환경·시각
- 요구별 기대 결과

## 수행

1. 결과를 요구·버전·명령·환경·시각과 묶는다
2. PASS/FAIL/BLOCKED/NOT_RUN/NOT_APPLICABLE을 근거와 함께 구분한다
3. 민감 값을 제외한 로그·트레이스·화면·원문 해시를 연결한다
4. 다음 사람이 같은 조건에서 재현할 수 있는 절차를 남긴다

## 산출물과 인계

- 검증 결과 색인과 증거 파일
- 실패·미실행·환경 제한 목록

다음 검토·인계 조각: [snc-positive-review](../snc-positive-review/SKILL.md), [snc-negative-review](../snc-negative-review/SKILL.md).

## 통과 기준

- 통과 수와 실제 실행 결과가 맞는다
- 스크린샷의 상태·코드 버전·저장 revision이 서로 모순되지 않는다

## 실패·재개

원본 로그나 대상 버전이 없으면 검증 완료를 확정하지 않고 확보 가능한 증거부터 복원한다.

## 점검 사례

Windows와 Linux에서 실행한 명령이 다르면 각 환경 결과를 따로 남기고 Linux 엔진 미실행을 명시한다.
