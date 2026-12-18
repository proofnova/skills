import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isUrl, localElectronZip, masked, mirrorFile, mirrorSources, parseMirrors, probeMirror, readMirrors, resolveMirror, saveMirror } from '../scripts/mirrors.mjs';

const temporaryWorkspace = () => mkdtemp(path.join(tmpdir(), 'snc-mirrors-'));

test('미러 파일은 SNC_MIRROR_ 항목만 읽고 저장 시 다른 항목을 보존한다', async () => {
  const workspace = await temporaryWorkspace();
  try {
    assert.deepEqual(parseMirrors('# 메모\nSNC_MIRROR_NPM=https://npm.local/\nOTHER=1\nSNC_MIRROR_PIP=\r\n'), { SNC_MIRROR_NPM: 'https://npm.local/' });
    const file = mirrorFile(workspace);
    assert.deepEqual(await readMirrors(file), {});
    await saveMirror(file, 'SNC_MIRROR_NPM', 'https://npm.local/');
    await saveMirror(file, 'SNC_MIRROR_PIP', 'https://pypi.local/simple');
    await saveMirror(file, 'SNC_MIRROR_NPM', 'https://npm2.local/');
    assert.deepEqual(await readMirrors(file), { SNC_MIRROR_NPM: 'https://npm2.local/', SNC_MIRROR_PIP: 'https://pypi.local/simple' });
    await assert.rejects(saveMirror(file, 'PATH', 'x'));
    await assert.rejects(saveMirror(file, 'SNC_MIRROR_NPM', 'a\nSNC_MIRROR_PIP=b'));
  } finally { await rm(workspace, { recursive: true, force: true }); }
});

test('URL·Git 주소와 로컬 경로를 구분하고 출력에서 계정 정보를 가린다', () => {
  assert.ok(isUrl('https://x/y') && isUrl('git@github.com:snclabs') && isUrl('ssh://git@host/x'));
  assert.ok(!isUrl('C:\\mirror\\wheels') && !isUrl('/opt/mirror'));
  assert.equal(masked('https://user:secret@nexus.local/npm/'), 'https://***@nexus.local/npm/');
});

test('차단된 기본 주소는 입력받은 미러로 바꾸고 저장하며 다음 실행은 묻지 않는다', async () => {
  const workspace = await temporaryWorkspace();
  const key = 'SNC_MIRROR_PIP';
  const before = process.env[key];
  delete process.env[key];
  try {
    const asked = [];
    const probe = async (_, value) => value === 'https://pypi.local/simple' ? {} : null;
    const answers = ['', 'https://pypi.local/simple'];
    const first = await resolveMirror(key, { workspace, probe, interactive: true, log: () => {}, ask: async question => { asked.push(question); return answers.shift(); } });
    assert.equal(first.value, 'https://pypi.local/simple');
    assert.equal(asked.length, 2);
    assert.match(await readFile(mirrorFile(workspace), 'utf8'), /^SNC_MIRROR_PIP=https:\/\/pypi\.local\/simple$/mu);
    const second = await resolveMirror(key, { workspace, probe, interactive: true, ask: async () => assert.fail('asked again') });
    assert.equal(second.value, 'https://pypi.local/simple');
  } finally {
    if (before === undefined) delete process.env[key]; else process.env[key] = before;
    await rm(workspace, { recursive: true, force: true });
  }
});

test('터미널이 없으면 묻지 않고 지정할 환경 변수 이름과 함께 실패한다', async () => {
  const workspace = await temporaryWorkspace();
  try {
    await assert.rejects(resolveMirror('SNC_MIRROR_NPM', { workspace, probe: async () => null, interactive: false }), /SNC_MIRROR_NPM/u);
    await assert.rejects(resolveMirror('SNC_MIRROR_NPM', { workspace, probe: async () => null, interactive: true, log: () => {}, ask: async () => 'q' }), /중단/u);
    // The default is never written; only a replacement is saved.
    await resolveMirror('SNC_MIRROR_NPM', { workspace, probe: async () => ({}), interactive: false });
    assert.deepEqual(await readMirrors(mirrorFile(workspace)), {});
  } finally { await rm(workspace, { recursive: true, force: true }); }
});

test('실제 HTTP 확인: npm·pip·Electron 미러 형식과 로컬 경로를 판정한다', async () => {
  const workspace = await temporaryWorkspace();
  const served = new Set(['/npm/ms', '/simple/pip/', '/electron/45.5.0/SHASUMS256.txt']);
  const server = createServer((req, res) => { res.writeHead(served.has(req.url) ? 200 : 404); res.end('x'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    assert.deepEqual(await probeMirror('SNC_MIRROR_NPM', base + '/npm/'), {});
    assert.equal(await probeMirror('SNC_MIRROR_NPM', base + '/missing/'), null);
    assert.deepEqual(await probeMirror('SNC_MIRROR_PIP', base + '/simple'), {});
    assert.equal(await probeMirror('SNC_MIRROR_PIP', base + '/missing'), null);
    // A mirror without the "v" prefix gets ELECTRON_CUSTOM_DIR.
    assert.deepEqual(await probeMirror('SNC_MIRROR_ELECTRON', base + '/electron/', { electronVersion: '45.5.0' }), { ELECTRON_CUSTOM_DIR: '{{ version }}' });
    assert.equal(await probeMirror('SNC_MIRROR_NPM', 'http://127.0.0.1:9/'), null);
    const wheels = path.join(workspace, 'wheels');
    await mkdir(wheels);
    // Local folders: wheels, an npm cache and Electron releases.
    assert.equal(await probeMirror('SNC_MIRROR_PIP', wheels), null);
    await writeFile(path.join(wheels, 'pip-25.0-py3-none-any.whl'), 'w');
    assert.deepEqual(await probeMirror('SNC_MIRROR_PIP', wheels), {});
    const npmCache = path.join(workspace, 'npm-cache');
    assert.equal(await probeMirror('SNC_MIRROR_NPM', npmCache), null);
    await mkdir(path.join(npmCache, '_cacache'), { recursive: true });
    assert.deepEqual(await probeMirror('SNC_MIRROR_NPM', npmCache), {});
    const releases = path.join(workspace, 'electron');
    assert.equal(await probeMirror('SNC_MIRROR_ELECTRON', releases, { electronVersion: '45.5.0' }), null);
    await mkdir(path.join(releases, 'v45.5.0'), { recursive: true });
    await writeFile(localElectronZip(releases, '45.5.0'), 'z');
    assert.deepEqual(await probeMirror('SNC_MIRROR_ELECTRON', releases, { electronVersion: '45.5.0' }), {});
    assert.equal(path.basename(localElectronZip(releases, '45.5.0', 'win32', 'x64')), 'electron-v45.5.0-win32-x64.zip');
    assert.equal(Object.keys(mirrorSources).every(name => name.startsWith('SNC_MIRROR_')), true);
  } finally {
    server.close();
    await rm(workspace, { recursive: true, force: true });
  }
});
