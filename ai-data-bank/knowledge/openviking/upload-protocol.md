---
id: snc-openviking-upload-protocol
title: 원격 경로 대신 실제 파일 업로드
domain: openviking
updated: 2026-11-14
source: https://github.com/volcengine/OpenViking ; https://docs.openviking.ai/en/guides/01-configuration
visibility: public
wiki: true
related: openviking-integration, snc-openviking-viking-uri
skills: snc-knowledge-update
workflows: 
tags: OpenViking,파일 경로
---

# 원격 경로 대신 실제 파일 업로드

원격 서버에 클라이언트의 C: 경로를 전달해 파일을 찾지 못한다.

## SNC 적용 기준

multipart temp_upload에 실제 바이트를 보내고 반환 ID로 resources를 호출한다. 파일 형식과 고정 목적 URI·create_parent·처리 모드를 명시한다.

## 확인과 근거

클라이언트와 다른 파일 시스템의 서버에서도 원본 내용과 해시가 보존되는지 확인한다.

## 적용 범위

공개 기술·절차 자료를 참고한 SNC 구현·검증 지침이다. 고객별 설정이나 실제 현장 규정이 필요한 값은 원문 확인 후 정한다. 현재 시스템에서 실연동 검증했다는 뜻은 아니다.
