// Second stage of bootstrap.sh / bootstrap.ps1. Node (nvm) and Python (conda) already exist;
// this prepares the workspace with mirror-aware downloads, then starts start-local.mjs.
// Everything that is already installed is skipped without touching the network.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, openSync } from 'node:fs';
import { access, copyFile, cp, mkdir, readFile, rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isUrl, localElectronZip, masked, resolveMirror } from './scripts/mirrors.mjs';

const server = fileURLToPath(new URL('./', import.meta.url));
const workspace = path.dirname(path.resolve(server));
const client = path.join(workspace, 'snc-skills-client');
const bank = path.resolve(process.env.SNC_DATA_BANK || path.join(workspace, 'ai-data-bank'));
const windows = process.platform === 'win32';
const exists = file => access(file).then(() => true, () => false);

function run(executable, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { stdio: 'inherit', windowsHide: true, ...options });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error(path.basename(executable) + ' ' + (args[0] ?? '') + ' 실패 (' + code + ')')));
  });
}

// With the app, the server and the app run in the background without a console window: this window shows the
// installs and unpacking, then closes once the app is up. The server ends with the app (start-local.mjs), so closing
// SNC Workspace stops everything. SNC_FOREGROUND=1 keeps them in this window, with their output.
async function startInBackground(args) {
  const config = windows ? process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
    : process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  const logs = path.join(config, 'SNC Workspace Client Local', 'logs');
  await mkdir(logs, { recursive: true });
  let log = path.join(logs, 'start-local.log');
  await rename(log, log + '.1').catch(() => {});
  let output;
  // A running copy may still hold the file open (Windows): that run then writes its own.
  try { output = openSync(log, 'w'); } catch {
    log = path.join(logs, 'start-local-' + process.pid + '.log');
    output = openSync(log, 'w');
  }
  let child;
  try {
    child = spawn(process.execPath, [path.join(server, 'start-local.mjs'), ...args],
      { env, detached: true, windowsHide: true, stdio: ['ignore', output, output, 'ipc'] });
  } finally { closeSync(output); }
  console.log('[SNC] 서버와 앱을 창 없이 시작합니다. 실행 기록: ' + log);
  const outcome = await new Promise(resolve => {
    child.on('message', message => { if (message?.ready) resolve({ ready: true, already: message.already }); });
    child.once('exit', code => resolve({ code }));
    child.once('error', error => resolve({ error }));
  });
  // The app quitting on its own right away (code 0) is its single-instance lock handing over to an open window.
  if (outcome.ready || outcome.code === 0) {
    if (child.connected) child.disconnect();
    child.unref();
    console.log(outcome.already || outcome.code === 0 ? '[SNC] 이미 실행 중인 SNC Workspace를 앞으로 가져옵니다.'
      : '[SNC] 앱을 열었습니다. 이 창은 닫혀도 됩니다. SNC Workspace를 끄면 서버도 함께 꺼집니다.');
    return;
  }
  const text = await readFile(log, 'utf8').catch(() => '');
  if (text.trim()) console.error(text.trim().split(/\r?\n/u).slice(-30).join('\n'));
  throw new Error('서버와 앱을 시작하지 못했습니다' + (outcome.error ? ': ' + outcome.error.message : ' (' + outcome.code + ')') + '. 실행 기록: ' + log);
}

function parseArgs(argv) {
  const options = { prepareOnly: false, restore: null, start: [] };
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === '--prepare-only') options.prepareOnly = true;
    else if (argv[index] === '--restore' && argv[index + 1]) options.restore = path.resolve(argv[++index]);
    else options.start.push(argv[index]);
  }
  options.serverOnly = options.start.includes('--server-only');
  return options;
}

// Resolved sources are exported to this process so every installer started below inherits them.
const env = process.env;
// With a company proxy (NODE_USE_ENV_PROXY=1) Node sends even 127.0.0.1 to the proxy; the server, app, work browser
// talk to each other on this computer, so loopback always goes direct (undici reads no_proxy first).
env.NO_PROXY = env.no_proxy = [...new Set([...['NO_PROXY', 'no_proxy'].flatMap(name => String(env[name] ?? '').split(','))
  .map(item => item.trim()).filter(Boolean), '127.0.0.1', 'localhost', '::1'])].join(',');
const resolved = new Map();
const mirror = async key => {
  if (!resolved.has(key)) {
    const { value, env: extra } = await resolveMirror(key, { workspace, electronVersion: await electronVersion() });
    Object.assign(env, extra);
    resolved.set(key, value);
  }
  return resolved.get(key);
};

async function electronVersion() {
  try { return JSON.parse(await readFile(path.join(client, 'package.json'), 'utf8')).devDependencies?.electron || '45.5.0'; }
  catch { return '45.5.0'; }
}

async function cloneMissing() {
  for (const repository of ['ai-data-bank', 'snc-skills-client']) {
    const destination = path.join(workspace, repository);
    if (await exists(destination)) continue;
    const base = await mirror('SNC_MIRROR_GIT');
    console.log('[SNC] ' + repository + ' 저장소를 받습니다: ' + masked(base));
    await run('git', ['clone', base.replace(/\/+$/u, '') + '/' + repository + '.git', destination], { env: { ...env, GIT_TERMINAL_PROMPT: '0' } })
      .catch(error => { throw new Error(error.code === 'ENOENT' ? 'Git이 없습니다. Git을 설치하거나 ' + repository + ' 폴더를 ' + workspace + '에 복사하세요.' : error.message); });
  }
}

async function electronMirrors() {
  const registry = await mirror('SNC_MIRROR_NPM');
  if (isUrl(registry)) env.npm_config_registry = registry;
  else {
    // An npm cache folder: npm writes into its cache, so work on a copy outside the repository.
    const cache = path.join(workspace, '.snc-tools', 'npm-cache');
    await cp(path.resolve(registry), cache, { recursive: true, force: true });
    env.npm_config_cache = cache;
    env.npm_config_offline = 'true';
    delete env.npm_config_registry;
  }
  const version = await electronVersion();
  const electron = await mirror('SNC_MIRROR_ELECTRON');
  if (isUrl(electron)) { env.ELECTRON_MIRROR = electron; return; }
  // A local release folder: place the zip where Electron's own installer (@electron/get) looks in
  // its cache for the default download URL, so it extracts and checks it against checksums.json.
  delete env.ELECTRON_MIRROR;
  delete env.ELECTRON_CUSTOM_DIR;
  const zip = localElectronZip(path.resolve(electron), version);
  const url = new URL('https://github.com/electron/electron/releases/download/v' + version + '/' + path.basename(zip));
  url.pathname = path.posix.dirname(url.pathname);
  const cacheRoot = path.join(workspace, '.snc-tools', 'electron-cache');
  const target = path.join(cacheRoot, createHash('sha256').update(url.toString()).digest('hex'), path.basename(zip));
  if (!(await exists(target))) {
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(zip, target + '.copy');
    await rename(target + '.copy', target);
  }
  env.electron_config_cache = cacheRoot;
}

async function prepareElectron() {
  // The ready-made runtime from a clone (bootstrap sets SNC_ELECTRON) needs nothing installed.
  if (process.env.SNC_ELECTRON && await exists(process.env.SNC_ELECTRON)) return;
  if (windows) {
    if (await exists(path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'SNC Workspace Client', 'SNC Workspace Client.exe'))) return;
    if (await exists(path.join(client, 'node_modules', 'electron', 'dist', 'electron.exe'))) return;
    await electronMirrors();
    console.log('[SNC] 클라이언트 Electron을 설치합니다.');
    // bootstrap.ps1 puts the nvm Node directory (node.exe and npm.cmd) first on PATH.
    await run(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm ci --include=dev --no-audit --no-fund'], { cwd: client, env });
    if (!(await exists(path.join(client, 'node_modules', 'electron', 'dist', 'electron.exe'))))
      await run(process.execPath, [path.join(client, 'node_modules', 'electron', 'install.js')], { cwd: client, env });
    return;
  }
  if (await exists('/usr/bin/snc-workspace-client')) return;
  const data = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  const runtime = path.join(data, 'SNC-Workspace-Client', 'electron-linux');
  const current = await readFile(path.join(runtime, 'package-lock.json'), 'utf8').catch(() => null);
  if (await exists(path.join(runtime, 'node_modules', 'electron', 'dist', 'electron')) && current === await readFile(path.join(client, 'package-lock.json'), 'utf8')) return;
  await electronMirrors();
  console.log('[SNC] 클라이언트 Electron을 설치합니다.');
  await run('bash', [path.join(client, 'install-ubuntu.sh')], { env });
}

// Meaning search model for the client and the server (snc-skills-client/semantic.mjs). Optional: when it
// cannot be installed (no onnxruntime in node_modules, no network or mirror) the search works by words only.
async function prepareSearchModel() {
  if (await exists(path.join(client, 'models', 'multilingual-e5-small', 'model.onnx'))) return;
  // An offline clone: bootstrap already unpacked the search bundle from offline/ (see build-offline-search.sh).
  if (await exists(path.join(workspace, '.snc-tools', 'search', 'models', 'multilingual-e5-small', 'model.onnx'))) return;
  if (!(await exists(path.join(client, 'node_modules', 'onnxruntime-node', 'package.json')))) {
    console.log('[SNC] 의미 검색 런타임이 없어 단어 검색만 사용합니다 (snc-skills-client에서 npm ci 후 npm run model:install).');
    return;
  }
  console.log('[SNC] 의미 검색 모델을 설치합니다 (약 135MB, SNC_MIRROR_MODEL로 사내 미러나 로컬 폴더 지정 가능).');
  await run(process.execPath, [path.join(client, 'scripts', 'install-model.mjs')], { cwd: client, env })
    .catch(error => console.log('[SNC] 의미 검색 모델을 받지 못해 단어 검색만 사용합니다: ' + error.message));
}

async function linkAdminSkills() {
  const admin = path.join(workspace, 'snc-skills');
  if (!(await exists(path.join(admin, 'scripts', 'install-skills.mjs')))) return;
  await run(process.execPath, [path.join(admin, 'scripts', 'install-skills.mjs'), '--target', path.join(workspace, '.agents', 'skills')], { cwd: admin, env });
}

try {
  const options = parseArgs(process.argv.slice(2));
  await cloneMissing();
  if (options.restore) await run(process.env.SNC_PYTHON || (windows ? 'python' : 'python3'), [path.join(bank, 'scripts', 'runtime_transfer.py'), 'restore', options.restore], { env });
  if (!options.serverOnly) {
    await prepareElectron();
  }
  await prepareSearchModel();
  if (options.prepareOnly) {
    await linkAdminSkills();
    console.log('[SNC] 준비 완료. 서버와 앱 함께 실행: ' + path.join(server, windows ? 'start-with-client.cmd' : 'start-with-client.sh'));
  } else if (options.serverOnly || /^(?:1|true|yes)$/iu.test(process.env.SNC_FOREGROUND ?? '')) {
    await run(process.execPath, [path.join(server, 'start-local.mjs'), ...options.start], { env });
  } else {
    await startInBackground(options.start);
  }
} catch (error) {
  console.error(masked(error.message));
  process.exitCode = 1;
}
