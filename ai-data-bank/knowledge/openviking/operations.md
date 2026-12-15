---
id: openviking-operations
title: OpenViking 서버 준비와 원격 사용
domain: openviking
updated: 2026-11-14
source: https://docs.openviking.ai/en/guides/01-configuration ; https://docs.openviking.ai/en/getting-started/03-quickstart-server
visibility: public
wiki: false
related: snc-openviking-unified-bank, snc-openviking-health-readiness
skills: snc-knowledge-recall, snc-knowledge-update
tags: OpenViking,로컬 임베딩
---

# OpenViking 서버 준비와 원격 사용

SNC 로컬 구성은 ai-data-bank/.local의 전용 Python 환경·설정·모델·서버 저장소를 사용한다. 공개 원본·업무·스킬·실제 이력도 ai-data-bank 안에 보관한다. 설치 여부와 실제 서버 준비·저장·검색 결과는 docs/LOCAL_STATUS.md에서 확인한다.

## 로컬 실행

scripts/install-local.ps1은 공식 OpenViking 0.5.5와 llama-cpp-python 0.3.36 CPU 런타임을 설치한다. 모델은 bge-small-zh-v1.5-f16 GGUF, 512차원이며 openviking/local-model.json에 원본과 SHA-256을 기록했다. 모델과 설치 환경은 Git에서 제외한다.

scripts/configure_local.py가 .local/ov.conf를 만들고 scripts/start-local.ps1이 127.0.0.1:1933 서버와 전체 데이터 변경분 동기화 작업을 실행한다. 실제 서버의 생존·준비·접근·원문 읽기·검색을 각각 확인한다. 서버와 동기화 로그는 runtime/logs에 둔다.

## 처리 범위

로컬 설정은 vectors_only를 사용한다. 실제 임베딩을 만들고 원문을 보관하며 생성 모델을 통한 요약·메모리 추출은 실행하지 않는다. 원문 전체 길이와 임베딩 입력 길이는 다르다. 로컬 모델의 한국어 검색 품질은 실제 질의로 확인하고 모델·차원 변경 시 기존 벡터와 혼합하지 않는다.

## 개인별 원격 연결

openviking/ov.conf.example은 외부 모델 공급자를 사용하는 별도 서버 예시다. 원격 서버의 모델·자격증명·HTTPS·계정·ACL은 운영 환경에 맞춰 구성한다. 클라이언트 프로필의 namespace만으로 보안 격리를 보장하지 않는다. 기본 로컬 dev 인증 서버를 외부 주소로 바꾸기만 해서 공개하지 않는다.

GitHub는 공개 원본을 공유하며 실행 중인 서버·모델·비공개 업무 이력의 상시 서비스를 제공하지 않는다. 원격 접근을 하려면 별도 서버와 인증을 구성하거나 개인 PC에 같은 원본을 받아 로컬로 실행한다.
