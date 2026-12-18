import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createClientRecords} from '../client-records.mjs';

// 업데이트 때 세션이 사라지지 않게: records live in the app's user profile, not the app folder an update replaces.
const settings = {server: 'https://snc.example', license: 'kept'};
const account = createHash('sha256').update(JSON.stringify([settings.server, settings.license])).digest('hex');
const records = sessions => ({deviceId: 'd', records: {}, console: {sessions, turns: [], turn_dispatch: []}});
const session = (id, title) => ({id, title, target: 'null', archived: 0, favorite: 0, updated: 1000});
function server() {
  const asked = [];
  const request = async (_settings, _method, route) => {
    asked.push(route);
    return route === '/api/client/authorize' ? Response.json({storage: 'client', licenseId: settings.license})
      : route === '/api/client/import' ? Response.json({records: {}, console: {sessions: [], turns: [], turn_dispatch: []}})
        : Response.json({error: 'not asked'}, {status: 500});
  };
  return {request, asked};
}
const listed = async client => (await client.prepare(settings)).state.console.sessions.map(row => row.title);
async function folders(t) {
  const base = await mkdtemp(join(tmpdir(), 'snc-records-place-'));
  t.after(() => rm(base, {recursive: true, force: true}));
  return {profile: join(base, 'profile'), appBank: join(base, 'snc-skills-client', 'ai-data-bank')};
}

test('세션 기록: 앱 폴더(ai-data-bank)에 있던 기록은 사용자 프로필로 한 번 옮기고, 앱 폴더를 통째로 바꿔도 남는다', async t => {
  const {profile, appBank} = await folders(t);
  const old = join(appBank, 'runtime', 'client-records', account);
  await mkdir(old, {recursive: true});
  await writeFile(join(old, 'records.json'), JSON.stringify(records([session('s1', '예전 세션')])));
  const first = server();
  const client = createClientRecords({directory: () => profile, legacy: () => [appBank], request: first.request, index() {}});
  assert.deepEqual(await listed(client), ['예전 세션']);
  assert.equal(first.asked.includes('/api/client/import'), false, '옮긴 기록이 있으면 서버에서 새로 받지 않음');
  assert.ok(existsSync(join(profile, 'runtime', 'client-records', account, 'records.json')));
  // An update that deletes and replaces the app folder: the next start still has the sessions.
  await rm(join(appBank, '..'), {recursive: true, force: true});
  const again = createClientRecords({directory: () => profile, legacy: () => [appBank], request: server().request, index() {}});
  assert.deepEqual(await listed(again), ['예전 세션']);
});

test('세션 기록: 프로필에 이미 있으면 앱 폴더의 예전 기록으로 덮지 않는다', async t => {
  const {profile, appBank} = await folders(t);
  for (const [root, title] of [[join(profile, 'runtime'), '지금 세션'], [join(appBank, 'runtime'), '예전 세션']]) {
    await mkdir(join(root, 'client-records', account), {recursive: true});
    await writeFile(join(root, 'client-records', account, 'records.json'), JSON.stringify(records([session('s', title)])));
  }
  const client = createClientRecords({directory: profile, legacy: [appBank], request: server().request, index() {}});
  assert.deepEqual(await listed(client), ['지금 세션']);
});

test('세션 기록: 파일이 깨지면(복사·전원 꺼짐 중 잘림) 마지막으로 연 때의 사본으로 되살린다', async t => {
  const {profile} = await folders(t);
  const folder = join(profile, 'runtime', 'client-records', account);
  const make = () => createClientRecords({directory: profile, request: server().request, index() {}});
  await mkdir(folder, {recursive: true});
  await writeFile(join(folder, 'records.json'), JSON.stringify(records([session('s1', '살릴 세션')])));
  // Opened once (the copy is made), then the file is cut off.
  assert.deepEqual(await listed(make()), ['살릴 세션']);
  const whole = await readFile(join(folder, 'records.json'), 'utf8');
  await writeFile(join(folder, 'records.json'), whole.slice(0, 20));
  assert.deepEqual(await listed(make()), ['살릴 세션']);
  assert.doesNotThrow(() => JSON.parse(whole));
  assert.equal(JSON.parse(await readFile(join(folder, 'records.json'), 'utf8')).console.sessions[0].title, '살릴 세션');
});
