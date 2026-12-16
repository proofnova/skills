// The app's own Codex: one fixed version (codex-version.json) so every PC runs the same Codex the app was tested
// with. Installers and packages carry it in the app folder (codex/); a copy of the app without it installs it into
// the app's data folder the first time it starts, in the background. The download is the platform package of
// @openai/codex from the npm registry, checked against the SHA-512 written in codex-version.json before anything is
// unpacked; the voice parts (not used by the app) are left out.
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream, createWriteStream, existsSync, readFileSync} from 'node:fs';
import {access, cp, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {Readable, Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const codexPin = JSON.parse(readFileSync(path.join(here, 'codex-version.json'), 'utf8'));
const triples = {
  'linux-x64': 'x86_64-unknown-linux-musl', 'linux-arm64': 'aarch64-unknown-linux-musl',
  'darwin-x64': 'x86_64-apple-darwin', 'darwin-arm64': 'aarch64-apple-darwin',
  'win32-x64': 'x86_64-pc-windows-msvc', 'win32-arm64': 'aarch64-pc-windows-msvc',
};
const exe = platform => platform === 'win32' ? 'codex.exe' : 'codex';
const stamp = ({version, platform, arch}) => ({version, platform, arch});

// The fixed-version Codex binaries this app may use, first the one in the app folder, then the one installed into
// the data folder. The app folder keeps one per OS (codex/linux-x64, codex/win32-x64 …), so the same copy of the app
// runs on Windows and Ubuntu and each takes its own. A folder counts only when its VERSION file names the pinned
// version for this platform.
export const platformKey = ({platform = process.platform, arch = process.arch} = {}) => `${platform}-${arch}`;
export function pinnedLocations({dataDir, appDir = here, platform = process.platform, arch = process.arch, pin = codexPin} = {}) {
  const folders = [path.join(appDir, 'codex', platformKey({platform, arch}))];
  if (dataDir) folders.push(path.join(dataDir, `${pin.version}-${platform}-${arch}`));
  return folders.map(folder => ({folder, binary: path.join(folder, 'bin', exe(platform))}));
}
export async function installedCodex(options = {}) {
  const {platform = process.platform, arch = process.arch, pin = codexPin} = options;
  const want = JSON.stringify(stamp({version: pin.version, platform, arch}));
  for (const {folder, binary} of pinnedLocations(options)) {
    try {
      const kept = JSON.parse(await readFile(path.join(folder, 'VERSION'), 'utf8'));
      if (JSON.stringify(stamp(kept)) !== want) continue;
      await access(binary);
      return binary;
    } catch {}
  }
  return null;
}

// Windows' own tar.exe (Windows 10 1803 and later): a Git for Windows tar earlier on PATH reads "C:\…" as a remote
// host and fails.
const systemTar = () => process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

// The npm package carried by an offline clone: snc-skills-server/offline/codex-<version>-<platform>.tgz, joined by
// bootstrap or still in its parts (.001, .002 …; GitHub takes no file over 100MB). The same bytes as the registry's,
// so the same SHA-512 checks them.
export async function offlineCodex({appDir = here, platform = process.platform, arch = process.arch, pin = codexPin} = {}) {
  const file = path.join(appDir, '..', 'snc-skills-server', 'offline', `codex-${pin.version}-${platform}-${arch}.tgz`);
  if (await access(file).then(() => true, () => false)) return [file];
  const parts = [];
  for (let index = 1; ; index++) {
    const part = `${file}.${String(index).padStart(3, '0')}`;
    if (!await access(part).then(() => true, () => false)) break;
    parts.push(part);
  }
  return parts.length ? parts : null;
}

// Checks and unpacks the pinned Codex for one platform into `dest` (replaced only once the new copy is complete):
// from `files` (the offline package) when given, otherwise downloaded from the npm registry. Returns the binary.
// `fetch` may be Electron's net.fetch (the system's proxy and certificates).
export async function installCodex({dest, platform = process.platform, arch = process.arch, pin = codexPin, fetch: get = fetch,
  files = null, registry = 'https://registry.npmjs.org', tar = systemTar()}) {
  const key = `${platform}-${arch}`, integrity = pin.packages?.[key], triple = triples[key];
  if (!integrity || !triple) throw new Error(`Codex ${pin.version}에는 ${key}용 패키지가 없습니다.`);
  const url = `${registry}/@openai/codex/-/codex-${pin.version}-${key}.tgz`;
  // Unpacked beside dest (same disk), so the finished folder moves into place in one rename.
  await mkdir(path.dirname(dest), {recursive: true});
  const work = await mkdtemp(path.join(path.dirname(dest), '.codex-download-'));
  try {
    let source;
    if (files?.length) source = Readable.from((async function* () { for (const file of files) yield* createReadStream(file); })());
    else {
      const response = await get(url);
      if (!response.ok || !response.body) throw new Error(`Codex ${pin.version} 내려받기 실패 (HTTP ${response.status})`);
      source = Readable.fromWeb(response.body);
    }
    const archive = path.join(work, 'codex.tgz'), hash = createHash('sha512');
    await pipeline(source, new Transform({transform(chunk, _encoding, done) { hash.update(chunk); done(null, chunk); }}), createWriteStream(archive));
    const got = 'sha512-' + hash.digest('base64');
    if (got !== integrity) throw new Error(`${files?.length ? '오프라인' : '내려받은'} Codex ${pin.version}의 SHA-512가 codex-version.json과 다릅니다.`);
    const unpacked = path.join(work, 'unpacked');
    await mkdir(unpacked);
    await new Promise((resolve, reject) => execFile(tar, ['--exclude=*/codex-resources/voice', '-xzf', archive, '-C', unpacked, 'package/vendor'],
      {windowsHide: true, timeout: 10 * 60 * 1000}, error => error ? reject(new Error('Codex 압축 풀기 실패: ' + error.message)) : resolve()));
    const folder = path.join(unpacked, 'package', 'vendor', triple);
    await access(path.join(folder, 'bin', exe(platform)));
    await writeFile(path.join(folder, 'VERSION'), JSON.stringify(stamp({version: pin.version, platform, arch})) + '\n');
    await rm(dest, {recursive: true, force: true});
    await rename(folder, dest);
    return path.join(dest, 'bin', exe(platform));
  } finally {
    await rm(work, {recursive: true, force: true}).catch(() => {});
  }
}

// Whether files can be made in a folder (made if missing).
async function writable(folder) {
  try {
    await mkdir(folder, {recursive: true});
    const probe = path.join(folder, `.write-${process.pid}-${Date.now()}`);
    await writeFile(probe, '');
    await rm(probe, {force: true});
    return true;
  } catch { return false; }
}

// The app's Codex home (CODEX_HOME: its config.toml, model catalog and conversation records) beside the app's Codex,
// at codex/home in the app folder, so it moves with the app folder like the Codex itself: settings and conversations
// come along wherever the folder goes. The app data folder (dataHome) only when the app folder cannot be written
// (Program Files, /opt). The first time, a home kept in the app data before (legacy) is moved in, so conversations
// go on.
const homes = new Map();
// Codex's state database (state_<n>.sqlite, table threads) keeps each conversation's file by full path, under the home
// it was made in. Every path whose home is not this one (the folder moved; the home brought in from the app data; an
// older app that kept no note of its place) is pointed at the same file under this home. A database Codex changed in
// a way this does not know is left as it is (that conversation then starts anew, as before).
export async function rehome(home) {
  let DatabaseSync;
  try { ({DatabaseSync} = await import('node:sqlite')); } catch { return 0; }
  let changed = 0;
  for (const name of await readdir(home).catch(() => [])) {
    if (!/^state_\d+\.sqlite$/u.test(name)) continue;
    let db;
    try {
      db = new DatabaseSync(path.join(home, name));
      const columns = db.prepare("SELECT name FROM pragma_table_info('threads')").all().map(row => row.name);
      if (!columns.includes('rollout_path')) continue;
      const update = db.prepare('UPDATE threads SET rollout_path = ? WHERE rowid = ?');
      for (const row of db.prepare('SELECT rowid AS id, rollout_path AS file FROM threads').all()) {
        // .../<old home>/sessions/2026/12/16/rollout-….jsonl (either separator) → <home>/sessions/2026/12/16/rollout-….jsonl
        const match = /^(.*)[\\/](sessions[\\/].+)$/u.exec(String(row.file ?? ''));
        if (!match || match[1] === home) continue;
        const moved = path.join(home, ...match[2].split(/[\\/]/u));
        if (moved !== row.file) { update.run(moved, row.id); changed++; }
      }
    } catch {} finally { try { db?.close(); } catch {} }
  }
  return changed;
}
export function codexHome({dataHome, legacy = dataHome, appDir = here} = {}) {
  const key = JSON.stringify([dataHome, legacy, appDir]);
  if (!homes.has(key)) homes.set(key, (async () => {
    const own = path.join(appDir, 'codex', 'home');
    if (!await writable(own)) { await mkdir(dataHome, {recursive: true, mode: 0o700}); return dataHome; }
    let before = (await readFile(path.join(own, '.home-path'), 'utf8').catch(() => '')).trim() || null;
    if (legacy && legacy !== own && await access(path.join(legacy, 'config.toml')).then(() => true, () => false)
      && !await access(path.join(own, 'config.toml')).then(() => true, () => false)) {
      await cp(legacy, own, {recursive: true, force: false, errorOnExist: false}).catch(() => {});
      await rm(legacy, {recursive: true, force: true}).catch(() => {});
      before = legacy;
    }
    // Moved (the app folder, or the home brought in from the app data), or not noted yet: Codex's records of its
    // conversations name their files by full path, so they are pointed at the new place — conversations go on.
    if (before !== own) await rehome(own);
    await writeFile(path.join(own, '.home-path'), own + '\n').catch(() => {});
    return own;
  })().catch(error => { homes.delete(key); throw error; }));
  return homes.get(key);
}

// At start: the pinned Codex when it is already there, otherwise installed into the data folder once (one download
// at a time). The answer is kept for this run; a failure gives null and the app uses any other Codex it finds.
let preparing = null;
export const codexSetup = {state: 'idle', error: '', binary: null};
// Always, also with SNC_CODEX_BIN set: one that points nowhere is passed over and this one is used.
// Asked again after it failed or after its Codex went away (the codex folder deleted while the app runs), it sets
// Codex up again; while one setup runs, everyone waits for that one.
export function prepareCodex({dataDir, fetch: get, ...rest} = {}) {
  if (preparing && codexSetup.state === 'installing') return preparing;
  if (preparing && codexSetup.state === 'ready' && codexSetup.binary && existsSync(codexSetup.binary)) return preparing;
  codexSetup.state = 'installing';
  preparing = (async () => {
    const found = await installedCodex({dataDir, ...rest});
    if (found) return Object.assign(codexSetup, {state: 'ready', binary: found}).binary;
    codexSetup.state = 'installing';
    const {platform = process.platform, arch = process.arch} = rest;
    // An offline clone's package first (no network needed), else the npm registry.
    const files = await offlineCodex(rest);
    // Into the app folder (codex/<platform>, beside the app's own files: one place to find, run and replace it),
    // or the data folder when the app folder cannot be written (an installed app under Program Files or /opt).
    const [own, data] = pinnedLocations({dataDir, ...rest});
    const dest = await writable(path.dirname(own.folder)) ? own.folder : data?.folder;
    if (!dest) return null;
    const binary = await installCodex({dest, platform, arch, files, ...(rest.pin ? {pin: rest.pin} : {}), ...(get ? {fetch: get} : {})});
    return Object.assign(codexSetup, {state: 'ready', binary, error: ''}).binary;
  })().catch(error => { Object.assign(codexSetup, {state: 'failed', error: error.message}); return null; });
  return preparing;
}
export const preparedCodex = () => preparing;
