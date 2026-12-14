---
name: snc-knowledge-wiki
description: "SNC 공통 필수 Wiki 기술 지식을 명시적 루트·출처·해시로 조회·갱신한다."
---

# 용어·절차·검증 지식

SNC 공통 필수 Wiki 기술 지식을 명시적 루트·출처·해시로 조회·갱신한다.

## 입력

- 명시적 Wiki 루트·질문
- wiki: true 기술 Markdown
- 출처·기준일·원문 해시

## 수행

1. wiki/config.json의 소유자와 루트를 확인한다
2. wiki-query로 필요한 기술 지식만 좁혀 읽는다
3. 사실·기술 버전·출처·검증 범위를 대조한다
4. 갱신 후 색인·해시·관계와 wiki-lint를 확인한다

## 산출물과 인계

- Wiki 근거·적용 범위·갱신 차이
- 적격 문서와 조회/색인 결과

다음 검토·인계 조각: [snc-work-orchestration](../snc-work-orchestration/SKILL.md).

## 통과 기준

- 업무·스킬·개인 이력 객체가 Wiki 지도에 섞이지 않는다
- 해시가 달라진 원문은 갱신 전 근거로 사용하지 않는다

## 실패·재개

출처나 적용 버전이 불명확하면 참고 정보로 표시하고 검증된 최신 사실로 단정하지 않는다.

## 점검 사례

기술 문서를 수정한 뒤 이전 해시가 남으면 조회를 중지하고 원문 기준으로 색인을 갱신한다.

## Wiki 조회·갱신 명령

# SNC Wiki 기술 지식

명시적 루트는 ai-data-bank/wiki/config.json의 root(기본 knowledge)이다. wiki: true인 Markdown만 Wiki 색인과 지식 지도에 포함한다. 업무·스킬 정의, 개인 설정과 작업 이력은 데이터 뱅크에 보관하되 Wiki 기술 지식과 섞지 않는다.

작업 전에 사용자에게 시스템 분석을 안내한다. 파일·심볼·의존 관계는 Graft, API·패키지·설정·자원은 Graphify에 각각 저장하며 Wiki는 재사용할 기술 지식을 관리한다. 대시보드 업무 준비 → 시스템 분석 실행 또는 `python scripts/analyze.py --root <프로젝트> --project SNC`를 데이터 뱅크에서 실행한다. 기본 분석기는 SNC 정적 추출이며 외부 엔진 실행을 주장하지 않는다.

필요한 지식만 좁혀 조회한다. 데이터 뱅크에서 `python scripts/knowledge_maps.py wiki-query "검색어" --limit 5`를 실행한다. 결과의 source·path·sha256·updated를 확인하고 NO_RELEVANT_KNOWLEDGE이면 근거를 추가 조사한다. 검색 적중이나 최근 갱신 날짜 자체를 사실 검증 완료로 해석하지 않는다.

갱신할 때 기존 출처 원문을 보존하고 기술 버전·기준일·공식 URL·검증 범위를 기록한다. 비밀 값·로그인 정보·개인 이력은 공개 Wiki에 넣지 않는다. 변경 후 `python scripts/bank.py refresh --skills-root <snc-skills 경로>`, `python scripts/knowledge_maps.py wiki-lint`로 색인·해시·관계를 검증한다. Wiki/Graft/Graphify 지도·스킬·업무·이력 모두 ai-data-bank의 OpenViking 동기화 대상이다.

명령의 python은 Windows의 Python 3.10+ 실행기이다. Linux에서는 python3를 사용한다. 경로는 현재 체크아웃 기준으로 해석하고 공백이 있으면 인자로 인용한다. 운영체제별 시작 래퍼도 동일 Python 구현을 호출한다.
