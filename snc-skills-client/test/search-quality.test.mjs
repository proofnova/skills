// Guards the local search against accuracy and speed regressions (numbers from eval/search-eval.mjs).
// The floors sit a little under the measured values so a ranking change that loses ground fails here.
// 2026-12-11 with synonyms.json, knowledge/expansions.json (ask 0.5) and mix 0.65: dev top1 0.925 / MRR 0.96,
// holdout (now tuned on) top1 0.91 / MRR 0.942, holdout2 top1 0.877 / top10 1 / MRR 0.924, paraphrase top1 0.813.
// 2026-12-13 with meaning search (semantic.mjs, 30%): dev 0.925 / 0.959, holdout 0.93 / 0.958, holdout2 0.938 /
// MRR 0.967, paraphrase 0.844. Where the model is not installed the word-only floors apply.
const floor=(result,words,meaning)=>result.semantic?meaning:words;
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {measure} from '../eval/search-eval.mjs';
import {readFile} from 'node:fs/promises';
import {defaultExpansions,openSearchIndex,queryWords,stem,thesaurus} from '../search-index.mjs';

test('개발용 질문: 1위·10위 안 정답률과 MRR이 기준 이상이고 키워드 방식보다 낫다', async () => {
  const result = await measure({set: 'dev', repeat: 2});
  assert.equal(result.sqlite.queries, 80);
  assert.ok(result.sqlite.top1 >= 0.9, 'top1 ' + result.sqlite.top1);
  assert.ok(result.sqlite.top10 >= 0.98, 'top10 ' + result.sqlite.top10);
  assert.ok(result.sqlite.mrr >= 0.94, 'MRR ' + result.sqlite.mrr);
  assert.ok(result.sqlite.mrr > result.keyword.mrr + 0.1);
  assert.equal(result.unchanged, 0);
});

test('판정용 숨김 질문: 정답률과 MRR이 기준 이상이고 검색이 빠르다', async () => {
  const result = await measure({set: 'holdout', repeat: 2});
  assert.equal(result.sqlite.queries, 100);
  assert.ok(result.sqlite.top1 >= floor(result, 0.88, 0.9), 'top1 ' + result.sqlite.top1);
  assert.ok(result.sqlite.top10 >= 0.97, 'top10 ' + result.sqlite.top10);
  assert.ok(result.sqlite.mrr >= floor(result, 0.92, 0.94), 'MRR ' + result.sqlite.mrr);
  assert.ok(result.sqlite.p95ms < 20, 'p95 ' + result.sqlite.p95ms + 'ms');
  assert.ok(result.indexMs < 2000, 'index ' + result.indexMs + 'ms');
});

test('새 판정용 질문(문체 4종): 정답률과 바꿔 말한 질문의 1위가 기준 이상이다', async () => {
  const result = await measure({set: 'holdout2', repeat: 2});
  assert.equal(result.sqlite.queries, 130);
  assert.ok(result.sqlite.top1 >= floor(result, 0.85, 0.91), 'top1 ' + result.sqlite.top1);
  assert.ok(result.sqlite.top10 >= 0.97, 'top10 ' + result.sqlite.top10);
  assert.ok(result.sqlite.mrr >= floor(result, 0.9, 0.95), 'MRR ' + result.sqlite.mrr);
  assert.ok(result.sqlite.byStyle.paraphrase.top1 >= floor(result, 0.75, 0.8), 'paraphrase ' + result.sqlite.byStyle.paraphrase.top1);
  assert.ok(result.sqlite.mrr > result.keyword.mrr + 0.15);
  assert.ok(result.sqlite.p95ms < 20, 'p95 ' + result.sqlite.p95ms + 'ms');
});

test('다른 말로 쓴 질문 단어도 동의어로 문서를 찾는다', async t => {
  const find = thesaurus([['권한 검사', '인가', 'authorization'], ['남의 문서', '타인 문서']]);
  assert.deepEqual(find('남의 문서가 권한검사 없이 열림').map(f => f.term), ['권한 검사', '남의 문서']);
  assert.deepEqual(find('Authorization로 막기').map(f => f.term), ['authorization']);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'snc-search-syn-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const groups = [['남의', '타인', '다른 사용자']];
  const docs = [
    {id: 'auth', title: '객체 접근', content: '다른 사용자 문서를 id만 바꿔 열 수 있으면 막는다'},
    {id: 'list', title: '목록 화면', content: '목록 화면에서 문서를 열 때 열림 표시'},
    ...Array.from({length: 20}, (_, i) => ({id: 'x' + i, title: '기타 ' + i, content: (i % 2 ? '창 열림 ' : '관련 없는 내용 ') + i})),
  ];
  const plain = openSearchIndex(path.join(directory, 'a.db'), {synonyms: []});
  const expanded = openSearchIndex(path.join(directory, 'b.db'), {synonyms: groups});
  t.after(() => { plain.close(); expanded.close(); });
  plain.replaceScope('p', docs); expanded.replaceScope('p', docs);
  assert.equal(plain.search('남의 문서가 열림', ['p'])[0].id, 'list');
  assert.equal(expanded.search('남의 문서가 열림', ['p'])[0].id, 'auth');
});

test('조사·어미를 떼어 질문 단어의 어간을 찾는다', () => {
  assert.equal(stem('금액을'), '금액');
  assert.equal(stem('검증하려면'), '검증');
  assert.equal(stem('정의'), '정의');
  assert.deepEqual(queryWords('금액을 Redis로'), ['금액', 'redis', '로']);
});

test('질문 단어를 골고루 담은 문서가 한 조각만 반복한 문서보다 앞선다', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'snc-search-rank-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const index = openSearchIndex(path.join(directory, 'search.db'));
  t.after(() => index.close());
  index.replaceScope('p', [
    {id: 'repeat', title: '배포 목록', content: '배포 배포 배포 배포 배포 배포 배포 배포 일정'},
    {id: 'cover', title: '운영 절차', content: '배포 후 장애가 나면 롤백하고 복구 여부를 확인한다'},
    ...Array.from({length: 20}, (_, i) => ({id: 'other' + i, title: '기타 ' + i, content: '관련 없는 문서 ' + i})),
  ]);
  assert.equal(index.search('배포 장애 롤백 복구', ['p'])[0].id, 'cover');
});

test('번들 문서마다 예상 요청이 있고, 예상 요청만 겹치는 질문도 찾는다', async t => {
  const manifest = JSON.parse(await readFile(new URL('../knowledge/manifest.json', import.meta.url), 'utf8'));
  const asks = defaultExpansions();
  const missing = manifest.map(doc => doc.kind + ':' + doc.id).filter(key => !asks[key]?.length);
  assert.deepEqual(missing, [], '예상 요청이 없는 문서 (새 문서는 knowledge/expansions.json에 추가)');
  assert.deepEqual(Object.keys(asks).filter(key => !manifest.some(doc => doc.kind + ':' + doc.id === key)), []);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'snc-search-ask-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const index = openSearchIndex(path.join(directory, 'search.db'), {synonyms: []});
  t.after(() => index.close());
  index.replaceScope('p', [
    {id: 'scope', title: '대상과 금지사항 대조', content: '작업 시작 때 허용 행동을 확인한다', asks: ['왜 시키지도 않은 걸 넣었어']},
    ...Array.from({length: 20}, (_, i) => ({id: 'x' + i, title: '기타 ' + i, content: '관련 없는 내용 ' + i})),
  ]);
  assert.equal(index.search('시키지도 않은 걸 왜 넣었냐', ['p'])[0].id, 'scope');
});
