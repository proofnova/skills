import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {openSearchIndex,summary,terms} from '../search-index.mjs';
import {createLocalSearch} from '../local-search.mjs';

const moduleURL = new URL('../local-search.mjs', import.meta.url);
const client = fileURLToPath(new URL('..', import.meta.url));

test('source data bank paths resolve from the client directory regardless of the launch folder', () => {
  const command = `const {localBank} = await import(${JSON.stringify(moduleURL.href)}); console.log(localBank());`;
  const resolveBank = configured => execFileSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', command], {
    cwd: os.tmpdir(),
    env: {...process.env, SNC_CLIENT_DATA_BANK: configured, WSL_DISTRO_NAME: ''},
    encoding: 'utf8',
  }).trim();
  assert.equal(resolveBank(''), path.join(client, 'ai-data-bank'));
  assert.equal(resolveBank('./ai-data-bank/team-a'), path.join(client, 'ai-data-bank', 'team-a'));
  const existing = path.join(os.tmpdir(), 'existing-data-bank');
  assert.equal(resolveBank(existing), existing);
});

test('Korean is indexed as two-character pieces so particles do not hide a word', () => {
  assert.deepEqual(terms('금액을 Spring-Boot'), ['금액', '액을', 'spring', 'boot']);
  assert.deepEqual(terms('돈'), ['돈']);
  assert.equal(summary('---\r\nid: x\r\n---\r\n\r\n# 제목\r\n\r\n첫 문장이다.\r\n'), '첫 문장이다.');
  assert.equal(summary('---\ndescription: "설명이다."\n---\n# 제목\n본문'), '설명이다.');
});

test('the index updates, skips unchanged documents, removes missing ones and keeps scopes apart', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'snc-search-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const index = openSearchIndex(path.join(directory, 'search.db'));
  t.after(() => index.close());
  const docs = [
    {id: 'a', title: '금액 반올림', content: '소수점 정밀도와 통화 계산'},
    {id: 'b', title: '배포 복구', content: '장애 뒤 복구 확인'},
  ];
  assert.equal(index.replaceScope('public', docs), 2);
  assert.equal(index.replaceScope('public', docs), 0);
  assert.equal(index.search('금액을 계산할 때 반올림', ['public'])[0].id, 'a');
  assert.equal(index.search('복구했는지', ['public'])[0].id, 'b');
  index.replaceScope('private:x', [{id: 'r', title: '비공개 기록', content: '복구 메모'}]);
  assert.deepEqual(index.search('복구', ['public']).map(r => r.id), ['b']);
  assert.ok(index.search('복구', ['public', 'private:x']).some(r => r.id === 'r'));
  assert.equal(index.replaceScope('public', [{...docs[0], content: '바뀐 본문'}]), 2);
  assert.deepEqual(index.search('복구', ['public']), []);
  assert.deepEqual(index.search('정밀도', ['public']), []);
  assert.equal(index.search('바뀐', ['public'])[0].id, 'a');
  assert.deepEqual(index.search('  "OR" * ', ['public']), []);
});

test('the client search indexes the bundled knowledge, finds records per account, and rebuilds a damaged file', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'snc-search-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  await writeFile(path.join(directory, 'search.db'), 'not a database');
  const search = createLocalSearch(directory);
  t.after(() => search.close());
  await search.start();
  const status = search.status();
  assert.equal(status.status, 'READY');
  assert.equal(status.indexed, status.total);
  const {results} = await search.search('Redis 8 업그레이드');
  assert.equal(results[0].id, 'snc-version-redis-8-x');
  assert.equal(results[0].kind, 'knowledge');
  assert.ok(results[0].abstract.length > 10);
  search.indexRecords('acct', {records: {workflows: {workflows: [{id: 'w1', name: '분기 정산 대사'}], events: []}, organization: {}, tasks: {tasks: []}},
    console: {sessions: [], turns: []}});
  const own = await search.search('정산 대사', 'acct');
  const record = own.results.find(r => r.kind === 'record');
  assert.ok(record);
  assert.equal(search.privateDocument('acct', record.id).title, '업무 · 분기 정산 대사');
  assert.ok(!(await search.search('정산 대사', 'other')).results.some(r => r.kind === 'record'));
  await assert.rejects(search.search(' '), /500자/);
});

test('a record preview shows the sentences inside the JSON', async () => {
  const {recordAbstract} = await import('../local-search.mjs');
  const preview = recordAbstract('# 대화 · 계산\n\n' + JSON.stringify({turns: [{request: '계산기 모듈을 구현해 줘', status: 'DONE', started: '2026-12-11T00:00:00Z'}]}, null, 2));
  assert.equal(preview, '계산기 모듈을 구현해 줘');
});

test('a search and the result opened after it are logged locally and become an evaluation query', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'snc-search-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const search = createLocalSearch(directory);
  t.after(() => search.close());
  await search.start();
  search.indexRecords('acct', {records: {workflows: {workflows: [{id: 'w1', name: '분기 정산 대사'}], events: []}, organization: {}, tasks: {tasks: []}},
    console: {sessions: [], turns: []}});
  const {results, searchId} = await search.search('Redis 8 업그레이드', 'acct');
  assert.ok(searchId);
  assert.deepEqual(await search.opened(searchId, results[1].kind, results[1].id), {logged: true});
  assert.deepEqual(await search.opened('unknown', 'knowledge', 'x'), {logged: false});
  const own = await search.search('정산 대사', 'acct');
  assert.deepEqual(await search.opened(own.searchId, 'record', own.results.find(r => r.kind === 'record').id), {logged: false});
  const file = path.join(directory, 'search-log.jsonl');
  const {stat, readFile} = await import('node:fs/promises');
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.ok(!(await readFile(file, 'utf8')).includes('record:'));
  const {logQueries} = await import('../eval/search-eval.mjs');
  assert.deepEqual(await logQueries(file), [{q: 'Redis 8 업그레이드', expect: results[1].kind + ':' + results[1].id, also: []}]);
});
