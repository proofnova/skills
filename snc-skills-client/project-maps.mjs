import {execFile} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {lstat, mkdir, open, readFile, readdir, realpath, rename, stat, unlink, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const scanFile = fileURLToPath(new URL('./project_map_scan.py', import.meta.url));
const run = promisify(execFile);
const sections = ['files', 'resources'];
const cacheLifetime = 7 * 24 * 60 * 60 * 1000;
const logLifetime = 3 * 24 * 60 * 60 * 1000;
const logSize = 256 * 1024;
const projectIdPattern = /^[a-z0-9][a-z0-9-]{0,79}$/u;
const logNamePattern = /\.(?:log(?:\.[a-z0-9_-]+)*|out|err|jsonl)$/iu;
const logRecordPattern = /^[a-f0-9]{64}--[\p{L}\p{N}_.-]+\.json$/u;
const hash = value => createHash('sha256').update(value).digest('hex');
// The desktop map keeps more objects than the shared data-bank defaults (5000 nodes, 15000 edges).
const scanLimits = ['--max-files=2000', '--max-nodes=15000', '--max-edges=45000', '--max-resources=6000'];

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function save(file, bytes) {
  await mkdir(path.dirname(file), {recursive: true, mode: 0o700});
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, bytes, {flag: 'wx', mode: 0o600});
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

export async function scanProject(folder, name) {
  const python = process.env.SNC_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  let result;
  try {
    const {stdout} = await run(python, ['-I', '-X', 'utf8', scanFile, '--root=' + folder, '--project=' + name, ...scanLimits], {
      cwd: path.dirname(scanFile), windowsHide: true, timeout: 120000, maxBuffer: 64 * 1024 * 1024,
    });
    result = JSON.parse(stdout);
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('로컬 지도 분석을 실행하려면 Python 3.10 이상을 설치하세요.');
    let failure;
    try { failure = JSON.parse(error.stdout); } catch {}
    throw new Error(failure?.message || '분석 시간 또는 크기 한도를 확인하세요. 프로젝트 폴더 범위를 좁힐 수 있습니다.');
  }
  return {graphs: {files: result.graphs.graft, resources: result.graphs.graphify}, summary: result.summary};
}

function inspectCache(entry, revision, digest, now) {
  return entry?.revision === revision && entry?.sha256 === digest &&
    Number.isFinite(entry.lastUsedAt) && now - entry.lastUsedAt < cacheLifetime ? entry : null;
}

async function filesAt(directory) {
  try { return await readdir(directory, {withFileTypes: true}); }
  catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function logEntries(directory, now) {
  const records = [];
  for (const item of await filesAt(directory)) {
    if (!item.isFile() || !logRecordPattern.test(item.name)) continue;
    const file = path.join(directory, item.name);
    const record = await readJson(file).catch(error => {
      if (error instanceof SyntaxError) return {expiresAt: 0};
      throw error;
    });
    if (!record) continue;
    if (!Number.isFinite(record.expiresAt) || now >= record.expiresAt) {
      // The key and the log contents share a file and expire together.
      await unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
    } else {
      records.push({file, record});
    }
  }
  return records;
}

async function readSourceLog(folder, selection) {
  const file = await realpath(selection);
  const local = path.relative(folder, file);
  const name = path.basename(file);
  if (file !== path.resolve(selection) || !local || path.isAbsolute(local) || local === '..' ||
      local.startsWith('..' + path.sep) || !logNamePattern.test(name))
    throw new Error('연결한 프로젝트 폴더 안의 로그 파일을 선택하세요.');
  const before = await lstat(file);
  if (!before.isFile()) throw new Error('일반 로그 파일을 선택하세요.');
  const descriptor = await open(file, 'r');
  try {
    const current = await descriptor.stat();
    if (!current.isFile() || current.ino !== before.ino || current.dev !== before.dev || await realpath(file) !== file)
      throw new Error('로그 파일이 변경되었습니다. 다시 선택하세요.');
    const start = Math.max(0, current.size - logSize);
    const buffer = Buffer.alloc(current.size - start);
    const {bytesRead} = await descriptor.read(buffer, 0, buffer.length, start);
    const content = buffer.subarray(0, bytesRead);
    if (content.includes(0)) throw new Error('텍스트 로그 파일을 선택하세요.');
    return {name, path: local.split(path.sep).join('/'), bytes: bytesRead, truncated: start > 0, text: content.toString('utf8')};
  } finally {
    await descriptor.close();
  }
}

function analysisSummary(summary) {
  const pick = (value, limit) => Object.fromEntries(Object.entries(value || {}).slice(0, limit));
  return {
    files: summary.files, symbols: summary.symbols, resources: summary.resources,
    skipped: summary.skippedTotal ?? summary.skipped.length,
    ...(summary.filesSeen !== undefined ? {
      filesSeen: summary.filesSeen, skippedByReason: pick(summary.skippedByReason, 20),
      excluded: pick(summary.excluded?.byReason, 20), coverage: pick(summary.coverage, 30),
      resourcesByType: pick(summary.resourcesByType, 40), truncated: summary.truncated || {}, durationMs: summary.durationMs,
    } : {}),
  };
}

const roleOrder = ['manifest', 'infra', 'ci', 'source', 'migration', 'script', 'config', 'test', 'docs', 'data', 'asset', 'generated', 'other'];

/**
 * Compact plain-text digest of both maps for an agent prompt: structure, entry points, routes,
 * data, configuration names and the limits that dropped content. Values are never included because
 * the scanner stores names only.
 */
export function describeProjectMap(graphs, summary = {}, {maxChars = 16000} = {}) {
  const limit = Math.min(Math.max(Number(maxChars) || 16000, 2000), 60000);
  const files = graphs?.files?.nodes || graphs?.graft?.nodes || [];
  const resources = graphs?.resources?.nodes || graphs?.graphify?.nodes || [];
  const fileEdges = graphs?.files?.edges || graphs?.graft?.edges || [];
  const out = [];
  const line = text => out.push(text);
  const list = (title, items, render, max = 40) => {
    if (!items.length) return;
    line(`\n## ${title} (${items.length})`);
    for (const item of items.slice(0, max)) line('- ' + render(item));
    if (items.length > max) line(`- … ${items.length - max}개 더 있음`);
  };
  const fileNodes = files.filter(node => node.kind === 'file');
  line(`# 프로젝트 지도 요약`);
  line(`파일 ${summary.files ?? fileNodes.length}개` + (summary.filesSeen && summary.filesSeen !== summary.files ? ` (폴더 전체 ${summary.filesSeen}개 중)` : '') +
    ` · 선언 ${summary.symbols ?? 0}개 · 리소스 ${summary.resources ?? 0}개`);
  if (summary.coverage) line('언어: ' + Object.entries(summary.coverage).filter(([key]) => !['binary', 'other', 'data'].includes(key))
    .map(([key, value]) => key + ' ' + value.files + (value.symbols ? `(선언 ${value.symbols})` : '')).join(', '));
  const truncated = summary.truncated || {};
  if (Object.keys(truncated).length || summary.skipped) line('주의: 한도로 빠진 내용 ' + JSON.stringify(truncated) +
    (summary.skippedByReason ? ' · 건너뜀 ' + JSON.stringify(summary.skippedByReason) : ` · 건너뜀 ${summary.skipped}건`));
  const directories = files.filter(node => node.kind === 'module' && node.path && node.path.split('/').length <= 2);
  list('폴더', directories, node => `${node.path}/ — ${node.summary || ''}`, 40);
  list('진입점', fileNodes.filter(node => node.entry), node => `${node.path} — ${node.summary}`, 20);
  list('매니페스트·인프라·CI', fileNodes.filter(node => ['manifest', 'infra', 'ci'].includes(node.role)), node => `${node.path} — ${node.summary}`, 30);
  const byType = type => resources.filter(node => node.resourceType === type);
  list('API 엔드포인트', byType('api'), node => `${node.label} — ${node.locations?.[0] || node.path || ''}${node.summary?.includes('·') ? ' · ' + node.summary.split('·').pop().trim() : ''}`, 80);
  list('API 호출(클라이언트)', byType('api-call'), node => `${node.label} — ${node.locations?.[0] || ''}`, 30);
  list('DB 테이블', byType('database-table'), node => `${node.label} — ${node.summary} ${node.usedByCount ? '· 코드 사용 ' + node.usedByCount + '개 파일' : ''}`, 60);
  list('DB 마이그레이션', byType('migration'), node => node.label, 15);
  list('컨테이너·클라우드', [...byType('container-service'), ...byType('cloud-resource'), ...byType('k8s')], node => `${node.label} — ${node.summary}`, 40);
  list('데이터 저장소·외부 서비스', [...byType('datastore'), ...byType('external-service')], node => `${node.label} (${node.files || 1}개 파일)`, 30);
  list('환경변수 이름', byType('environment'), node => `${node.label} — ${node.locations?.slice(0, 2).join(', ') || ''}`, 60);
  list('설정 키 참조', byType('config-ref'), node => node.label, 30);
  list('패키지 의존성', byType('dependency'), node => node.label + (node.scope ? ` (${node.scope})` : ''), 60);
  list('CI 작업·태스크', [...byType('ci-job'), ...byType('task')], node => `${node.label} — ${node.summary}`, 30);
  const tests = fileNodes.filter(node => node.role === 'test');
  const tested = new Map();
  for (const edge of fileEdges) if (edge.relation === 'tests') tested.set(edge.source, [...(tested.get(edge.source) || []), edge.target.slice(5)]);
  list('테스트', tests, node => `${node.path}${node.tests ? ` (케이스 ${node.tests})` : ''}${tested.get(node.id) ? ' → ' + tested.get(node.id).slice(0, 4).join(', ') : ''}`, 40);
  const symbolsByFile = new Map();
  for (const node of files) if (node.kind !== 'file' && node.kind !== 'module' && node.path) {
    const items = symbolsByFile.get(node.path) || [];
    items.push(node);
    symbolsByFile.set(node.path, items);
  }
  const sources = fileNodes.filter(node => ['source', 'migration', 'script'].includes(node.role) && symbolsByFile.has(node.path))
    .sort((a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role) || a.path.localeCompare(b.path));
  line(`\n## 소스 파일과 주요 선언 (${sources.length})`);
  for (const node of sources) {
    const symbols = symbolsByFile.get(node.path).filter(item => !item.label.includes('.') || item.symbolKind === 'method')
      .slice(0, 12).map(item => item.signature ? item.signature.slice(0, 90) : item.label);
    line(`- ${node.path}${node.description ? ' — ' + node.description.slice(0, 120) : ''}: ${symbols.join('; ')}`);
    if (out.join('\n').length > limit) break;
  }
  let text = out.join('\n');
  if (text.length > limit) text = text.slice(0, limit - 40) + '\n… (요약 길이 한도로 잘림)';
  return text;
}

export function createProjectMaps({directory, account, lookupProject, pickFolder, pickLog, scan = scanProject, now = Date.now}) {
  const active = new Set();
  const logsRoot = path.join(directory, 'runtime', 'cache', 'project-logs');
  let pendingLogs = Promise.resolve();
  function withLogs(operation) {
    const result = pendingLogs.then(operation);
    pendingLogs = result.catch(() => {});
    return result;
  }
  async function request(action, input) {
    const projectId = input?.projectId;
    if (typeof projectId !== 'string' || !projectIdPattern.test(projectId))
      throw new Error('등록한 프로젝트를 선택하세요.');
    const section = input.section;
    if (section !== 'cache' && !sections.includes(section)) throw new Error('프로젝트 지도 탭을 선택하세요.');
    if (section !== 'cache' && ['cache-log', 'read-log', 'delete-log'].includes(action))
      throw new Error('캐시 지도에서 로그 캐시를 관리하세요.');
    const owner = account();
    const project = owner && lookupProject(projectId);
    if (!project) throw new Error('현재 계정에서 등록한 프로젝트를 다시 여세요.');
    const checkAccount = () => {
      if (account() !== owner || !lookupProject(projectId)) throw new Error('프로젝트 또는 연결 계정이 변경되었습니다.');
    };
    const accountKey = hash(owner);
    const location = path.join(directory, 'knowledge-maps', 'projects', accountKey, projectId);
    const settings = path.join(location, 'state.json');
    const cacheFile = section => path.join(directory, 'runtime', 'cache', 'project-maps', accountKey, projectId, section + '.json');
    if (active.has(location)) throw new Error('이 프로젝트의 다른 작업이 진행 중입니다.');
    active.add(location);
    try {
      let state = await readJson(settings) || {folder: null, revision: 0, latest: null};
      checkAccount();
      if (action === 'choose') {
        const choice = await pickFolder(project.name);
        checkAccount();
        if (choice) {
          const folder = await realpath(choice);
          if (!(await stat(folder)).isDirectory()) throw new Error('프로젝트 폴더를 선택하세요.');
          checkAccount();
          if (folder !== state.folder) {
            state = {...state, folder, latest: null};
            await save(settings, JSON.stringify(state));
          }
        }
      } else if (action === 'analyze') {
        if (!state.folder || input.folder !== state.folder || await realpath(state.folder) !== state.folder)
          throw new Error('프로젝트 폴더가 변경되었습니다. 대상 폴더와 범위를 다시 확인하세요.');
        const result = await scan(state.folder, project.name);
        checkAccount();
        if (await realpath(state.folder) !== state.folder) throw new Error('프로젝트 폴더가 변경되었습니다.');
        const revision = state.revision + 1;
        const file = 'r' + revision + '-' + randomUUID() + '.json';
        const bytes = JSON.stringify(result.graphs);
        const latest = {file, sha256: hash(bytes), at: new Date(now()).toISOString(), summary: analysisSummary(result.summary)};
        await save(path.join(location, file), bytes);
        checkAccount();
        state = {...state, revision, latest};
        await save(settings, JSON.stringify(state));
      } else if (!['view', 'brief', 'cache-log', 'read-log', 'delete-log'].includes(action)) {
        throw new Error('요청한 프로젝트 지도 작업을 확인하세요.');
      }
      const {folder, revision, latest} = state;
      const result = {folder, revision, analysis: latest ? {at: latest.at, summary: latest.summary} : null};
      if (section === 'cache') {
        let picked;
        if (action === 'cache-log') {
          if (!folder || input.folder !== folder || await realpath(folder) !== folder)
            throw new Error('연결한 프로젝트 폴더를 다시 확인하세요.');
          const selection = await pickLog(project.name, folder);
          checkAccount();
          if (selection) picked = await readSourceLog(folder, selection);
        }
        const logState = await withLogs(async () => {
          checkAccount();
          if (!folder) return {logs: []};
          const logDirectory = path.join(logsRoot, accountKey, projectId, hash(folder));
          const time = now();
          let entries = await logEntries(logDirectory, time), text;
          if (picked) {
            const id = hash(picked.path);
            const current = entries.find(item => item.record.id === id);
            if (!current && entries.length >= 24) throw new Error('이 프로젝트의 로그 캐시 상한은 24개입니다. 항목을 삭제하고 다시 선택하세요.');
            const record = {...picked, id, cachedAt: time, expiresAt: time + logLifetime};
            const slug = picked.name.replace(/[^\p{L}\p{N}_.-]/gu, '_').slice(0, 70);
            const file = path.join(logDirectory, id + '--' + slug + '.json');
            await save(file, JSON.stringify(record));
            entries = [...entries.filter(item => item.record.id !== id), {file, record}];
          } else if (action === 'delete-log' || action === 'read-log') {
            const item = entries.find(entry => entry.record.id === input.logId);
            if (!item) throw new Error('캐시가 만료됐거나 삭제됐습니다. 캐시 지도를 다시 여세요.');
            if (action === 'delete-log') {
              await unlink(item.file);
              entries = entries.filter(entry => entry !== item);
            } else text = {name: item.record.name, text: item.record.text, truncated: item.record.truncated};
          }
          const logs = entries.map(({record: {text: _text, ...metadata}}) => metadata)
            .sort((left, right) => left.name.localeCompare(right.name) || left.path.localeCompare(right.path));
          return {logs, log: text};
        });
        checkAccount();
        if (!latest) return {...result, ...logState, cache: []};
        const entries = await Promise.all(sections.map(async kind => {
          const entry = inspectCache(await readJson(cacheFile(kind)).catch(() => null), revision, latest.sha256, now());
          if (!entry) return null;
          return {kind, revision, lastUsedAt: entry.lastUsedAt, expiresAt: entry.lastUsedAt + cacheLifetime,
            hits: entry.hits, nodes: entry.projection.nodes.map(({id, label, kind, resourceType, path}) => ({id, label, kind, resourceType, path})),
            edges: entry.projection.edges.length, bytes: Buffer.byteLength(JSON.stringify(entry.projection))};
        }));
        checkAccount();
        return {...result, ...logState, cache: entries.filter(Boolean)};
      }
      if (!latest) return result;
      if (!/^r[1-9]\d*-[a-f0-9-]{36}\.json$/u.test(latest.file)) throw new Error('저장한 지도의 경로를 확인하세요.');
      const bytes = await readFile(path.join(location, latest.file));
      if (hash(bytes) !== latest.sha256) throw new Error('저장한 지도와 해시가 일치하지 않습니다. 다시 분석하세요.');
      if (action === 'brief') {
        const graphs = JSON.parse(bytes);
        return {...result, brief: describeProjectMap(graphs, latest.summary, {maxChars: input.maxChars})};
      }
      const graph = JSON.parse(bytes)[section];
      const time = now();
      const previous = inspectCache(await readJson(cacheFile(section)).catch(() => null), revision, latest.sha256, time);
      let projection = previous?.projection;
      if (!projection) {
        const nodes = graph.nodes.slice(0, 120);
        const ids = new Set(nodes.map(node => node.id));
        projection = {nodes, edges: graph.edges.filter(edge => ids.has(edge.source) && ids.has(edge.target))};
      }
      checkAccount();
      await save(cacheFile(section), JSON.stringify({
        revision, sha256: latest.sha256, lastUsedAt: time, hits: previous ? previous.hits + 1 : 0, projection,
      }));
      return {...result, graph, projection};
    } finally {
      active.delete(location);
    }
  };
  // The map summary for a work folder (the folder of a registered project, or a folder inside it), for the work
  // agent and Codex: what the project has (folders, entry points, routes, tables, settings, tests, main
  // declarations) before they read a file. Null when no analysed map covers the folder.
  request.briefForFolder = async (folder, {maxChars = 12000} = {}) => {
    const owner = account();
    if (!owner || typeof folder !== 'string') return null;
    const real = await realpath(folder).catch(() => null);
    if (!real) return null;
    const accountRoot = path.join(directory, 'knowledge-maps', 'projects', hash(owner));
    let best = null;
    for (const entry of await filesAt(accountRoot)) {
      if (!entry.isDirectory() || !projectIdPattern.test(entry.name)) continue;
      const location = path.join(accountRoot, entry.name);
      const state = await readJson(path.join(location, 'state.json')).catch(() => null);
      if (!state?.folder || !state.latest || !/^r[1-9]\d*-[a-f0-9-]{36}\.json$/u.test(state.latest.file)) continue;
      const inside = real === state.folder || real.startsWith(state.folder + path.sep);
      if (inside && (!best || state.folder.length > best.state.folder.length)) best = {location, state};
    }
    if (!best) return null;
    const bytes = await readFile(path.join(best.location, best.state.latest.file)).catch(() => null);
    if (!bytes || hash(bytes) !== best.state.latest.sha256) return null;
    return {folder: best.state.folder, at: best.state.latest.at, brief: describeProjectMap(JSON.parse(bytes), best.state.latest.summary, {maxChars})};
  };
  request.sweepLogs = () => withLogs(async () => {
    const time = now();
    for (const owner of await filesAt(logsRoot)) {
      if (!owner.isDirectory() || !/^[a-f0-9]{64}$/u.test(owner.name)) continue;
      const ownerPath = path.join(logsRoot, owner.name);
      for (const project of await filesAt(ownerPath)) {
        if (!project.isDirectory() || !projectIdPattern.test(project.name)) continue;
        const projectPath = path.join(ownerPath, project.name);
        for (const folder of await filesAt(projectPath))
          if (folder.isDirectory() && /^[a-f0-9]{64}$/u.test(folder.name)) await logEntries(path.join(projectPath, folder.name), time);
      }
    }
  });
  return request;
}
