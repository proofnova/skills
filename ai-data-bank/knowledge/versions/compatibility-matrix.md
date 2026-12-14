---
id: snc-version-compatibility
title: SNC Java·Boot·Kubernetes·데이터 플랫폼 조합별 호환성 점검
domain: development
updated: 2026-11-15
source: https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.0-Migration-Guide;https://docs.spring.io/spring-boot/system-requirements.html;https://kubernetes.io/releases/version-skew-policy/;https://www.elastic.co/docs/deploy-manage/upgrade;https://www.jenkins.io/doc/book/platform-information/support-policy-java/
visibility: public
wiki: true
skills: snc-knowledge-wiki,snc-code-dependency-security,snc-development-architecture,snc-testing-regression
workflows: snc-development,snc-code,snc-testing,snc-erp
related: snc-version-library,snc-version-java,snc-version-spring-boot,snc-version-kubernetes,snc-version-jenkins,snc-version-fastapi,snc-version-harbor,snc-version-argo,snc-version-elasticsearch,snc-version-opensearch,snc-version-redis
tags: 버전 호환성,의존성 조합,마이그레이션
---

# SNC 조합별 호환성 점검

단일 제품의 버전보다 함께 배포되는 조합을 검증한다. 아래 표는 기술적 판단 경로이며 SNC 운영 환경에서 실행을 마친 인증표가 아니다. 정확한 patch·배포판·플러그인·지원 계약은 적용 시점에 기록한다.

| 조합 | 판단 기준 | 반드시 남길 증거 |
| --- | --- | --- |
| Java 8/11 + Boot 3 | Boot 3 최소 Java 17 조건을 충족하지 않는다. | JDK 실행 버전, compiler target, 기동 결과 |
| Boot 2.7 → 3.0 | Java 17·Framework 6·Security 6·Jakarta, 삭제 API와 설정을 함께 전환한다. | BOM/dependency tree, 인증·JPA·Validation·JSON 회귀 |
| Boot 3.5 → 4.0 | Framework 7·모듈화·Jackson 3·스타터/테스트 모듈 변경을 확인한다. | starter 목록, serialization diff, 기동·통합 시험 |
| Boot 4.1.2 + JDK | 기준일 시스템 요구 문서는 Java 17–27·Framework 7.0.10 이상을 명시한다. 다른 patch에는 별도 확인한다. | 고정 요구 문서, 빌드 도구·컨테이너·JDK 조합 |
| Jenkins + Java | controller/agent 실행 JDK와 앱 컴파일 JDK는 다르다. core별 Java policy를 확인한다. | core/agent/plugin·toolchain 목록, agent 접속·빌드 |
| Python + FastAPI | Python minor·Pydantic·Starlette·ASGI 서버와 wheel/ABI 지원을 함께 확인한다. | 잠금 파일, 새 venv 설치, OpenAPI·yield/streaming 회귀 |
| React + Node | 빌드/SSR 런타임과 React/DOM·프레임워크·타입을 구분한다. | engines/lockfile, 브라우저·hydration·RSC 보안 패치 |
| Kubernetes + CNI/CSI/Operator | upstream skew와 각 확장 구성의 지원표를 함께 충족해야 한다. | control plane/node/CLI·CRD 목록, drain·PVC·DNS |
| Argo + Kubernetes | CD/Workflows/Rollouts/Events마다 controller·CRD·CLI와 호환을 확인한다. | 렌더링 diff·RBAC·hook/wave·retry/abort·복구 |
| Harbor + DB/Redis/storage | 허용 upgrade path와 DB schema·artifact storage의 일관된 복원이 필요하다. | DB/설정/storage 백업 시점, digest·robot·scan·pull |
| Loki + schema/collector | TSDB/index·schema period·metadata·수집기 지원을 함께 확인한다. | 과거/신규 로그 조회, offset·retention·tenant 격리 |
| Prometheus + exporter/Operator | 서버 major·scrape Content-Type·PromQL·CRD와 룰을 대조한다. | promtool 결과, target up·query/alert diff·TSDB 복원 |
| Elasticsearch + index/client | 공식 major 경로·index 생성 버전·REST client·플러그인을 분리한다. | Upgrade Assistant, 재색인·snapshot 복원·검색 비교 |
| OpenSearch + plugin/JDK | Elasticsearch와 독립적으로, 인접 major·plugin·JDK 호환을 확인한다. | 고정 plugin 목록, 기동·복원/재색인·권한 검증 |
| Redis + client/module | RESP·ACL/TLS·RDB/AOF·모듈·failover를 함께 확인한다. | 키/TTL 대사·복원·승격·재접속·라이선스 확인 |
| SAP + Java/API/platform | SAP edition/release·PAM·SDK·공개 API를 확인하며 일반 Java 지식으로 SAP 인증을 대체하지 않는다. | 구성 export·지원 경로·ATC·인터페이스·금액 대사 |

## 중단·복구 기준

지원되지 않는 전환 경로, 복원 미확인 백업, 불일치 schema·플러그인, 권한 확대, 데이터 대사 차이가 있으면 해당 전환을 보류한다. 앱 이미지 복원과 DB/TSDB/index schema 되돌리기를 같은 절차로 취급하지 않는다. 쓰기 중 발생한 변경 데이터 처리와 복구 허용 손실·시간을 먼저 정한다.

Windows/Linux 공통 구현과 실제 서버 지원 범위를 구분한다. Linux 서버 제품을 Windows에서 관리할 수 있다는 사실이 Windows native 서버 지원을 의미하지 않는다. 실행 환경별 JDK/Node/Python 바이너리·venv·node_modules·네이티브 드라이버는 별도로 준비한다.
