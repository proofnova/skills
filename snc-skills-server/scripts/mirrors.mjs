// Download sources for a first install. Each source has a public default; when that is
// blocked the operator gives an internal mirror URL or a local path once, and it is saved in
// <workspace>/.snc-tools/mirrors.env (shared with bootstrap.sh and bootstrap.ps1).
// Precedence: environment variable > saved file > default.
import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';

export const mirrorSources = {
  SNC_MIRROR_GIT: { label: 'SNC Git 저장소', fallback: 'git@github.com:snclabs', example: 'https://git.example.local/snclabs' },
  SNC_MIRROR_NPM: { alias: 'npm_config_registry', label: 'npm 패키지 저장소', fallback: 'https://registry.npmjs.org/', example: 'https://nexus.example.local/repository/npm/' },
  SNC_MIRROR_ELECTRON: { alias: 'ELECTRON_MIRROR', label: 'Electron 실행 파일', fallback: 'https://github.com/electron/electron/releases/download/', example: 'https://mirror.example.local/electron/' },
  SNC_MIRROR_PIP: { alias: 'PIP_INDEX_URL', label: 'Python 패키지(pip) 저장소', fallback: 'https://pypi.org/simple', example: 'https://nexus.example.local/repository/pypi/simple' },
};

export const mirrorFile = workspace => path.join(workspace, '.snc-tools', 'mirrors.env');

// A URL has a scheme; a Git scp-style address looks like user@host:path. Anything else is a local path.
export const isUrl = value => /^[a-z][a-z0-9+.-]*:\/\//iu.test(value) || /^[\w.-]+@[\w.-]+:/u.test(value);

// Credentials embedded in a mirror URL must never reach the console.
export const masked = value => String(value).replace(/(\/\/)[^/@\s]+@/u, '$1***@');

export function parseMirrors(text) {
  const values = {};
  for (const line of String(text).split(/\r?\n/u)) {
    const match = /^(SNC_MIRROR_[A-Z_]+)=(.*)$/u.exec(line.trim());
    if (match && match[2].trim()) values[match[1]] = match[2].trim();
  }
  return values;
}

export async function readMirrors(file) {
  try { return parseMirrors(await readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}

export async function saveMirror(file, key, value) {
  if (!/^SNC_MIRROR_[A-Z_]+$/u.test(key) || /[\r\n]/u.test(value)) throw new Error('저장할 수 없는 미러 값입니다.');
  const values = { ...await readMirrors(file), [key]: value };
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = file + '.' + process.pid + '.tmp';
  await writeFile(temporary, Object.entries(values).map(([name, item]) => name + '=' + item).join('\n') + '\n', { mode: 0o600 });
  await rename(temporary, file);
}

async function reachable(url, { method = 'GET', timeout = 15000 } = {}) {
  try {
    const response = await fetch(url, { method, redirect: 'follow', signal: AbortSignal.timeout(timeout), headers: { Range: 'bytes=0-0' } });
    await response.body?.cancel().catch(() => {});
    return response.ok || response.status === 206;
  } catch { return false; }
}

const joinUrl = (base, suffix) => base.replace(/\/+$/u, '') + '/' + suffix;

/** Electron zip for this computer inside a local mirror folder laid out like the GitHub releases. */
export const localElectronZip = (folder, version, platform = process.platform, arch = process.arch) =>
  path.join(folder, 'v' + version, 'electron-v' + version + '-' + platform + '-' + arch + '.zip');

function gitReachable(base) {
  return new Promise(resolve => {
    const child = spawn('git', ['ls-remote', '--heads', joinUrl(base, 'snc-skills-client.git')], {
      stdio: 'ignore', windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -o BatchMode=yes -o ConnectTimeout=10' },
    });
    const timer = setTimeout(() => child.kill(), 30000);
    child.once('error', () => { clearTimeout(timer); resolve(false); });
    child.once('exit', code => { clearTimeout(timer); resolve(code === 0); });
  });
}

/** Checks that a candidate source can actually serve what the installer will request. */
export async function probeMirror(key, value, { electronVersion = '45.5.0' } = {}) {
  if (key === 'SNC_MIRROR_GIT') return await gitReachable(value) ? {} : null;
  if (!isUrl(value)) {
    // Local folders, for example snc-skills-server/offline from build-offline.sh.
    const kind = async file => (await stat(file).catch(() => null)) ?? null;
    if (key === 'SNC_MIRROR_PIP') return (await readdir(value).catch(() => [])).some(name => name.endsWith('.whl')) ? {} : null;
    if (key === 'SNC_MIRROR_NPM') return (await kind(path.join(value, '_cacache')))?.isDirectory() ? {} : null;
    if (key === 'SNC_MIRROR_ELECTRON') return (await kind(localElectronZip(value, electronVersion)))?.isFile() ? {} : null;
    return null;
  }
  if (key === 'SNC_MIRROR_NPM') return await reachable(joinUrl(value, 'ms')) ? {} : null;
  if (key === 'SNC_MIRROR_PIP') return await reachable(joinUrl(value, 'pip/')) ? {} : null;
  if (key === 'SNC_MIRROR_ELECTRON') {
    // GitHub and most mirrors use a "v" prefix; some (for example npmmirror) use the bare version.
    if (await reachable(joinUrl(value, 'v' + electronVersion + '/SHASUMS256.txt'))) return {};
    if (await reachable(joinUrl(value, electronVersion + '/SHASUMS256.txt'))) return { ELECTRON_CUSTOM_DIR: '{{ version }}' };
    return null;
  }
  return null;
}

/**
 * Returns the working source for `key` and any extra environment it needs. When the current
 * source is blocked it asks on an interactive terminal and saves the answer; without a terminal
 * it fails with the variable name to set.
 */
export async function resolveMirror(key, { workspace, probe = probeMirror, ask, interactive = process.stdin.isTTY, log = console.log, electronVersion } = {}) {
  const source = mirrorSources[key];
  if (!source) throw new Error('알 수 없는 미러 항목입니다: ' + key);
  const file = mirrorFile(workspace);
  const saved = await readMirrors(file);
  // A standard variable the tool itself reads (for example PIP_INDEX_URL) is honoured as well.
  let value = process.env[key]?.trim() || saved[key] || (source.alias && process.env[source.alias]?.trim()) || source.fallback;
  let prompt;
  try {
    for (;;) {
      const extra = await probe(key, value, { electronVersion });
      if (extra) {
        if (value !== source.fallback && saved[key] !== value && !process.env[key]) await saveMirror(file, key, value);
        return { value, env: extra };
      }
      const message = source.label + '에 연결할 수 없습니다: ' + masked(value);
      if (!interactive) throw new Error(message + '\n사내 미러 URL 또는 로컬 경로를 환경 변수 ' + key + ' 또는 ' + file + '에 ' + key + '=<주소> 형식으로 지정하세요.');
      if (!ask) {
        prompt = createInterface({ input: process.stdin, output: process.stdout });
        ask = question => prompt.question(question);
      }
      log(message);
      const answer = (await ask('사내 미러 URL 또는 로컬 경로를 입력하세요 (예: ' + source.example + ')\nEnter=다시 시도, q=중단: ')).trim();
      if (/^q(?:uit)?$/iu.test(answer)) throw new Error(source.label + ' 준비를 중단했습니다.');
      if (answer) value = answer;
    }
  } finally {
    prompt?.close();
  }
}
