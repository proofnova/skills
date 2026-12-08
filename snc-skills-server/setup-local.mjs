// Second stage of bootstrap.sh / bootstrap.ps1. Node (nvm) and Python (conda) already exist;
// this prepares the workspace with mirror-aware downloads, then starts start-local.mjs.
// Everything that is already installed is skipped without touching the network.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, copyFile, cp, mkdir, readFile, rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isUrl, localElectronZip, masked, resolveMirror } from './scripts/mirrors.mjs';
import { runLocalRuntime } from './scripts/runtime.mjs';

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
// and OpenViking talk to each other on this computer, so loopback always goes direct (undici reads no_proxy first).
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

// pip reads PIP_INDEX_URL itself; the runtime installers read SNC_MIRROR_LLAMA and SNC_MIRROR_MODEL.
async function pythonMirrors() {
  // The ready-made runtime from a clone already has every package; only the model is placed.
  if (process.env.SNC_OV_PYTHON) {
    env.SNC_MIRROR_MODEL = await mirror('SNC_MIRROR_MODEL');
    return;
  }
  const index = await mirror('SNC_MIRROR_PIP');
  if (isUrl(index)) {
    env.PIP_INDEX_URL = index;
    if (/^http:\/\//iu.test(index)) env.PIP_TRUSTED_HOST = new URL(index).hostname;
  } else {
    // A folder of wheels (snc-skills-server/offline/wheels): install without any index.
    delete env.PIP_INDEX_URL;
    env.PIP_NO_INDEX = '1';
    env.PIP_FIND_LINKS = path.resolve(index);
  }
  env.SNC_MIRROR_LLAMA = await mirror('SNC_MIRROR_LLAMA');
  env.SNC_MIRROR_MODEL = await mirror('SNC_MIRROR_MODEL');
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

async function prepareServerRuntime() {
  const status = await runLocalRuntime({ bank, command: 'status' });
  if (status.installed) return;
  await pythonMirrors();
  console.log('[SNC] 서버 OpenViking을 ' + (process.env.SNC_OV_PYTHON ? '준비합니다(설치 없음).' : '설치합니다.'));
  await runLocalRuntime({ bank, command: 'install', onProgress: text => process.stderr.write(text) });
}

async function prepareClientRuntime() {
  const { localBank, modelPath, pythonPath } = await import(new URL('../snc-skills-client/openviking.mjs', import.meta.url));
  const directory = localBank();
  if (await exists(process.env.SNC_CLIENT_OV_PYTHON || pythonPath(directory)) && await exists(modelPath(directory))) return;
  await pythonMirrors();
  console.log('[SNC] 클라이언트 OpenViking을 ' + (process.env.SNC_OV_PYTHON ? '준비합니다(설치 없음).' : '설치합니다.'));
  await run(process.execPath, [path.join(client, 'install-openviking.mjs')], { env });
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

async function linkAdminSkills() {
  const admin = path.join(workspace, 'snc-skills');
  if (!(await exists(path.join(admin, 'scripts', 'install-skills.mjs')))) return;
  await run(process.execPath, [path.join(admin, 'scripts', 'install-skills.mjs'), '--target', path.join(workspace, '.agents', 'skills')], { cwd: admin, env });
}

try {
  const options = parseArgs(process.argv.slice(2));
  await cloneMissing();
  if (options.restore) await run(process.env.SNC_PYTHON || (windows ? 'python' : 'python3'), [path.join(bank, 'scripts', 'runtime_transfer.py'), 'restore', options.restore], { env });
  await prepareServerRuntime();
  if (!options.serverOnly) {
    await prepareElectron();
    await prepareClientRuntime();
  }
  if (options.prepareOnly) {
    await linkAdminSkills();
    console.log('[SNC] 준비 완료. 서버와 앱 함께 실행: ' + path.join(server, windows ? 'start-with-client.cmd' : 'start-with-client.sh'));
  } else {
    await run(process.execPath, [path.join(server, 'start-local.mjs'), ...options.start], { env });
  }
} catch (error) {
  console.error(masked(error.message));
  process.exitCode = 1;
}
