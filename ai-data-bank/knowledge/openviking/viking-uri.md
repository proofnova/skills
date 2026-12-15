---
id: snc-openviking-viking-uri
title: 프로필별 Viking URI와 저장 경로
domain: openviking
updated: 2026-11-14
source: https://github.com/volcengine/OpenViking ; https://docs.openviking.ai/en/guides/01-configuration
visibility: public
wiki: true
related: openviking-integration, snc-openviking-explicit-graph
skills: snc-knowledge-recall
workflows: 
tags: OpenViking,권한
---

# 프로필별 Viking URI와 저장 경로

여러 프로젝트·사용자의 데이터가 같은 서버에 있다.

## SNC 적용 기준

URL·계정·사용자·namespace를 프로필별로 지정한다. URI는 안정적으로 유지하고 같은 콘텐츠의 반복 업로드로 이름이 늘어나지 않게 한다. namespace는 보안 격리 자체가 아니다.

## 확인과 근거

서버 계정·ACL과 조회 범위를 실제 요청으로 확인하고 다른 사용자 프로필의 체크포인트를 재사용하지 않는다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
