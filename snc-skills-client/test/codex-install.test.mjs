import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';
import {test} from 'node:test';
import {codexCandidates, findCodex, quietCodexNotice} from '../codex-engine.mjs';
import {codexPin, installCodex, installedCodex, offlineCodex, pinnedLocations} from '../codex-install.mjs';

const run = promisify(execFile);
const triple = 'x86_64-unknown-linux-musl';

// A package shaped like @openai/codex-linux-x64 (vendor/<triple>/bin/codex, a voice folder that is left out).
async function fakePackage(root) {
  const vendor = path.join(root, 'package', 'vendor', triple);
  await mkdir(path.join(vendor, 'bin'), {recursive: true});
  await mkdir(path.join(vendor, 'codex-path'), {recursive: true});
  await mkdir(path.join(vendor, 'codex-resources', 'voice'), {recursive: true});
  await writeFile(path.join(vendor, 'bin', 'codex'), '#!/bin/sh\necho codex-fake\n');
  await chmod(path.join(vendor, 'bin', 'codex'), 0o755);
  await writeFile(path.join(vendor, 'codex-path', 'rg'), 'rg');
  await writeFile(path.join(vendor, 'codex-resources', 'voice', 'big.so'), 'voice');
  await writeFile(path.join(root, 'package', 'package.json'), '{}');
  const archive = path.join(root, 'codex.tgz');
  await run('tar', ['-czf', archive, '-C', root, 'package']);
  const bytes = await readFile(archive);
  return {bytes, integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64')};
}

test('앱의 고정 버전 Codex를 받아 SHA-512를 확인하고 음성 부분 없이 데이터 폴더에 설치한다', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'snc-codex-install-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const {bytes, integrity} = await fakePackage(root);
  const pin = {version: '9.9.9', packages: {'linux-x64': integrity}};
  const asked = [];
  const fetch = async url => { asked.push(url); return new Response(bytes); };
  const dataDir = path.join(root, 'data');
  const options = {dataDir, appDir: path.join(root, 'app'), platform: 'linux', arch: 'x64', pin};
  assert.equal(await installedCodex(options), null);
  const dest = pinnedLocations(options)[1].folder;
  const binary = await installCodex({dest, platform: 'linux', arch: 'x64', pin, fetch});
  assert.deepEqual(asked, ['https://registry.npmjs.org/@openai/codex/-/codex-9.9.9-linux-x64.tgz']);
  assert.equal(binary, path.join(dataDir, '9.9.9-linux-x64', 'bin', 'codex'));
  assert.ok((await stat(binary)).mode & 0o100, 'stays executable');
  assert.equal(await readFile(path.join(dest, 'codex-path', 'rg'), 'utf8'), 'rg');
  await assert.rejects(stat(path.join(dest, 'codex-resources', 'voice')));
  assert.equal(await installedCodex(options), binary);
  // Another pinned version is not taken for this one.
  assert.equal(await installedCodex({...options, pin: {...pin, version: '9.9.10'}}), null);
  // Nothing is left beside it.
  assert.deepEqual((await (await import('node:fs/promises')).readdir(dataDir)), ['9.9.9-linux-x64']);
});

// The app folder moved or its codex folder deleted while the app runs: asking again installs the pinned Codex again
// (instead of answering with the path that is gone, or leaving the work to another Codex on the PC).
test('앱 폴더의 Codex가 지워지면 다시 요청할 때 고정 버전을 다시 설치한다', async t => {
  const {prepareCodex, codexSetup} = await import('../codex-install.mjs');
  const root = await mkdtemp(path.join(os.tmpdir(), 'snc-codex-again-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const {bytes, integrity} = await fakePackage(root);
  const pin = {version: '9.9.8', packages: {'linux-x64': integrity}};
  let downloads = 0;
  const fetch = async () => { downloads++; return new Response(bytes); };
  const options = {dataDir: path.join(root, 'data'), appDir: path.join(root, '이동한 앱'), platform: 'linux', arch: 'x64', pin, fetch};
  await mkdir(options.appDir);
  const first = await prepareCodex(options);
  assert.equal(first, path.join(options.appDir, 'codex', 'linux-x64', 'bin', 'codex'));
  assert.equal(await prepareCodex(options), first, 'kept while it is there');
  assert.equal(downloads, 1);
  await rm(path.join(options.appDir, 'codex'), {recursive: true, force: true});
  assert.equal(await prepareCodex(options), first, 'installed again at the same place');
  assert.equal(downloads, 2);
  assert.equal(codexSetup.state, 'ready');
});

// Codex's settings and conversations follow the app folder: codex/home beside the app's Codex; one kept in the app
// data before is moved in once; a read-only app folder keeps them in the app data.
test('Codex 설정·대화 폴더는 앱 폴더의 codex/home에 두고, 예전 앱 데이터의 것은 한 번 옮겨 온다', {skip: process.platform === 'win32' || process.getuid?.() === 0}, async t => {
  const {codexHome} = await import('../codex-install.mjs');
  const root = await mkdtemp(path.join(os.tmpdir(), 'snc-codex-home-'));
  t.after(async () => { await chmod(path.join(root, '읽기 전용 앱'), 0o755).catch(() => {}); await rm(root, {recursive: true, force: true}); });
  const legacy = path.join(root, 'data', 'codex-home');
  await mkdir(path.join(legacy, 'sessions', '2026'), {recursive: true});
  await writeFile(path.join(legacy, 'config.toml'), 'model = "qwen"\n');
  await writeFile(path.join(legacy, 'sessions', '2026', 'rollout.jsonl'), '{}\n');
  // Codex's own record of its conversations, by full path under the old home.
  const {DatabaseSync} = await import('node:sqlite');
  const db = new DatabaseSync(path.join(legacy, 'state_5.sqlite'));
  db.exec('CREATE TABLE threads (id TEXT, rollout_path TEXT)');
  db.prepare('INSERT INTO threads VALUES (?, ?)').run('t1', path.join(legacy, 'sessions', '2026', 'rollout.jsonl'));
  db.prepare('INSERT INTO threads VALUES (?, ?)').run('t2', 'C:\\Users\\me\\AppData\\codex-home\\sessions\\2026\\other.jsonl');
  db.close();
  const appDir = path.join(root, '옮긴 앱');
  await mkdir(appDir);
  const home = await codexHome({dataHome: legacy, appDir});
  assert.equal(home, path.join(appDir, 'codex', 'home'));
  assert.equal(await readFile(path.join(home, 'config.toml'), 'utf8'), 'model = "qwen"\n');
  assert.equal(await readFile(path.join(home, 'sessions', '2026', 'rollout.jsonl'), 'utf8'), '{}\n');
  await assert.rejects(stat(legacy), 'the old one is gone after the move');
  const paths = () => { const opened = new DatabaseSync(path.join(home, 'state_5.sqlite')); try { return opened.prepare('SELECT rollout_path AS file FROM threads ORDER BY id').all().map(row => row.file); } finally { opened.close(); } };
  assert.deepEqual(paths(), [path.join(home, 'sessions', '2026', 'rollout.jsonl'), path.join(home, 'sessions', '2026', 'other.jsonl')]);
  // The app folder moved again (a new app start there): its conversations point at the new place.
  const moved = path.join(root, '다시 옮긴 앱');
  await (await import('node:fs/promises')).rename(appDir, moved);
  const again = await codexHome({dataHome: legacy, appDir: moved});
  const reopened = new DatabaseSync(path.join(again, 'state_5.sqlite'));
  assert.equal(reopened.prepare("SELECT rollout_path AS file FROM threads WHERE id = 't1'").get().file, path.join(again, 'sessions', '2026', 'rollout.jsonl'));
  reopened.close();
  assert.equal((await readFile(path.join(again, '.home-path'), 'utf8')).trim(), again);
  // Read-only app folder: the app data.
  const locked = path.join(root, '읽기 전용 앱');
  await mkdir(locked);
  await chmod(locked, 0o555);
  const data = path.join(root, 'data2', 'codex-home');
  assert.equal(await codexHome({dataHome: data, appDir: locked}), data);
});

test('내려받은 파일의 SHA-512가 다르면 설치하지 않고 있던 Codex도 그대로 둔다', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'snc-codex-install-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const {bytes} = await fakePackage(root);
  const dest = path.join(root, 'data', '9.9.9-linux-x64');
  await mkdir(dest, {recursive: true});
  await writeFile(path.join(dest, 'keep'), 'old');
  const pin = {version: '9.9.9', packages: {'linux-x64': 'sha512-' + Buffer.alloc(64).toString('base64')}};
  await assert.rejects(installCodex({dest, platform: 'linux', arch: 'x64', pin, fetch: async () => new Response(bytes)}), /SHA-512/u);
  assert.equal(await readFile(path.join(dest, 'keep'), 'utf8'), 'old');
  await assert.rejects(installCodex({dest, platform: 'linux', arch: 'x64', pin, fetch: async () => new Response('no', {status: 404})}), /HTTP 404/u);
});

test('앱 폴더에 Windows용과 Ubuntu용이 함께 있으면 각 OS가 자기 것을 쓰고, 없으면 데이터 폴더에 자기 OS 것을 받는다', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'snc-codex-os-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const appDir = path.join(root, 'app'), pin = {version: '9.9.9'};
  for (const [platform, exe] of [['linux', 'codex'], ['win32', 'codex.exe']]) {
    const folder = path.join(appDir, 'codex', `${platform}-x64`);
    await mkdir(path.join(folder, 'bin'), {recursive: true});
    await writeFile(path.join(folder, 'bin', exe), '');
    await writeFile(path.join(folder, 'VERSION'), JSON.stringify({version: '9.9.9', platform, arch: 'x64'}));
  }
  assert.equal(await installedCodex({appDir, platform: 'linux', arch: 'x64', pin}), path.join(appDir, 'codex', 'linux-x64', 'bin', 'codex'));
  assert.equal(await installedCodex({appDir, platform: 'win32', arch: 'x64', pin}), path.join(appDir, 'codex', 'win32-x64', 'bin', 'codex.exe'));
  // A Mac (or arm64) copy has none in the app folder: its own goes to the data folder.
  assert.equal(await installedCodex({appDir, platform: 'darwin', arch: 'arm64', pin}), null);
  assert.equal(pinnedLocations({appDir, dataDir: '/data', platform: 'darwin', arch: 'arm64', pin})[1].folder, path.join('/data', '9.9.9-darwin-arm64'));
});

test('오프라인 클론의 Codex 묶음(나뉜 조각 그대로도)을 네트워크 없이 같은 SHA-512로 확인해 설치한다', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'snc-codex-offline-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const {bytes, integrity} = await fakePackage(root);
  const pin = {version: '9.9.9', packages: {'linux-x64': integrity}};
  const appDir = path.join(root, 'snc-skills-client'), offline = path.join(root, 'snc-skills-server', 'offline');
  await mkdir(offline, {recursive: true});
  assert.equal(await offlineCodex({appDir, platform: 'linux', arch: 'x64', pin}), null);
  const half = Math.ceil(bytes.length / 2);
  await writeFile(path.join(offline, 'codex-9.9.9-linux-x64.tgz.001'), bytes.subarray(0, half));
  await writeFile(path.join(offline, 'codex-9.9.9-linux-x64.tgz.002'), bytes.subarray(half));
  const files = await offlineCodex({appDir, platform: 'linux', arch: 'x64', pin});
  assert.equal(files.length, 2);
  const fetch = async () => { throw new Error('network'); };
  const binary = await installCodex({dest: path.join(root, 'data', 'x'), platform: 'linux', arch: 'x64', pin, files, fetch});
  assert.ok((await stat(binary)).isFile());
  // Joined by bootstrap: the one file is used.
  await writeFile(path.join(offline, 'codex-9.9.9-linux-x64.tgz'), bytes);
  assert.deepEqual(await offlineCodex({appDir, platform: 'linux', arch: 'x64', pin}), [path.join(offline, 'codex-9.9.9-linux-x64.tgz')]);
  // A damaged part is refused.
  await writeFile(path.join(offline, 'codex-9.9.9-linux-x64.tgz'), bytes.subarray(1));
  await assert.rejects(installCodex({dest: path.join(root, 'data', 'y'), platform: 'linux', arch: 'x64', pin, files: await offlineCodex({appDir, platform: 'linux', arch: 'x64', pin}), fetch}), /오프라인 Codex 9\.9\.9의 SHA-512/u);
});

test('작업과 상관없는 Codex 알림(예전 기능 키 이름 등)은 화면에 띄우지 않고 다른 경고는 그대로 둔다', () => {
  assert.equal(quietCodexNotice('Using legacy `features` requirement `web_search_request` from cloud requirements; prefer canonical feature key `web_search`'), true);
  assert.equal(quietCodexNotice('Ignoring removed `features` requirement `x` from /etc/codex/requirements.toml; availability no longer depends on this feature flag.'), true);
  assert.equal(quietCodexNotice('Model metadata for `qwen3.6` not found'), true);
  assert.equal(quietCodexNotice('stream disconnected before completion'), false);
  assert.equal(quietCodexNotice(undefined), false);
});

test('SNC_CODEX_BIN은 상대 경로면 앱 폴더 기준으로 읽는다', () => {
  const [first] = codexCandidates({env: {SNC_CODEX_BIN: 'codex/linux-x64/bin/codex', PATH: ''}, platform: 'linux', arch: 'x64'});
  assert.equal(first, path.resolve(import.meta.dirname, '..', 'codex/linux-x64/bin/codex'));
});

test('고정 버전과 체크섬은 앱이 빌드하는 플랫폼마다 있다', () => {
  assert.match(codexPin.version, /^\d+\.\d+\.\d+$/u);
  for (const key of ['linux-x64', 'win32-x64']) assert.match(codexPin.packages[key], /^sha512-[A-Za-z0-9+/]{86}==$/u, key);
});

test('npm으로 설치한 새 구조의 Codex(플랫폼 패키지의 vendor/<triple>/bin)와 PATH 옆 npm 폴더도 찾는다', () => {
  const linux = codexCandidates({env: {PATH: '/home/u/.local/opt/node/bin', HOME: '/home/u'}, platform: 'linux', arch: 'x64'});
  assert.ok(linux.includes(`/home/u/.local/opt/node/lib/node_modules/@openai/codex-linux-x64/vendor/${triple}/bin/codex`));
  assert.ok(linux.includes(`/home/u/.local/opt/node/lib/node_modules/@openai/codex/node_modules/@openai/codex-linux-x64/vendor/${triple}/bin/codex`));
  assert.ok(linux.includes(`/usr/lib/node_modules/@openai/codex/vendor/${triple}/codex/codex`), 'older layout too');
  const windows = codexCandidates({env: {PATH: 'C:\\Users\\u\\AppData\\Roaming\\npm;C:\\bin', APPDATA: 'C:\\Users\\u\\AppData\\Roaming'}, platform: 'win32', arch: 'x64'});
  assert.ok(windows.includes('C:\\Users\\u\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe'));
  assert.ok(windows.includes('C:\\bin\\codex.exe'));
});

test('찾은 Codex 경로를 기억해 다음에는 바로 쓰고, npm의 Node 실행 스크립트는 Codex로 치지 않는다', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'snc-codex-find-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const bin = path.join(root, 'bin');
  await mkdir(bin);
  // A `codex` on PATH that is npm's Node launcher (a link to bin/codex.js) is passed over for the binary beside it.
  const modules = path.join(root, 'lib', 'node_modules');
  const launcher = path.join(modules, '@openai', 'codex', 'bin', 'codex.js');
  await mkdir(path.dirname(launcher), {recursive: true});
  await writeFile(launcher, '#!/usr/bin/env node\n');
  await chmod(launcher, 0o755);
  await symlink(launcher, path.join(bin, 'codex'));
  const real = path.join(modules, '@openai', 'codex-linux-x64', 'vendor', triple, 'bin', 'codex');
  await mkdir(path.dirname(real), {recursive: true});
  await writeFile(real, '#!/bin/sh\n');
  await chmod(real, 0o755);
  const remember = path.join(root, 'data', 'codex-path.json');
  const env = {PATH: bin, HOME: path.join(root, 'home'), SHELL: '/bin/false'};
  const found = await findCodex({env, platform: 'linux', arch: 'x64', remember});
  assert.equal(found, real);
  assert.equal(JSON.parse(await readFile(remember, 'utf8')).path, real);
  // Remembered: found again even with nothing on PATH; gone: looked for again.
  assert.equal(await findCodex({env: {...env, PATH: ''}, platform: 'linux', arch: 'x64', remember}), real);
  await rm(real);
  const again = await findCodex({env: {...env, PATH: ''}, platform: 'linux', arch: 'x64', remember});
  assert.notEqual(again, real);
});
