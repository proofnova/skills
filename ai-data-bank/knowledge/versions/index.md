---
id: snc-version-library
title: SNC 기술별 버전 지식 총목차
domain: development
updated: 2026-11-15
source: https://react.dev/versions;https://kubernetes.io/releases/;https://docs.spring.io/spring-boot/system-requirements.html
visibility: public
wiki: true
skills: snc-knowledge-wiki,snc-knowledge-recall,snc-code-dependency-security,snc-development-architecture
workflows: snc-development,snc-code,snc-testing,snc-erp
related: snc-version-java,snc-version-spring,snc-version-spring-boot,snc-version-python,snc-version-node,snc-version-react,snc-version-fastapi,snc-version-sap,snc-version-cncf,snc-version-kubernetes,snc-version-loki,snc-version-prometheus,snc-version-elasticsearch,snc-version-redis,snc-version-opensearch,snc-version-jenkins,snc-version-harbor,snc-version-argo,snc-version-compatibility
tags: 기술 버전,호환성,마이그레이션
---

# SNC 기술별 버전 지식 총목차

18개 기술의 123개 버전·전환 구간과 제품별 목차를 제공한다. 버전 계열 지식이며 모든 패치의 소스 코드를 분석하거나 모델 가중치를 학습한 결과는 아니다. 실제 적용 버전의 공식 릴리스 노트·지원 상태·잠금 의존성을 다시 확인한다.

| 분류 | 기술 | 구분 기준 |
| --- | --- | --- |
| JVM | [Java](java/index.md) | JDK 8–27, LTS·비 LTS, 공급자·컴파일 타깃 |
| 애플리케이션 | [Spring](spring/index.md) · [Spring Boot](spring-boot/index.md) | Framework 4–7, Boot 1–4, Java·Security·Jakarta·BOM |
| 프런트엔드 | [React](react/index.md) | 15–19, Hooks·root·SSR/RSC·프레임워크 |
| 런타임 | [Python](python/index.md) · [Node.js](node/index.md) | Python 2.7/3.5–3.15, Node 10–27, ABI·패키징·LTS |
| API | [FastAPI](fastapi/index.md) | 0.x 전환 구간, Python·Pydantic·Starlette·ASGI |
| ERP | [SAP](sap/index.md) | ECC/EHP, S/4HANA release/edition, ABAP Cloud |
| 플랫폼 | [CNCF](cncf/index.md) · [Kubernetes](kubernetes/index.md) | 프로젝트 성숙도, K8s minor·API·skew·CNI/CSI |
| 관측 | [Loki](loki/index.md) · [Prometheus](prometheus/index.md) | 저장 schema·수집기, TSDB·PromQL·룰·Operator |
| 검색 | [Elasticsearch](elasticsearch/index.md) · [OpenSearch](opensearch/index.md) | major·index·client·plugin·snapshot/reindex |
| 데이터 | [Redis](redis/index.md) | 5–8, Stack·모듈·persistence·ACL·Cluster |
| 전달 | [Jenkins](jenkins/index.md) · [Harbor](harbor/index.md) · [Argo](argo/index.md) | core/Java/plugin, DB/artifact, CD/Workflows/Rollouts/Events |

## 조회와 적용 순서

1. 대상 제품·edition·정확한 버전과 OS/CPU를 식별한다. 제품명이 같아도 서버·클라이언트·플러그인·chart 버전은 따로 확인한다.
2. 출발/목표 버전 문서와 [조합별 호환성](compatibility-matrix.md)을 읽는다. 필요한 중간 업그레이드와 데이터 변환을 확인한다.
3. 문서의 sourceChecked·reviewDue와 sourceAccess를 확인한다. HTTP 200은 내용 확인이나 실제 호환성 시험을 의미하지 않는다. JAVASCRIPT_PORTAL은 본문 수집이 안 된 포털이다.
4. 업무 시작 전에 시스템 분석을 안내한다. 파일·심볼은 Graft, 패키지·API·설정 자원은 Graphify로 분석하고 이 Wiki의 재사용 지식을 함께 조회한다.
5. 권장 검증 사례를 실제 대상 환경에서 수행한 뒤 버전·결과·미확인 항목을 업무 이력에 남긴다. 기술 참고 문서를 운영 실행 증거로 사용하지 않는다.

Windows에서는 `python`, Linux에서는 `python3`로 같은 스크립트를 실행한다. 아래 명령은 데이터 뱅크 루트 기준이며 경로에 공백이 있으면 인용한다.

```text
python scripts/knowledge_maps.py wiki-query "Spring Boot 3.0 Jakarta" --limit 5
python scripts/knowledge_maps.py wiki-query "Kubernetes 1.25 PodSecurityPolicy" --limit 5
python scripts/bank.py read snc-version-java-21
python scripts/version_wiki.py check
```

## 갱신 원본

`wiki/technology-catalog.json`은 선별한 기술 사실·주의점·검증 설계 원본이다. `scripts/version_wiki.py build`로 Markdown을 재생성하고 `check`로 해시·관계·링크를 확인한다. 원본의 사실을 사람이 검토한 후 갱신하며, 외부 내용을 자동으로 덮어쓰지 않는다.

`audit-sources`는 명시적으로 호출했을 때 공식 URL의 HTTP 상태·응답 해시·본문 유형을 기록한다. 공식 사이트가 자바스크립트 포털이거나 로그인 문서이면 그 한계를 보존한다. 기존 Wiki 7일 검토 정책을 따르며 날짜만 바꿔 최신 검증을 주장하지 않는다.

전체 지식·스킬·업무·이력은 ai-data-bank에 보관한다. 지식 지도에는 `wiki: true` 기술 문서만 표시하며 Graphify/Graft·실제 업무 이력은 각 저장소에서 관리한다.
