---
id: snc-version-cncf-supply-chain
title: CNCF 공급망·프로젝트 선정 버전별 전환·검증
domain: development
updated: 2026-11-15
source: https://tag-security.cncf.io/community/assessments/
visibility: public
wiki: true
technology: cncf
versionFamily: 공급망·프로젝트 선정
sourceChecked: 2026-11-15
reviewDue: 2026-11-22
sourceAccess: HTML_DOCUMENT
verification: source-backed-reference; deployment-not-tested
skills: snc-development-architecture,snc-development-implementation,snc-code-dependency-security,snc-testing-regression
workflows: snc-development,snc-code,snc-testing
related: snc-version-cncf,snc-version-kubernetes,snc-version-prometheus,snc-version-harbor,snc-version-argo
tags: CNCF,버전 호환성,마이그레이션
---

# CNCF 공급망·프로젝트 선정 버전별 전환·검증

CNCF 공급망·프로젝트 선정: 프로젝트 출처와 버전·이미지 digest·서명·SBOM을 연결해 관리한다.

기준일 2026-11-15. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.

## 변경점과 적용 범위

프로젝트 출처와 버전·이미지 digest·서명·SBOM을 연결해 관리한다.

## 호환성 확인

공식 artifact와 재배포 이미지·Helm chart의 소유자/라이선스를 구분한다.

## 전환 시 주의

tag 변경과 서명 누락·취약 의존성의 영향을 점검한다.

## 권장 검증 사례

1. Harbor 서명 정책·CI provenance·런타임 배포 digest가 연결되는지 확인한다.
2. 프로젝트 보안 신고·릴리스·의존성·복구 문서와 실제 운영 담당자를 확인한다.
3. 테넌트 격리·업그레이드·백업 복원·관측을 PoC 평가표로 비교한다.

## SNC 적용 절차

1. 요구 기능·실제 프로젝트·버전·성숙도·라이선스·운영 주체를 기록한다.
2. 공식 project page·보안 정책·release·호환성 표를 확인한다.
3. PoC에서 장애·복구·가시성·데이터 이동성과 자원 비용을 비교한다.
4. 공급망·이미지 서명·SBOM·권한·업데이트 책임을 운영 계약으로 정한다.

## Windows·Linux 실행 환경

프로젝트의 OS 지원과 컨트롤플레인·worker·클라이언트 지원을 분리한다. Windows 지원이 없는 서버는 Linux 또는 문서상 지원 플랫폼에 배치한다.

## 결과·실패 시 인계

성숙도 확인일·평가 대상 버전·운영 책임·보안 업데이트·대체/철수 조건을 인계한다. CNCF 단계만으로 SLA나 안전성이 보장되지는 않는다.

## 관련 기술

- [kubernetes](../kubernetes/index.md)
- [prometheus](../prometheus/index.md)
- [harbor](../harbor/index.md)
- [argo](../argo/index.md)

## 공식 근거와 갱신

- https://tag-security.cncf.io/community/assessments/ — HTML_DOCUMENT

latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.
