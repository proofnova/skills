import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, cp, mkdir, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ensureLocalIndex } from './scripts/local-index.mjs';
import { authenticate, dataBank, registerLicense } from './access.mjs';
import { configuredProvider, configuredServer, startServer } from './server.mjs';

const client = fileURLToPath(new URL('../snc-skills-client/', import.meta.url));
const windows = process.platform === 'win32';
const home = os.homedir();
const localData = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
const winLocal = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
const userConfig = windows
  ? process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
  : process.env.XDG_CONFIG_HOME || path.join(home, '.config');
const profile = path.join(userConfig, 'SNC Workspace Client Local');
const exists = (file, mode) => access(file, mode).then(() => true, error => {
  if (error.code === 'ENOENT') return false;
  throw error;
});

async function selectBank() {
  if (windows || !process.env.WSL_DISTRO_NAME || process.env.SNC_DATA_BANK) return dataBank;
  if (!/^\/mnt\/[a-z](?:\/|$)/iu.test(await realpath(dataBank))) return dataBank;
  const bank = path.join(localData, 'SNC-Workspace-Client', 'wsl-server-bank');
  const initialized=await exists(path.join(bank,'index.json'));
  await mkdir(bank, { recursive: true, mode: 0o700 });
  for (const name of ['scripts', 'policies', 'knowledge', 'registry', 'wiki', 'graph', 'workflows', 'index.json', 'inventory.json']) {
    if(initialized && name!=='scripts')continue;
    const source = path.join(dataBank, name);
    if (await exists(source)) await cp(source, path.join(bank, name), { recursive: true });
  }
  return bank;
}

function childCommand(executable, args, options = {}) {
  const child = spawn(executable, args, { stdio: 'inherit', windowsHide: true, ...options });
  const stopped = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0 || signal === 'SIGTERM' || signal === 'SIGINT') resolve();
      else reject(new Error(`${path.basename(executable)} 실행 실패 (${code ?? signal})`));
    });
  });
  return { child, stopped };
}

async function clientCommand() {
  // The ready-made runtime from a clone (bootstrap.sh / bootstrap.ps1 set SNC_ELECTRON).
  const ready = process.env.SNC_ELECTRON;
  if (ready && await exists(ready)) {
    if (!windows && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) throw new Error('Ubuntu 데스크톱 또는 WSLg 세션에서 실행하세요.');
    return [ready, windows ? [client] : ['--class=snc-workspace-client', client]];
  }
  if (windows) {
    const installed = path.join(winLocal, 'Programs', 'SNC Workspace Client', 'SNC Workspace Client.exe');
    if (await exists(installed)) return [installed, []];
    const electron = path.join(client, 'node_modules', 'electron', 'dist', 'electron.exe');
    if (!(await exists(electron))) {
      await childCommand(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'npm ci --include=dev --no-audit --no-fund'], { cwd: client }).stopped;
      if (!(await exists(electron)))
        await childCommand(process.execPath, [path.join(client, 'node_modules/electron/install.js')], { cwd: client }).stopped;
    }
    return [electron, [client]];
  }
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY)
    throw new Error('Ubuntu 데스크톱 또는 WSLg 세션에서 실행하세요.');
  if (await exists('/usr/bin/snc-workspace-client', constants.X_OK)) return ['/usr/bin/snc-workspace-client', []];
  const electron = path.join(localData, 'SNC-Workspace-Client/electron-linux/node_modules/electron/dist/electron');
  if (!(await exists(electron))) await childCommand('bash', [path.join(client, 'install-ubuntu.sh')]).stopped;
  return ['bash', [path.join(client, 'start.sh')]];
}

async function configureLicense(bank, server, supplied) {
  const settings = path.join(profile, 'connection.json');
  if (await exists(settings) && !supplied) return;
  const file = supplied || path.join(dataBank, '.local', 'licenses', 'standard.snc-license');
  if (!supplied && !(await exists(file))) return;
  try {
    const license = (await readFile(file, 'utf8')).trim();
    try {
      await authenticate(bank, 'Bearer ' + Buffer.from(license).toString('base64url'));
    } catch (error) {
      // A fresh local bank may enroll its operator's standard key. An existing bank requires explicit enrollment.
      if (!supplied && await exists(path.join(bank, '.local', 'client-access'))) throw error;
      await registerLicense(bank, license);
    }
    await mkdir(profile, { recursive: true, mode: 0o700 });
    const serialized = JSON.stringify({ server, license });
    if (supplied) {
      const temporary = settings + '.' + randomUUID() + '.tmp';
      try {
        await writeFile(temporary, serialized, { flag: 'wx', mode: 0o600 });
        await rename(temporary, settings);
      } finally {
        await unlink(temporary).catch(() => {});
      }
    } else if (!(await exists(settings))) {
      await writeFile(settings, serialized, { flag: 'wx', mode: 0o600 });
    }
  } catch (error) {
    if (supplied) throw error;
    console.log('자동 등록할 일반 라이선스를 확인하지 못했습니다. 앱에서 서버에 등록된 일반 키를 입력하세요.');
  }
}

async function serveWithoutClient(bank) {
  const server = await startServer({ ...await configuredServer(), bank });
  console.log('SNC API 준비 완료', server.address.address, server.address.port);
  try {
    await new Promise(resolve => {
      function stop() {
        process.off('SIGINT', stop);
        process.off('SIGTERM', stop);
        resolve();
      }
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
    });
  } finally {
    await server.close();
  }
}

function appEnv(url) {
  const env = { ...process.env, SNC_CLIENT_DEFAULT_SERVER: url };
  // OpenAI and TLS credentials belong to the server process.
  for (const key of Object.keys(env)) {
    if (/^SNC_(?:PROVIDER_|TLS_)/u.test(key)) delete env[key];
  }
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

// Started in the background by setup-local.mjs: tells it the app is open, so its console window can close.
function ready(already) {
  if (!process.connected) return;
  process.send({ ready: true, already }, () => process.disconnect());
}

// The app's own Codex (snc-skills-client/codex-version.json) is set up before the app opens, so the first message
// finds it with nothing to set by hand: from the clone's offline bundle (snc-skills-server/offline, no network) into
// snc-skills-client/codex/<platform>, once; afterwards it is only checked. A failure is told and the app tries again.
async function prepareClientCodex() {
  const module = path.join(client, 'codex-install.mjs');
  if (!(await exists(module))) return;
  try {
    const {codexPin, installCodex, installedCodex, offlineCodex, pinnedLocations} = await import(pathToFileURL(module).href);
    if (await installedCodex()) return;
    const files = await offlineCodex();
    console.log(`[SNC] Codex ${codexPin.version}을(를) 준비합니다(처음 한 번, ${files ? '클론의 오프라인 묶음에서' : '인터넷에서 내려받아'}).`);
    console.log('[SNC] Codex 준비 완료: ' + await installCodex({dest: pinnedLocations()[0].folder, files}));
  } catch (error) {
    console.warn('[SNC] Codex를 준비하지 못했습니다. 앱이 시작할 때 다시 시도합니다: ' + error.message);
  }
}

async function serveWithClient(bank, license) {
  const codex = prepareClientCodex();
  const [command, launchArgs] = await clientCommand();
  const port = Number(process.env.SNC_LOCAL_PORT || 8897);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('SNC_LOCAL_PORT는 1024~65535 사이여야 합니다.');
  const url = 'http://127.0.0.1:' + port;
  // Server and app on this computer for its own user: no administrator-only limits (see clientPolicy).
  let server;
  try {
    server = await startServer({ bank, port, provider: configuredProvider(), personal: true,
      runtime: () => ensureLocalIndex({ bank }) });
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    // Started again while running: the app's single-instance lock brings the open window to the front.
    console.log('SNC 서버가 이미 실행 중입니다', url);
    // The app's Codex is ready before the app opens here too (else the app would install it at the same time).
    await codex;
    const again = childCommand(command, [...launchArgs, '--user-data-dir=' + profile], { env: appEnv(url), windowsHide: false });
    ready(true);
    await again.stopped;
    return;
  }
  let app;
  const stopApp = () => app?.child.kill();
  process.once('SIGINT', stopApp);
  process.once('SIGTERM', stopApp);
  try {
    await configureLicense(bank, url, license);
    console.log('SNC 로컬 서버 준비 완료', url);
    await codex;
    // windowsHide must stay off for the app: Windows applies the hidden flag to its first ShowWindow,
    // so the Electron window would start hidden.
    app = childCommand(command, [...launchArgs, '--user-data-dir=' + profile], { env: appEnv(url), windowsHide: false });
    app.child.once('spawn', () => setTimeout(() => { if (app.child.exitCode === null) ready(false); }, 1500));
    await app.stopped;
  } finally {
    process.off('SIGINT', stopApp);
    process.off('SIGTERM', stopApp);
    await server.close();
  }
}

try {
  const args = process.argv.slice(2);
  const serverOnly = args.length === 1 && args[0] === '--server-only';
  if (!serverOnly && args.length && (args.length !== 2 || args[0] !== '--license' || !args[1]))
    throw new Error('사용법: node start-local.mjs [--server-only | --license <일반 라이선스 파일>]');
  const bank = await selectBank();
  if (serverOnly) await serveWithoutClient(bank);
  else await serveWithClient(bank, args[1]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
