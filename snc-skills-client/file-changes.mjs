import {execFile} from 'node:child_process';
import {gitProgram,hasGit} from './git-program.mjs';
import {gentle} from './background.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdir,open,readFile,readdir,realpath,rename,stat,unlink,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';
import {changeBlocks,compareLines} from './web/file-changes-view.mjs';
import {createReviewRequests} from './review-requests.mjs';

const exec = promisify(execFile);
const maxFile = 512 * 1024;
const maxSnapshot = 16 * 1024 * 1024;
const maxEntries = 10000;
const decoder = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true});
const excluded = /^(?:\.git|\.svn|\.hg|node_modules|\.venv|venv|__pycache__|\.pytest_cache|\.cache|\.next|\.gradle|dist|build|target|\.local|\.ssh|\.aws|\.codex-attachments|\.env(?:\..*)?|connection\.json|credentials(?:\..*)?|.*\.(?:pem|p12|pfx|key))$/iu;
const sessionId = /^[a-z0-9_-]{1,128}$/iu;
// Words written right after a path in Korean ("C:\work\app에서", "a.txt를") that are not part of it.
const particle = /(?:에서는|에서|에는|에게|으로|부터|까지|이랑|하고|에|의|을|를|은|는|이|가|로|도|만|안|랑|와|과|폴더|파일)$/u;

/** This computer's absolute path for a path written in a request (C:\…, C:/…, \\server\share\… on Windows), or null. */
export function absoluteOf(value, platform = process.platform) {
  const text = String(value ?? '').trim().replace(/^["'`]+|["'`]+$/gu,'');
  if (!text || text.length > 1000 || text.includes('\0')) return null;
  const paths = platform === 'win32' ? path.win32 : path.posix;
  if (platform === 'win32' ? !/^(?:[a-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/iu.test(text) : !text.startsWith('/')) return null;
  return paths.normalize(text);
}

/** The existing file or folder a written path names, trying it without trailing Korean particles too. */
async function existing(written, platform = process.platform, allowNew = true) {
  const first = absoluteOf(written, platform);
  let candidate = first;
  for (let tries = 0; candidate && tries < 4; tries++) {
    const info = await stat(candidate).catch(() => null);
    if (info) return {path: await realpath(candidate), directory: info.isDirectory(), rest: first.slice(candidate.length).trimStart()};
    const trimmed = candidate.replace(particle, '').trimEnd();
    if (trimmed === candidate) break;
    candidate = trimmed;
  }
  // A file still to be made ("C:\work\new.txt 만들어줘"): its folder exists and it has a file extension, so a folder
  // name cut at a space ("C:\Users\me\바탕") does not count.
  if (!allowNew || !candidate || !/\.[A-Za-z0-9]{1,10}$/u.test(candidate)) return null;
  const parent = await stat(path.dirname(candidate)).catch(() => null);
  return parent?.isDirectory() ? {path: path.join(await realpath(path.dirname(candidate)), path.basename(candidate)), directory: false, missing: true,
    rest: first.slice(candidate.length)} : null;
}
const inside = (folder, target) => { const relative = path.relative(folder, target); return !relative.startsWith('..') && !path.isAbsolute(relative); };
const oidPattern = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u;

function text(buffer) {
  if (buffer.includes(0)) return null;
  try { return decoder.decode(buffer); } catch { return null; }
}

function safeName(name) {
  return typeof name === 'string' && name.split('/').every(part => part && part !== '.' && part !== '..' &&
    !/[\\:\x00-\x1f\ufffd]/u.test(part) && !excluded.test(part) &&
    (process.platform !== 'win32' || !/[. ]$/u.test(part)));
}

// Log files are listed too, also when .gitignore leaves them out (*.log, *.log.1, and what is in a log or logs folder).
// One too large to compare by content is compared by its size (and, without Git, its time), and shown by its end.
export const isLog = name => /(?:^|\/)(?:[^/]+\.log(?:\.\d+)?|logs?\/[^/]+)$/iu.test(String(name));
const logTail = 256 * 1024;
const maxLogs = 200;
// Logs .gitignore leaves out, without reading every ignored file (node_modules …): ignored folders come as one entry,
// and only a log or logs folder among them is looked into.
async function ignoredLogs(repository, scope) {
  const output = await git(repository,['ls-files','-o','-i','--exclude-standard','--directory','-z','--',...scope]).catch(()=>Buffer.alloc(0));
  const found = [];
  for (const entry of output.toString('utf8').split('\0').filter(Boolean)) {
    if (found.length >= maxLogs) break;
    if (!entry.endsWith('/')) { if (isLog(entry)) found.push(entry); continue; }
    if (!/(?:^|\/)logs?\/$/iu.test(entry)) continue;
    const items = await readdir(path.join(repository, ...entry.split('/').filter(Boolean)),{withFileTypes:true}).catch(()=>[]);
    for (const item of items) if (item.isFile() && found.length < maxLogs) found.push(entry + item.name);
  }
  return found;
}

// 무시: a pattern typed in the Git panel goes into the .gitignore of the repository root. Files Git already tracks are
// not hidden by it; the answer says how many a pattern matches.
const maxIgnoreLines = 2000;
async function readIgnore(repository) {
  const file = path.join(repository,'.gitignore');
  const info = await lstat(file).catch(error=>{ if (error.code === 'ENOENT') return null; throw error; });
  if (info && !info.isFile()) throw new Error('.gitignore가 일반 파일이 아닙니다(링크 등). 직접 확인하세요.');
  const text = info ? await readFile(file,'utf8') : '';
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  return {file,text,newline,lines:text ? text.replace(/\r?\n$/u,'').split(/\r?\n/u) : []};
}
async function writeIgnore(file, lines, newline) {
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temporary,lines.length ? lines.join(newline) + newline : '');
  await rename(temporary,file);
}
// One pattern as written (a line of .gitignore); null for a blank line or a comment.
function checkedPattern(value) {
  const pattern = String(value ?? '').replace(/(?<!\\)\s+$/u,'').replace(/^\s+/u,'');
  if (!pattern || pattern.startsWith('#')) return null;
  if (pattern.length > 300 || /[\0\r\n]/u.test(pattern)) throw new Error(`무시 패턴은 한 줄에 300자까지 씁니다: ${pattern.slice(0,60)}`);
  if (/^!?\/*$/u.test(pattern)) throw new Error('모든 파일을 무시하는 패턴은 쓸 수 없습니다.');
  return pattern;
}
async function addIgnore(repository, patterns) {
  const {file,lines,newline} = await readIgnore(repository);
  const present = new Set(lines.map(line=>line.trim()));
  const added = [...new Set(patterns)].filter(pattern=>!present.has(pattern));
  if (lines.length + added.length > maxIgnoreLines) throw new Error(`.gitignore는 ${maxIgnoreLines}줄까지 다룹니다.`);
  if (added.length) await writeIgnore(file,[...lines,...added],newline);
  return added;
}
async function trackedIgnored(repository) {
  const output = await git(repository,['ls-files','-c','-i','--exclude-standard','-z']).catch(()=>Buffer.alloc(0));
  return output.toString('utf8').split('\0').filter(Boolean).slice(0,500);
}

// Images are shown as pictures in the comparison (이전 · 이후), so they may be larger than text files.
const imageTypes = {'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.webp':'image/webp',
  '.svg':'image/svg+xml','.bmp':'image/bmp','.ico':'image/x-icon','.avif':'image/avif'};
const maxImage = 8 * 1024 * 1024;
export const imageType = name => imageTypes[path.extname(String(name)).toLowerCase()] ?? null;
const sizeLimit = name => imageType(name) ? maxImage : maxFile;

// Whether two paths are the same directory on disk (device and file id), however they are written.
async function sameDirectory(a, b) {
  try {
    const [one, two] = await Promise.all([stat(a, {bigint: true}), stat(b, {bigint: true})]);
    return one.isDirectory() && two.isDirectory() && one.dev === two.dev && one.ino === two.ino && one.ino !== 0n;
  } catch { return false; }
}

async function localFile(root, name, limit = sizeLimit(name)) {
  const file = path.join(root, ...name.split('/'));
  let handle;
  try {
    const info = await lstat(file);
    if (!info.isFile() || await realpath(file) !== file || info.size > limit) return {omitted:true};
    handle = await open(file, 'r');
    const opened = await handle.stat();
    if (!opened.isFile() || opened.ino !== info.ino || opened.dev !== info.dev || await realpath(file) !== file)
      return {omitted:true};
    const buffer = Buffer.allocUnsafe(Math.min(opened.size + 1, limit + 1));
    let offset = 0;
    while (offset < buffer.length) {
      const {bytesRead} = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    return offset > limit || offset !== opened.size ? {omitted:true} : buffer.subarray(0, offset);
  } catch (error) {
    if (['ENOENT','ENOTDIR'].includes(error.code)) return null;
    // Windows: a file another program holds open (EBUSY: Office's ~$ files, a running database) is left out, not an error.
    if (['EACCES','EPERM','ELOOP','EBUSY','EIO','UNKNOWN'].includes(error.code)) return {omitted:true};
    throw error;
  } finally { await handle?.close(); }
}

async function git(directory, args, maxBuffer = 8 * 1024 * 1024, timeout = 12000, extraEnv = {}) {
  const env = {...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/iu.test(key))), ...extraEnv};
  const literal = ['ls-tree','ls-files','diff'].includes(args[0]) ? ['--literal-pathspecs'] : [];
  // At low priority (below normal on Windows): reading Git for the panel never slows the user's own programs.
  const running = exec(gitProgram(), ['--no-optional-locks','--no-pager',...literal,'-c','core.fsmonitor=false','-c','protocol.ext.allow=never','-C',directory,...args], {
    env:{...env,LC_ALL:'C',GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1'},
    encoding:'buffer',windowsHide:true,timeout,maxBuffer,
  });
  gentle(running.child);
  const {stdout} = await running;
  return stdout;
}

// git with what it says on stderr too (a push's "remote:" lines, where GitLab gives a new MR's address).
async function gitWithMessages(directory, args, timeout = 90000) {
  const env = {...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/iu.test(key)))};
  const {stdout,stderr} = await exec(gitProgram(), ['--no-optional-locks','--no-pager','-c','core.fsmonitor=false','-c','protocol.ext.allow=never','-C',directory,...args], {
    env:{...env,LC_ALL:'C',GIT_TERMINAL_PROMPT:'0',GIT_NO_LAZY_FETCH:'1'},encoding:'utf8',windowsHide:true,timeout,maxBuffer:4*1024*1024,
  });
  return {stdout,stderr};
}

// How far the current branch is from its upstream (commits only here: ahead; only there: behind, so a Pull is due),
// from the remote branches this PC has; null without an upstream.
async function upstreamGap(repository) {
  try {
    const [ahead,behind] = (await git(repository,['rev-list','--left-right','--count','HEAD...@{upstream}'],4096,8000)).toString().trim().split(/\s+/u).map(Number);
    return Number.isInteger(ahead) && Number.isInteger(behind) ? {ahead,behind} : null;
  } catch { return null; }
}
// The upstream's remote is fetched in the background now and then (at most every 3 minutes per repository), so a
// Pull that is due shows without fetching by hand. It never asks for a password or a login window.
// A few fetches run at a time (a folder of 30 repositories started 30 fetches, each with its own network and login
// helper processes, at once); first: the repository shown goes ahead of those waiting.
const fetchedAt = new Map();
const fetchQueue = [];
const fetchesAtOnce = 3;
let fetchesRunning = 0;
export function freshenUpstream(repository, {every = 180000, onDone = () => {}, first = false} = {}) {
  if (Date.now() - (fetchedAt.get(repository) ?? 0) < every) {
    const waiting = first ? fetchQueue.findIndex(item=>item.repository === repository) : -1;
    if (waiting > 0) fetchQueue.unshift(...fetchQueue.splice(waiting,1));
    return waiting >= 0;
  }
  fetchedAt.set(repository, Date.now());
  fetchQueue[first ? 'unshift' : 'push']({repository,onDone});
  nextFetch();
  return true;
}
function nextFetch() {
  while (fetchesRunning < fetchesAtOnce && fetchQueue.length) {
    const {repository,onDone} = fetchQueue.shift();
    fetchesRunning++;
    void git(repository,['-c','credential.interactive=never','fetch','--quiet','--no-tags','--no-recurse-submodules'],1024*1024,20000,
      {GCM_INTERACTIVE:'never',SSH_ASKPASS_REQUIRE:'never'}).then(()=>true,()=>false)
      .then(done=>{ fetchesRunning--; nextFetch(); onDone(done); });
  }
}

// fn over items, at most `limit` at a time; results in the order of items.
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
    while (next < items.length) { const index = next++; results[index] = await fn(items[index],index); }
  }));
  return results;
}
// Git processes the panel starts side by side for a list of repositories: enough to use the PC, not so many that
// they crowd each other (and the user's programs) out.
const gitReads = Math.max(4, Math.min(8, os.availableParallelism?.() ?? os.cpus().length));

async function currentBranch(repository) {
  try {
    return (await git(repository,['symbolic-ref','--quiet','HEAD'])).toString().trimEnd().slice('refs/heads/'.length);
  } catch (error) {
    if (error.code === 1 && !error.stderr?.length) return null;
    throw error;
  }
}

async function branchInfo(repository) {
  const [branch,remotes,refs] = await Promise.all([
    currentBranch(repository), git(repository,['remote']),
    git(repository,['for-each-ref','--format=%(refname)%00%(objectname)%00%(symref)%00%(upstream:remotename)%00%(upstream:remoteref)','refs/heads/','refs/remotes/']),
  ]);
  const remoteNames = remotes.toString().split(/\r?\n/u).filter(Boolean);
  const byLength = [...remoteNames].sort((a,b)=>b.length-a.length);
  const local = [], remote = [];
  for (const row of refs.toString().trimEnd().split(/\r?\n/u)) {
    const [ref,oid,symbolic,upstream,upstreamRef] = row.split('\0');
    if (!oidPattern.test(oid) || symbolic) continue;
    if (ref.startsWith('refs/heads/')) {
      local.push({name:ref.slice(11),oid,upstream:upstream || null,
        upstreamBranch:upstreamRef?.startsWith('refs/heads/') ? upstreamRef.slice(11) : null});
    } else {
      const name = ref.slice('refs/remotes/'.length);
      const host = byLength.find(item=>name.startsWith(item+'/'));
      if (host) remote.push({name:name.slice(host.length+1),remote:host,oid});
    }
  }
  return {branch,remotes:remoteNames,local,remote,integration:await integrationState(repository)};
}

const gitOperations = ['fetch','pull','push','switch','track','delete-local','delete-remote'];
const reviewActions = ['reviews','review-create','review-kind','review-open','review-changes','review-file'];
const ignoreActions = ['ignore-add'];
const integrationOperations = ['merge','merge-selected','cherry-pick','continue','abort','skip'];
const stashOperations = ['stash-save','stash-apply','stash-pop','stash-drop'];
// Git 이력: going back to a commit (reset), undoing one with a new commit (revert) and a force push.
const historyOperations = ['reset','revert','force-push'];

// Each stash with what makes it recognisable: the name given (or the commit it was made on), the branch it was made
// on and when.
async function stashes(repository) {
  const entries = (await git(repository,['stash','list','--format=%gd%x00%H%x00%gs%x00%ct'])).toString().trimEnd();
  return entries.split(/\r?\n/u).filter(Boolean).map(row=>{
    const [ref,oid,message,time] = row.split('\0');
    // "On main: 이름" (named) or "WIP on main: 1a2b3c 마지막 Commit" (not named).
    const parsed = /^(WIP on|On) ([^:]+): (.*)$/su.exec(message ?? '');
    return {ref,oid,message,branch:parsed?.[2] ?? null,label:parsed ? (parsed[1] === 'On' ? parsed[3] : '') : message,
      base:parsed?.[1] === 'WIP on' ? parsed[3].replace(/^[0-9a-f]{7,40} /u,'') : null,at:Number(time) * 1000 || null};
  });
}
// The files a stash holds (new files too), as status and path.
async function stashFiles(repository, oid) {
  const show = flags => git(repository,['stash','show','--name-status','-z',...flags,oid],1024*1024);
  const output = await show(['--include-untracked']).catch(()=>show([]));
  const parts = output.toString('utf8').split('\0').filter(Boolean);
  const files = [];
  for (let index = 0; index < parts.length;) {
    const status = parts[index++];
    const name = parts[index++];
    if (/^[RC]/u.test(status)) { files.push({status:status[0],path:parts[index++],from:name}); continue; }
    files.push({status:status[0],path:name});
  }
  return files.slice(0,300);
}

async function applyStash(repository,action,input,info) {
  if (info.branch !== input.expectedBranch) throw new Error('현재 브랜치가 변경되었습니다. 브랜치 정보를 다시 확인하세요.');
  if (info.integration) throw new Error('현재 진행 중인 Git 작업을 먼저 마치세요.');
  let args;
  if (action === 'stash-save') {
    const label = typeof input.label === 'string' ? input.label.trim() : '';
    if (label.length > 120 || /[\x00-\x1f]/u.test(label)) throw new Error('보관 이름은 한 줄로 120자까지 입력하세요.');
    args=['stash','push',...(input.untracked === true ? ['--include-untracked'] : []),...(label ? ['-m',label] : [])];
  } else {
    const stash = (await stashes(repository)).find(item=>item.ref === input.ref && item.oid === input.oid);
    if (!stash) throw new Error('Stash 목록이 변경되었습니다. 다시 열어 확인하세요.');
    const operation = action.slice('stash-'.length);
    args=['stash',operation,...(operation !== 'drop' && input.restoreIndex === true ? ['--index'] : []),'--',operation === 'apply' ? stash.oid : stash.ref];
  }
  try {
    const result = (await git(repository,args,2*1024*1024,90000)).toString();
    if (/no local changes to save/iu.test(result)) return '보관할 변경이 없습니다.';
  } catch (error) { throw gitError(error); }
  return {'stash-save':'변경을 Stash에 보관했습니다.','stash-apply':'선택한 Stash를 적용했습니다.',
    'stash-pop':'선택한 Stash를 적용하고 목록에서 제거했습니다.','stash-drop':'선택한 Stash를 삭제했습니다.'}[action];
}

async function integrationState(repository) {
  const states = ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','sequencer/todo'];
  const refs = (await git(repository,['rev-parse','--path-format=absolute',...states.flatMap(name=>['--git-path',name])])).toString().trimEnd().split(/\r?\n/u);
  const exists = async file => lstat(file).then(()=>true,error=>{
    if (error.code === 'ENOENT') return false;
    throw error;
  });
  const [merge,pick,revert,rebase,am,sequence] = await Promise.all(refs.map(exists));
  if (!merge && !pick && !sequence && !revert && !rebase && !am) return null;
  const todo = sequence && !merge && !pick ? await readFile(refs.at(-1),'utf8').catch(()=> '') : '';
  const kind = rebase || am ? 'other' : merge ? 'merge' : pick || /^pick\s/mu.test(todo) ? 'cherry-pick'
    : revert || /^revert\s/mu.test(todo) ? 'revert' : 'other';
  const conflicts = (await git(repository,['diff','--name-only','--diff-filter=U','-z'])).toString().split('\0').filter(Boolean);
  return {kind,conflicts};
}

const findBranch = (info,name,remoteName) => remoteName ? info.remote.find(item=>item.name === name && item.remote === remoteName) : info.local.find(item=>item.name === name);

async function integrationPlan(repository,info,input) {
  const from = findBranch(info,input.name,input.remoteName);
  const head = info.local.find(item=>item.name === info.branch)?.oid;
  if (!from || !head || (input.remoteName == null && input.name === info.branch))
    throw new Error('현재 브랜치와 다른 원본 브랜치를 선택하세요.');
  const log = await git(repository,['log','--reverse','--topo-order','--encoding=UTF-8','--format=%H%x00%P%x00%s',`${head}..${from.oid}`,'--']);
  const commits = log.toString().split(/\r?\n/u).filter(Boolean).map(row=>{
    const [oid,parents,subject] = row.split('\0');
    return {oid,subject,merge:parents.includes(' ')};
  });
  return {id:randomUUID(),head,tip:from.oid,name:from.name,remoteName:input.remoteName,commits};
}

async function integrate(repository,action,input,info,plan) {
  if (info.branch !== input.expectedBranch) throw new Error('현재 브랜치가 변경되었습니다. 브랜치 정보를 다시 확인하세요.');
  let args, message;
  if (['continue','abort','skip'].includes(action)) {
    const state = info.integration;
    if (!state || !['merge','cherry-pick','revert'].includes(state.kind) || (action === 'skip' && state.kind !== 'cherry-pick'))
      throw new Error('진행 중인 Git 작업을 확인하세요.');
    if (action === 'continue' && state.conflicts.length) {
      // A conflicted file the user already edited (no conflict markers left) is registered here, as git add would.
      const unresolved = [];
      for (const name of state.conflicts) {
        const text = await readFile(path.join(repository,name),'utf8').catch(error=>error.code === 'ENOENT' ? '' : null);
        if (text === null || /^(?:<{7}|>{7})(?: |$)/mu.test(text)) unresolved.push(name);
      }
      if (unresolved.length) throw new Error(`충돌 표시(<<<<<<< ======= >>>>>>>)가 남은 파일이 있습니다. 파일을 고친 뒤 Continue를 누르세요.\n${unresolved.join('\n')}`);
      try { await git(repository,['add','-A','--',...state.conflicts]); }
      catch (error) { throw gitError(error); }
    }
    args=['-c','core.editor=true',state.kind,`--${action}`];
    message=action === 'abort' ? 'Git 작업을 취소했습니다.' : 'Git 작업을 이어서 처리했습니다.';
  } else {
    const from = plan && findBranch(info,plan.name,plan.remoteName);
    const head = info.local.find(item=>item.name === info.branch)?.oid;
    if (!plan || plan.id !== input.planId || plan.head !== head || plan.tip !== from?.oid)
      throw new Error('브랜치가 변경되었습니다. Commit 목록을 다시 열어 확인하세요.');
    if (info.integration) throw new Error('현재 진행 중인 Git 작업을 먼저 마치세요.');
    const status = await git(repository,['status','--porcelain=v1','--untracked-files=no']);
    if (status.length) throw new Error('작업 폴더의 변경을 Commit하거나 임시 보관한 뒤 다시 실행하세요.');
    if (action === 'merge') {
      const source = plan.remoteName ? `${plan.remoteName}/${plan.name}` : plan.name;
      args=['merge','--no-edit','--no-overwrite-ignore','-m',`Merge branch '${source}'${info.branch ? ` into ${info.branch}` : ''}`,plan.tip];
      message='브랜치를 병합했습니다.';
    } else {
      if (action === 'merge-selected' && plan.commits.some(commit=>commit.merge))
        throw new Error('병합 Commit이 포함되어 있습니다. 일반 Commit을 Cherry-pick하거나 전체 Merge를 사용하세요.');
      if (!Array.isArray(input.commits) || !input.commits.length || new Set(input.commits).size !== input.commits.length)
        throw new Error('적용할 Commit을 하나 이상 선택하세요.');
      const selected = new Set(input.commits);
      const commits = plan.commits.filter(commit=>!commit.merge && selected.has(commit.oid)).map(commit=>commit.oid);
      if (commits.length !== selected.size || !commits.every(oid=>oidPattern.test(oid)))
        throw new Error('목록에 표시된 일반 Commit을 선택하세요.');
      args=['cherry-pick',...commits];
      message=`선택한 Commit ${commits.length}개를 적용했습니다.`;
    }
  }
  try { await git(repository,args,2*1024*1024,90000); }
  catch (error) {
    const state = await integrationState(repository);
    if (state) return state.conflicts.length ? '충돌이 발생했습니다. 해결 후 Continue를 누르거나 Abort로 취소하세요.' : 'Git 작업이 일시 중지되었습니다. 상태를 확인한 뒤 Continue, Skip 또는 Abort를 사용하세요.';
    throw gitError(error);
  }
  // A Pull's put-aside changes come back when its merge is continued or aborted.
  const overlapped = await settleAutostash(repository);
  return overlapped.length
    ? `${message} Commit하지 않은 변경과 겹친 파일에 충돌 표시가 생겼습니다. 파일을 고쳐 주세요. 원래 변경은 Stash(autostash)에 남아 있습니다.\n${overlapped.join('\n')}`
    : message;
}

// What a Git failure means, in Korean, ahead of Git's own message.
// The more specific reason comes first (an untracked file in the way also says "would be overwritten by merge").
const gitReasons = [
  [/untracked working tree files would be (?:overwritten|removed)/iu,
    '추적하지 않는 파일이 덮어써질 수 있어 중단했습니다. 해당 파일을 옮기거나 Stash(미추적 파일 포함)에 보관한 뒤 다시 실행하세요.'],
  [/would be overwritten by (?:merge|checkout)|Your local changes to the following files/iu,
    '작업 폴더의 변경이 덮어써질 수 있어 중단했습니다. Commit하거나 Stash에 보관한 뒤 다시 실행하세요.'],
  [/cannot pull with rebase|unmerged files|you need to resolve your current index first|not concluded your merge/iu,
    '충돌을 아직 마무리하지 않은 파일이 있습니다. 브랜치 관리에서 Continue나 Abort로 먼저 마치세요.'],
  [/Not possible to fast-forward|divergent branches/iu,
    '이 브랜치와 원격에 서로 다른 Commit이 있어 합치지 못했습니다. 브랜치 관리에서 병합하세요.'],
  [/cannot lock ref|Unable to create '[^']*\.lock'|index\.lock/iu,
    '다른 Git 작업이 이 저장소를 쓰는 중입니다. 잠시 뒤 다시 실행하세요.'],
  [/\[rejected\][^\n]*\((?:non-fast-forward|fetch first)\)|Updates were rejected/iu,
    '원격에 이 브랜치에 없는 Commit이 있어 Push가 거부되었습니다. Pull로 먼저 합친 뒤 다시 Push하세요.'],
  [/Please tell me who you are|unable to auto-detect email address|empty ident name/iu,
    'Commit 작성자 정보가 없습니다. 작성자 이름과 이메일을 입력하면 이 저장소의 Git 설정에 저장하고 다시 실행합니다.'],
  [/Authentication failed|could not read (?:Username|Password)|Permission denied \(publickey|terminal prompts disabled|HTTP Basic: Access denied|returned error: 40[13]/iu,
    '원격 저장소 인증에 실패했습니다. 이 PC의 Git 자격 증명(자격 증명 관리자 또는 SSH 키)을 확인하세요.'],
  [/Host key verification failed/iu, '원격 서버의 SSH 호스트 키가 등록되지 않았습니다. 터미널에서 한 번 접속해 호스트 키를 등록하세요.'],
  [/Could not resolve host|Connection (?:timed out|refused)|unable to access|Failed to connect/iu,
    '원격 저장소에 연결하지 못했습니다. 네트워크와 원격 주소를 확인하세요.'],
  [/not something we can merge|couldn't find remote ref/iu, '원격 브랜치를 찾지 못했습니다. Fetch 후 다시 확인하세요.'],
  [/is not fully merged/iu, '병합되지 않은 Commit이 있는 브랜치라 삭제하지 않았습니다. 필요한 Commit을 병합한 뒤 삭제하세요.'],
  [/already exists/iu, '같은 이름의 브랜치가 이미 있습니다. 다른 이름을 입력하세요.'],
];
function gitError(error) {
  const details=error.stderr?.toString().replace(/[a-z][a-z0-9+.-]*:\/\/[^\s'"<>]+/giu,'[원격 주소]')
    .split(/\r?\n/u).filter(line=>!/^hint:/u.test(line)).join('\n').trim();
  if (error.killed) return new Error('Git 응답 시간이 초과되었습니다. 다시 실행하기 전에 브랜치 상태를 확인하세요.');
  const reason = details && gitReasons.find(([pattern])=>pattern.test(details))?.[1];
  return new Error(details ? `${reason ?? 'Git 작업을 완료하지 못했습니다.'}\n${details.slice(0,900)}` : 'Git 작업에 실패했습니다. 저장소 접근 권한과 Git 설정을 확인하세요.');
}

// The commits of the current branch not on its remote yet (newest first, at most 200): what a Push sends. Without an
// upstream, the commits on no remote branch.
async function unpushedCommits(repository, info) {
  const active = info.local.find(item=>item.name === info.branch);
  if (!active) return {branch:info.branch ?? null,upstream:null,commits:[]};
  const tracked = active.upstream && active.upstreamBranch ? `refs/remotes/${active.upstream}/${active.upstreamBranch}` : null;
  const known = tracked && await git(repository,['rev-parse','--verify','-q',tracked]).then(()=>true,()=>false);
  const range = known ? [`${tracked}..refs/heads/${info.branch}`] : [`refs/heads/${info.branch}`,'--not','--remotes'];
  const out = String(await git(repository,['log','--max-count=200','--format=%H%x1f%s%x1f%an%x1f%at%x1e',...range,'--']));
  const commits = out.split('\x1e').map(row=>row.trim()).filter(Boolean).map(row=>{
    const [oid,subject,author,at] = row.split('\x1f');
    return {oid,subject,author,time:Number(at) * 1000};
  });
  return {branch:info.branch,upstream:known ? `${active.upstream}/${active.upstreamBranch}` : null,commits};
}

async function applyGit(repository, action, input, info) {
  const {branch,remotes,local,remote} = info;
  const {name,remoteName,oid,expectedBranch} = input;
  if (expectedBranch !== branch) throw new Error('현재 브랜치가 변경되었습니다. 브랜치 정보를 다시 확인하세요.');
  if (info.integration && action !== 'fetch') throw new Error('현재 진행 중인 Git 작업을 먼저 마치세요.');
  if (['fetch','push','track','delete-remote'].includes(action) && !remotes.includes(remoteName))
    throw new Error('등록된 원격 저장소를 선택하세요.');
  const active = local.find(item=>item.name === branch);
  const target = local.find(item=>item.name === name);
  const upstream = remote.find(item=>item.remote === remoteName && item.name === name);
  let args, message;
  switch (action) {
    case 'fetch':
      args=['fetch','--no-tags','--no-prune-tags','--no-recurse-submodules','--prune','--',remoteName,`+refs/heads/*:refs/remotes/${remoteName}/*`];
      message=`${remoteName} 브랜치를 가져왔습니다.`;
      break;
    case 'pull': {
      const tracked = active?.upstreamBranch && remotes.includes(active.upstream);
      const host = tracked ? active.upstream : remoteName;
      const source = tracked ? active.upstreamBranch : branch;
      if (!active || name !== source || remoteName !== host || (!tracked && (!upstream || !remotes.includes(host))))
        throw new Error('Pull 대상 브랜치를 새로고침하고 원격 브랜치를 확인하세요.');
      // Fast-forward when possible; when both sides have new commits, a merge commit joins them (conflicts stop for Continue/Abort).
      // Changes not committed yet (Codex edits the work folder all the time) are put aside and back (--autostash), so
      // a Pull does not stop on a file that is also changed here.
      return pullBranch(repository,host,source,active.oid);
    }
    case 'push': {
      if (!active) throw new Error('Commit이 있는 로컬 브랜치로 전환하세요.');
      const destination=active.upstream === remoteName && active.upstreamBranch ? active.upstreamBranch : branch;
      if (name !== destination) throw new Error('Push 대상 브랜치가 변경되었습니다. 정보를 다시 확인하세요.');
      // upTo: Push only up to this commit (it and the older commits not on the remote; the newer ones stay here). Git
      // sends a commit with everything before it, so a pick is always "up to" one.
      if (input.upTo !== undefined) {
        const upTo = String(input.upTo);
        if (!/^[0-9a-f]{40,64}$/u.test(upTo) || !(await unpushedCommits(repository,{...info,remotes})).commits.some(item=>item.oid === upTo))
          throw new Error('Push할 Commit 목록이 바뀌었습니다. 다시 열어 고르세요.');
        if (upTo !== active.oid) {
          try {
            await git(repository,['push','--no-follow-tags','--recurse-submodules=no','--',remoteName,`${upTo}:refs/heads/${destination}`],2*1024*1024,networkTimeout);
            if (!active.upstream) await git(repository,['branch',`--set-upstream-to=${remoteName}/${destination}`,'--',branch]).catch(()=>{});
          } catch (error) { throw gitError(error); }
          return `${remoteName}/${destination}에 ${upTo.slice(0,7)}까지 푸시했습니다. 그 뒤 Commit은 이 PC에만 있습니다.`;
        }
      }
      args=['push','--no-follow-tags','--recurse-submodules=no',...(!active.upstream ? ['--set-upstream'] : []),'--',remoteName,`refs/heads/${branch}:refs/heads/${destination}`];
      message=`${remoteName}/${destination}에 푸시했습니다.`;
      break;
    }
    case 'switch':
      if (!target) throw new Error('전환할 로컬 브랜치를 선택하세요.');
      args=['switch','--no-guess','--no-overwrite-ignore','--',name];
      message=`${name} 브랜치로 전환했습니다.`;
      break;
    case 'track': {
      // The local branch takes the remote branch's name unless the user typed another one.
      const localName = typeof input.localName === 'string' && input.localName.trim() ? input.localName.trim() : name;
      if (!upstream) throw new Error('원격 브랜치가 변경되었습니다. Fetch 후 다시 확인하세요.');
      if (local.some(item=>item.name === localName)) throw new Error(`로컬 브랜치 ${localName}이(가) 이미 있습니다. 다른 이름을 입력하세요.`);
      await validBranchName(repository,localName);
      args=['switch','--no-overwrite-ignore','--track','-c',localName,'--',`refs/remotes/${remoteName}/${name}`];
      message=localName === name ? `${remoteName}/${name} 브랜치를 추적하도록 전환했습니다.`
        : `${remoteName}/${name} 브랜치를 ${localName} 이름으로 체크아웃했습니다.`;
      break;
    }
    case 'delete-local':
      if (!target || target.oid !== oid || target.name === branch)
        throw new Error('현재 브랜치는 삭제할 수 없습니다. 대상이 바뀌었다면 목록을 새로고침하세요.');
      args=['branch','-d','--',name];
      message=`로컬 브랜치를 삭제했습니다. · ${name}`;
      break;
    default:
      throw new Error('Git 작업을 확인하세요.');
    case 'delete-remote':
      if (!upstream || upstream.oid !== oid) throw new Error('삭제 대상이 변경되었습니다. Fetch 후 다시 확인하세요.');
      args=['push','--no-follow-tags','--recurse-submodules=no',`--force-with-lease=refs/heads/${name}:${oid}`,'--delete','--',remoteName,`refs/heads/${name}`];
      message=`원격 브랜치를 삭제했습니다. · ${remoteName}/${name}`;
      break;
  }
  try { await git(repository,args,2*1024*1024,networkTimeout); }
  catch (error) { throw gitError(error); }
  return message;
}

// Fetch, Pull and Push talk to the remote: a large repository on a slow network gets five minutes.
const networkTimeout = 5 * 60 * 1000;

async function pullBranch(repository,host,source,before) {
  try { await git(repository,['pull','--no-rebase','--ff','--autostash','--no-edit','--no-recurse-submodules','--',host,`refs/heads/${source}`],2*1024*1024,networkTimeout); }
  catch (error) {
    const state = await integrationState(repository).catch(()=>null);
    if (state) return state.conflicts.length
      ? `가져온 Commit과 이 브랜치의 Commit이 충돌했습니다. 충돌 파일을 고친 뒤 Continue를 누르거나 Abort로 취소하세요. Commit하지 않은 변경은 Continue·Abort 뒤에 돌아옵니다.\n${state.conflicts.join('\n')}`
      : 'Git 작업이 일시 중지되었습니다. 상태를 확인한 뒤 Continue 또는 Abort를 사용하세요.';
    throw gitError(error);
  }
  const head = (await git(repository,['rev-parse','HEAD'])).toString().trim();
  const parents = head === before ? [] : (await git(repository,['rev-list','--parents','-n','1','HEAD'])).toString().trim().split(/\s+/u).slice(1);
  const done = head === before ? `이미 최신입니다 (${host}/${source}).`
    : parents.length > 1 ? `${host}/${source}의 Commit을 가져와 병합했습니다.`
    : `${host}/${source}에서 Commit ${await countBetween(repository,before,head)}개를 가져왔습니다.`;
  const overlapped = await settleAutostash(repository);
  return overlapped.length
    ? `${done} 다만 Commit하지 않은 변경과 겹친 파일에 충돌 표시(<<<<<<< >>>>>>>)가 생겼습니다. 파일을 고쳐 주세요. 원래 변경은 Stash(autostash)에 남아 있습니다.\n${overlapped.join('\n')}`
    : done;
}
async function countBetween(repository,from,to) {
  try { return Number((await git(repository,['rev-list','--count',`${from}..${to}`])).toString().trim()) || 0; } catch { return 0; }
}
// After the put-aside changes came back with conflicts (no merge going on, files marked unmerged): the index is reset
// to HEAD so the files are ordinary changes with conflict markers to fix, and the stash stays as the original.
async function settleAutostash(repository) {
  if (await integrationState(repository).catch(()=>null)) return [];
  const unmerged = (await git(repository,['diff','--name-only','--diff-filter=U','-z']).catch(()=>Buffer.from(''))).toString().split('\0').filter(Boolean);
  if (unmerged.length) await git(repository,['reset','-q']).catch(()=>{});
  return unmerged;
}

// Git 이력: the current branch's commits, newest first, a page at a time (skip: how many are shown already), each
// marked whether its upstream has it; more: whether older ones follow.
const historyPage = 40;
async function commitHistory(repository,info,skip = 0) {
  const active = info.local.find(item=>item.name === info.branch);
  const head = (await git(repository,['rev-parse','--verify','-q','HEAD']).catch(()=>Buffer.from(''))).toString().trim() || null;
  const upstream = active?.upstream ? `${active.upstream}/${active.upstreamBranch ?? active.name}` : null;
  if (!head) return {branch:info.branch,head,upstream:null,commits:[],more:false,skip};
  let rows = '';
  try { rows = (await git(repository,['log',`--skip=${skip}`,'-n',String(historyPage + 1),'--encoding=UTF-8','--format=%H%x00%h%x00%P%x00%an%x00%at%x00%D%x00%s',head,'--'],2*1024*1024,15000)).toString(); }
  catch { return {branch:info.branch,head,upstream,commits:[],more:false,skip}; }
  let local = null;
  if (active?.upstream) {
    try { local = new Set((await git(repository,['rev-list','-n','5000','@{upstream}..HEAD'],4*1024*1024,8000)).toString().split(/\s+/u).filter(Boolean)); }
    catch { local = null; }
  }
  const lines = rows.split('\n').filter(Boolean);
  const commits = lines.slice(0,historyPage).map(row=>{
    const [oid,short,parents,author,at,refs,subject] = row.split('\0');
    return {oid,short,merge:parents.includes(' '),root:!parents,author,at:Number(at)*1000,subject,
      refs:refs ? refs.split(', ').map(ref=>ref.replace(/^HEAD -> /u,'')).filter(ref=>ref && ref !== 'HEAD') : [],
      pushed:local ? !local.has(oid) : null};
  });
  return {branch:info.branch,head,upstream,commits,more:lines.length > historyPage,skip};
}

// One commit of Git 이력, opened: who wrote and committed it, its whole message and the files it changed (against its
// first parent: what a merge brought in; everything for the first commit) with lines added and removed.
async function commitDetails(repository,commit) {
  const meta = (await git(repository,['log','-1','--encoding=UTF-8','--format=%an%x00%ae%x00%cn%x00%ce%x00%at%x00%ct%x00%B',commit.oid,'--'],1024*1024)).toString('utf8');
  const [author,email,committer,committerEmail,at,committedAt,...body] = meta.split('\0');
  const range = commit.root ? ['--root',commit.oid] : [`${commit.oid}^1`,commit.oid];
  const diff = flags => git(repository,['diff-tree','-r','-M','-z','--no-commit-id',...flags,...range],8*1024*1024,15000).then(buffer=>buffer.toString('utf8').split('\0'));
  const [names,counts] = await Promise.all([diff(['--name-status']),diff(['--numstat'])]);
  const lines = new Map();
  for (let index = 0; index < counts.length;) {
    const head = counts[index++];
    if (!head) continue;
    const [added,deleted,name] = head.split('\t');
    // A rename gives an empty name, then its old and new path.
    const path = name || (index++, counts[index++]);
    lines.set(path,{added:added === '-' ? null : Number(added),deleted:deleted === '-' ? null : Number(deleted)});
  }
  const files = [];
  for (let index = 0; index < names.length;) {
    const status = names[index++];
    if (!status) continue;
    const first = names[index++];
    const entry = /^[RC]/u.test(status) ? {status:status[0],from:first,path:names[index++]} : {status:status[0],path:first};
    const count = lines.get(entry.path);
    files.push({...entry,added:count?.added ?? null,deleted:count?.deleted ?? null,binary:count ? count.added === null : false});
  }
  return {oid:commit.oid,author,email,committer,committerEmail,at:Number(at)*1000,committedAt:Number(committedAt)*1000,
    message:body.join('\0').trim(),merge:commit.merge,total:files.length,files:files.slice(0,500)};
}

async function applyHistory(repository,action,input,info,history) {
  if (input.expectedBranch !== info.branch) throw new Error('현재 브랜치가 변경되었습니다. 새로고침하세요.');
  if (info.integration) throw new Error('현재 진행 중인 Git 작업을 먼저 마치세요.');
  const head = (await git(repository,['rev-parse','--verify','-q','HEAD']).catch(()=>Buffer.from(''))).toString().trim();
  if (!history || history.head !== head || input.expectedHead !== head)
    throw new Error('브랜치에 다른 Commit이 생겼습니다. Git 이력을 다시 확인하세요.');
  const active = info.local.find(item=>item.name === info.branch);
  if (action === 'force-push') {
    if (!active?.upstream || !active.upstreamBranch) throw new Error('원격 브랜치가 연결되어 있지 않습니다. 먼저 Push로 올리세요.');
    const destination = active.upstreamBranch, remoteName = active.upstream;
    const tracked = info.remote.find(item=>item.remote === remoteName && item.name === destination);
    // Only over what this PC last saw of the remote branch: a commit someone else pushed since stops it.
    const lease = tracked ? `--force-with-lease=refs/heads/${destination}:${tracked.oid}` : '--force-with-lease';
    try { await git(repository,['push','--no-follow-tags','--recurse-submodules=no',lease,'--',remoteName,`refs/heads/${info.branch}:refs/heads/${destination}`],2*1024*1024,90000); }
    catch (error) {
      if (/stale info|\(fetch first\)|\[rejected\]/iu.test(String(error.stderr ?? error.message)))
        throw new Error('마지막으로 확인한 뒤 원격에 다른 Commit이 올라와 강제 Push를 멈췄습니다. Pull 또는 Fetch로 확인한 뒤 다시 하세요.');
      throw gitError(error);
    }
    return `원격 ${remoteName}/${destination}을(를) 이 브랜치로 덮어썼습니다 (강제 Push).`;
  }
  const target = history.commits.find(item=>item.oid === input.oid);
  if (!target) throw new Error('Git 이력에서 Commit을 선택하세요.');
  if (action === 'reset') {
    if (target.oid === head) throw new Error('이미 이 Commit에 있습니다.');
    const keep = input.mode !== 'discard';
    const dropped = history.commits.slice(0,history.commits.indexOf(target));
    try { await git(repository,['reset',keep ? '--mixed' : '--hard','-q',target.oid,'--'],1024*1024,60000); }
    catch (error) { throw gitError(error); }
    const pushed = dropped.some(item=>item.pushed);
    return `${target.short} Commit으로 돌아갔습니다. 이후 Commit ${dropped.length}개의 변경은 ${keep ? '작업 폴더에 그대로 남아 있습니다.' : '지웠습니다.'}`
      + (pushed ? ' 원격에는 이미 올라간 Commit이 있어, 원격도 바꾸려면 강제 Push가 필요합니다.' : '');
  }
  // revert: a new commit that undoes the chosen one; the history stays as it is.
  if (target.root) throw new Error('첫 Commit은 되돌릴 수 없습니다. 이 Commit으로 돌아가기를 쓰세요.');
  const tracked = (await git(repository,['status','--porcelain=v1','--untracked-files=no'])).toString().trim();
  if (tracked) throw new Error('Commit하지 않은 변경이 있습니다. Commit하거나 Stash에 보관한 뒤 되돌리세요.');
  try { await git(repository,['-c','core.editor=true','revert','--no-edit',...(target.merge ? ['-m','1'] : []),target.oid],2*1024*1024,60000); }
  catch (error) {
    const state = await integrationState(repository).catch(()=>null);
    if (state) return state.conflicts.length ? '되돌리는 중 충돌이 발생했습니다. 충돌 파일을 고친 뒤 브랜치 관리에서 Continue를 누르거나 Abort로 취소하세요.'
      : '되돌리기가 일시 중지되었습니다. 브랜치 관리에서 Continue 또는 Abort를 사용하세요.';
    throw gitError(error);
  }
  return `${target.short} Commit을 되돌리는 새 Commit을 만들었습니다: ${target.subject.slice(0,80)}`;
}

// A repository without an author asks for one once and keeps it in its own config. False when none is set or given.
async function saveAuthor(repository,input) {
  const setting = key => git(repository,['config','--get',key]).then(buffer=>buffer.toString().trim(),()=> '');
  const [author,address] = await Promise.all([setting('user.name'),setting('user.email')]);
  if (author && address) return true;
  const name = typeof input.authorName === 'string' ? input.authorName.trim() : '';
  const email = typeof input.authorEmail === 'string' ? input.authorEmail.trim() : '';
  if (!name || name.length > 100 || /[\x00-\x1f<>]/u.test(name) || !/^[^\s@<>]+@[^\s@<>]+$/u.test(email) || email.length > 200) return false;
  await git(repository,['config','user.name',name]);
  await git(repository,['config','user.email',email]);
  return true;
}

async function validBranchName(repository,name) {
  if (name.length > 200 || /[\x00-\x20\x7f~^:?*[\\]/u.test(name) || name.startsWith('-'))
    throw new Error('브랜치 이름에는 공백과 ~ ^ : ? * [ \\ 를 쓸 수 없습니다.');
  try { await git(repository,['check-ref-format','--branch',name]); }
  catch { throw new Error(`브랜치 이름으로 쓸 수 없습니다: ${name}`); }
}

async function gitRoot(directory) {
  try {
    const result = await git(directory, ['rev-parse','--show-toplevel']);
    return await realpath(result.toString('utf8').replace(/\r?\n$/u,''));
  } catch (error) {
    if (error.code === 'ENOENT' || /not a git repository/iu.test(error.stderr?.toString() ?? '')) return null;
    throw new Error('Git 저장소를 읽을 수 없습니다. 폴더 접근 권한과 Git 설정을 확인하세요.');
  }
}

// The Git repositories inside a work folder (a folder of several projects, each its own repository), as paths
// relative to it: folders with a .git (folder, or file for a worktree or submodule) up to three levels down,
// without following links or looking into dependency and build folders. At most 30, in name order.
export async function findRepositories(folder, {depth = 3, limit = 30} = {}) {
  const found = [];
  let visited = 0;
  async function scan(relative, level) {
    if (found.length >= limit || visited++ > 3000) return;
    const entries = await readdir(path.join(folder, relative), {withFileTypes:true}).catch(()=>[]);
    const folders = entries.filter(entry=>entry.isDirectory() && !excluded.test(entry.name) && !entry.name.startsWith('.'))
      .sort((a,b)=>a.name.localeCompare(b.name));
    // Whether each subfolder has a .git, looked up together (one after another, a folder of many projects took long).
    const children = folders.map(entry=>relative ? relative + '/' + entry.name : entry.name);
    const markers = await Promise.all(children.map(child=>lstat(path.join(folder, child, '.git')).catch(()=>null)));
    for (const [index,child] of children.entries()) {
      const marker = markers[index];
      if (marker && (marker.isDirectory() || marker.isFile())) { found.push(child); if (found.length >= limit) return; }
      if (level < depth) await scan(child, level + 1);
    }
  }
  await scan('', 1);
  return found;
}

// How many paths `git status` reports as changed in a repository (in scope when given), or null when unreadable.
async function changeCount(repository, scope = '') {
  try {
    const output = await git(repository, ['status','--porcelain=v1','-z','--untracked-files=normal','--',...(scope ? [scope] : [])], 4 * 1024 * 1024, 8000);
    return output.toString('utf8').split('\0').filter(row=>/^.. /u.test(row)).length;
  } catch { return null; }
}

// One repository's switch in the list: branch, number of changes and ahead/behind from one git status (three
// separate Git processes with an older Git).
async function repositorySummary(repository, scope = '') {
  try {
    const output = await git(repository,['status','--porcelain=v2','-z','--branch','--untracked-files=normal','--',...(scope ? [scope] : [])],4 * 1024 * 1024,8000);
    let branch = null, upstream = false, gap = null, changes = 0;
    for (const row of output.toString('utf8').split('\0')) {
      if (row.startsWith('# branch.head ')) { const name = row.slice(14); branch = name === '(detached)' ? null : name; }
      else if (row.startsWith('# branch.upstream ')) upstream = true;
      else if (row.startsWith('# branch.ab ')) { const match = /^# branch\.ab \+(\d+) -(\d+)$/u.exec(row); if (match) gap = {ahead:Number(match[1]),behind:Number(match[2])}; }
      else if (/^[12u?] /u.test(row)) changes++;
    }
    return {branch,changes,upstream:upstream ? gap : null};
  } catch {
    return {branch:await currentBranch(repository).catch(()=>null),changes:await changeCount(repository,scope),upstream:await upstreamGap(repository)};
  }
}

// A stamp of a repository's Git records that change with every Commit, checkout, reset, Pull, Stash, staged change and
// a Fetch that moved the current branch's upstream (also made outside the app), read without starting Git; null when
// there is none to read. Only the upstream's own ref is looked at: every fetch rewrites FETCH_HEAD and touches the
// refs/remotes folders, also when nothing came.
async function gitStamp(root) {
  let directory = path.join(root,'.git');
  const info = await lstat(directory).catch(()=>null);
  if (!info) return null;
  if (info.isFile()) {
    const pointer = /^gitdir:\s*(.+)$/mu.exec(await readFile(directory,'utf8').catch(()=>''));
    if (!pointer) return null;
    directory = path.resolve(root, pointer[1].trim());
  }
  // A worktree keeps its HEAD, index and reflog; the config and the refs are in the common folder.
  const common = await readFile(path.join(directory,'commondir'),'utf8').then(text=>path.resolve(directory,text.trim()),()=>directory);
  const [head,config] = await Promise.all([readFile(path.join(directory,'HEAD'),'utf8').catch(()=>''),readFile(path.join(common,'config'),'utf8').catch(()=>'')]);
  const branch = /^ref: refs\/heads\/(.+)$/mu.exec(head)?.[1];
  let upstream = null;
  if (branch) {
    const section = config.split(/^\s*\[/mu).find(part=>part.startsWith(`branch "${branch}"]`)) ?? '';
    const remote = /^\s*remote\s*=\s*(.+?)\s*$/mu.exec(section)?.[1], merge = /^\s*merge\s*=\s*refs\/heads\/(.+?)\s*$/mu.exec(section)?.[1];
    if (remote && merge && !/(?:^|\/)\.\.(?:\/|$)/u.test(remote + '/' + merge)) upstream = path.join(common,'refs','remotes',...remote.split('/'),...merge.split('/'));
  }
  const of = file => file ? stat(file).then(item=>`${item.mtimeMs}:${item.size}`,()=>'-') : '-';
  const parts = await Promise.all([path.join(directory,'index'),path.join(directory,'logs','HEAD'),path.join(common,'packed-refs'),
    path.join(common,'logs','refs','stash'),path.join(common,'config'),upstream].map(of));
  return [head.trim(),...parts].join('|');
}

async function gitHead(repository) {
  try { return (await git(repository,['rev-parse','--verify','HEAD'])).toString().trim(); }
  catch (error) {
    if (/needed a single revision/iu.test(error.stderr?.toString() ?? '')) return undefined;
    throw error;
  }
}

// The files to compare, from one `git status` (porcelain v2): the changed ones with their HEAD object, the untracked
// ones, and with them the branch, ahead/behind and the number of stashes, so one Git process does what about eight
// did. An older Git without --show-stash is asked again without it; one that cannot do this at all goes the long way
// (gitFilesByListing), as before.
async function gitFiles(directory, repository) {
  const relative = path.relative(repository,directory).split(path.sep).join('/');
  const scope = relative ? [relative] : [];
  const ask = extra => git(repository,['status','--porcelain=v2','-z','--branch',...extra,'--no-renames','--untracked-files=all','--',...scope],64*1024*1024,60000);
  let output, stashCount = null;
  try { output = await ask(['--show-stash']); }
  catch {
    try { output = await ask([]); }
    catch { return gitFilesByListing(directory,repository); }
  }
  const prefix = relative ? relative + '/' : '';
  const baseline = new Map(), names = new Set(), candidates = new Set(), normalize = new Set();
  let head, branch = null, upstream = false, ahead = null, behind = null;
  const add = full => {
    if (!full.startsWith(prefix)) return null;
    const name = full.slice(prefix.length);
    if (!safeName(name)) return null;
    names.add(name);
    return name;
  };
  // A field list ends with the path, which may hold spaces: the first `count` fields, then the rest.
  const fields = (row, count) => { const parts = row.split(' '); return [...parts.slice(0,count),parts.slice(count).join(' ')]; };
  for (const row of output.toString('utf8').split('\0')) {
    if (row.startsWith('# branch.oid ')) { const oid = row.slice(13); head = oidPattern.test(oid) ? oid : undefined; }
    else if (row.startsWith('# branch.head ')) { const name = row.slice(14); branch = name === '(detached)' ? null : name; }
    else if (row.startsWith('# branch.upstream ')) upstream = true;
    else if (row.startsWith('# branch.ab ')) { const match = /^# branch\.ab \+(\d+) -(\d+)$/u.exec(row); if (match) { ahead = Number(match[1]); behind = Number(match[2]); } }
    else if (row.startsWith('# stash ')) stashCount = Number(row.slice(8)) || 0;
    else if (row.startsWith('1 ')) {
      // 1 XY sub mH mI mW hH hI path
      const [, , , modeHead, , , oidHead, , full] = fields(row,8);
      const name = add(full);
      if (!name) continue;
      candidates.add(name);
      if (/^100644$|^100755$/u.test(modeHead) && oidPattern.test(oidHead) && !/^0+$/u.test(oidHead)) baseline.set(name,oidHead);
    } else if (row.startsWith('u ')) {
      // u XY sub m1 m2 m3 mW h1 h2 h3 path: HEAD's side is stage 2 (ours).
      const [, , , , modeOurs, , , , oidOurs, , full] = fields(row,10);
      const name = add(full);
      if (!name) continue;
      candidates.add(name);
      if (/^100644$|^100755$/u.test(modeOurs) && oidPattern.test(oidOurs) && !/^0+$/u.test(oidOurs)) baseline.set(name,oidOurs);
    } else if (row.startsWith('? ')) add(row.slice(2));
  }
  // Line endings (CRLF in the folder, LF in Git) only matter for committed files that changed: only those are asked
  // about (git ls-files --eol reads each file it names).
  const committedChanges = [...candidates].filter(name=>baseline.has(name));
  if (committedChanges.length) {
    const autoCrlf = await git(repository,['config','--get','core.autocrlf']).then(buffer=>buffer.toString().trim()).catch(error=>{
      if (error.code === 1 && !error.stderr?.length) return '';
      throw error;
    });
    for (let start = 0; start < committedChanges.length; start += 200)
      lineEndingsOf(await git(repository,['ls-files','-c','--eol','-z','--',...committedChanges.slice(start,start + 200).map(name=>prefix + name)],32*1024*1024,60000),prefix,autoCrlf,normalize);
  }
  for (const name of await ignoredLogs(repository, scope)) add(name);
  return {names:[...names],baseline,normalize,head,candidates,branch,
    upstream:upstream && ahead !== null ? {ahead,behind} : null,stashCount,fast:true};
}
function lineEndingsOf(output, prefix, autoCrlf, normalize) {
  for (const row of output.toString('utf8').split('\0')) {
    const separator = row.indexOf('\t');
    if (separator < 0) continue;
    const full = row.slice(separator+1);
    if (!full.startsWith(prefix)) continue;
    const attributes = row.slice(0,separator).trimEnd();
    if (/^i\/lf\s+w\/crlf\s+attr\//u.test(attributes) && !attributes.includes('attr/-text') &&
        (/attr\/(?:text|eol=)/u.test(attributes) || /^(true|input)$/i.test(autoCrlf))) normalize.add(full.slice(prefix.length));
  }
}

// The long way (a Git too old for the above): every list of Git read separately.
async function gitFilesByListing(directory, repository) {
  const relative = path.relative(repository,directory).split(path.sep).join('/');
  const scope = relative ? [relative] : [];
  const head = await gitHead(repository);
  const committed = head && oidPattern.test(head);
  const [tracked,index,untracked,autoCrlf,differ] = await Promise.all([
    committed ? git(repository,['ls-tree','-rz',head,'--',...scope]) : Buffer.alloc(0),
    git(repository,['ls-files','-c','-z','--',...scope]),
    git(repository,['ls-files','-o','--exclude-standard','-z','--',...scope]),
    git(repository,['config','--get','core.autocrlf']).then(buffer=>buffer.toString().trim()).catch(error=>{
      if (error.code === 1 && !error.stderr?.length) return '';
      throw error;
    }),
    // The tracked files Git sees as different from HEAD (quick: Git's stat cache). Only these are read and compared;
    // the others are unchanged. Without it (an error) every tracked file is compared, as before.
    committed ? git(repository,['diff','--name-only','--no-renames','-z','HEAD','--',...scope],32*1024*1024,60000).catch(()=>null) : null,
  ]);
  const prefix = relative ? relative + '/' : '';
  const baseline = new Map();
  const names = new Set();
  const normalize = new Set();
  const add = full => {
    if (!full.startsWith(prefix)) return null;
    const name = full.slice(prefix.length);
    if (!safeName(name)) return null;
    names.add(name);
    return name;
  };
  for (const row of tracked.toString('utf8').split('\0')) {
    const match = /^(100644|100755) blob ([a-f0-9]+)\t([\s\S]+)$/u.exec(row);
    if (!match || !oidPattern.test(match[2])) continue;
    const name = add(match[3]);
    if (name) baseline.set(name,match[2]);
  }
  for (const full of index.toString('utf8').split('\0')) if (full) add(full);
  const candidates = differ ? new Set(differ.toString('utf8').split('\0').filter(full=>full.startsWith(prefix)).map(full=>full.slice(prefix.length)).filter(Boolean)) : null;
  // Line endings (CRLF in the folder, LF in Git) of the files compared: git ls-files --eol reads each file, so only
  // the candidates are asked about (all of them without the candidates).
  const lineEndings = async paths => {
    const output = await git(repository,['ls-files','-c','--eol','-z','--',...paths],32*1024*1024,60000);
    for (const row of output.toString('utf8').split('\0')) {
      const separator = row.indexOf('\t');
      if (separator < 0) continue;
      const full = row.slice(separator+1);
      if (!full.startsWith(prefix)) continue;
      const attributes = row.slice(0,separator).trimEnd();
      if (/^i\/lf\s+w\/crlf\s+attr\//u.test(attributes) && !attributes.includes('attr/-text') &&
          (/attr\/(?:text|eol=)/u.test(attributes) || /^(true|input)$/i.test(autoCrlf))) normalize.add(full.slice(prefix.length));
    }
  };
  if (!candidates) await lineEndings(scope);
  else { const list = [...candidates]; for (let start = 0; start < list.length; start += 200) await lineEndings(list.slice(start,start + 200).map(name=>prefix + name)); }
  for (const name of untracked.toString('utf8').split('\0')) add(name);
  for (const name of await ignoredLogs(repository, scope)) add(name);
  return {names:[...names],baseline,normalize,head,candidates};
}

const walkSkipped = new Set(['.git','node_modules','.venv','venv','__pycache__','.pytest_cache','.gradle','.next','.nuxt']);
const unreadable = new Set(['EPERM','EACCES','EBUSY','ELOOP','ENOENT','ENOTDIR','EIO','UNKNOWN','EINVAL']);
async function walk(root) {
  const names = [];
  let visited = 0;
  let limited = false;
  async function scan(relative) {
    const directory = path.join(root,relative);
    // A folder that cannot be read (Windows: access denied, a junction, a cloud placeholder; a link loop) is passed
    // over instead of failing the whole folder — the work folder itself must be readable.
    let entries;
    try {
      if (await realpath(directory) !== directory) return;
      entries = await readdir(directory,{withFileTypes:true});
    } catch (error) {
      if (!relative || !unreadable.has(error.code)) throw error;
      limited = true;
      return;
    }
    entries.sort((a,b)=>a.name.localeCompare(b.name));
    for (const entry of entries) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      if (!safeName(name)) continue;
      // Git's own records and installed dependencies are never work to compare (and are most of a folder's files).
      if (entry.isDirectory() && walkSkipped.has(entry.name)) continue;
      if (++visited > maxEntries) { limited = true; return; }
      if (entry.isDirectory()) await scan(name);
      if (entry.isFile()) names.push(name);
      if (limited) return;
    }
  }
  await scan('').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    limited = true;
  });
  return {names,limited};
}

// What the work folder holds, for an answer about it: relative file paths (build output, dependencies and Git
// internals left out), at most 400, folders first by depth.
const skippedFolders = new Set(['.git','node_modules','dist','build','out','target','.next','.nuxt','coverage','.venv','venv',
  '__pycache__','.pytest_cache','.idea','.vscode','.gradle','bin','obj','.cache','playwright-report','test-results']);
async function overview(root) {
  const files = [];
  let total = 0;
  const queue = [''];
  while (queue.length && total < maxEntries) {
    const relative = queue.shift();
    const entries = await readdir(path.join(root,relative),{withFileTypes:true}).catch(()=>[]);
    entries.sort((a,b)=>a.name.localeCompare(b.name));
    for (const entry of entries) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) { if (!skippedFolders.has(entry.name) && safeName(name)) queue.push(name); continue; }
      if (!entry.isFile() || !safeName(name)) continue;
      total++;
      if (files.length < 400) files.push(name);
    }
  }
  return {files,total};
}

// Files and folders of the work folder for @ in the command prompt (a tag the request then points Codex to): the
// folder is walked once (build output, dependencies and Git internals left out, at most 10,000 entries) and kept for
// 20 seconds, so each typed letter is answered from memory.
const pathIndexes = new Map();
async function pathIndex(root) {
  const kept = pathIndexes.get(root);
  if (kept && Date.now() - kept.at < 20000) return kept.entries;
  const entries = [];
  const queue = [''];
  while (queue.length && entries.length < maxEntries) {
    const relative = queue.shift();
    const list = await readdir(path.join(root,relative),{withFileTypes:true}).catch(()=>[]);
    list.sort((a,b)=>a.name.localeCompare(b.name));
    for (const entry of list) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      if (!safeName(name)) continue;
      if (entry.isDirectory()) { if (skippedFolders.has(entry.name)) continue; entries.push({path:name,kind:'folder'}); queue.push(name); }
      else if (entry.isFile()) entries.push({path:name,kind:'file'});
      if (entries.length >= maxEntries) break;
    }
  }
  pathIndexes.delete(root);
  pathIndexes.set(root,{at:Date.now(),entries});
  if (pathIndexes.size > 8) pathIndexes.delete(pathIndexes.keys().next().value);
  return entries;
}
// The best matches for what was typed after @: the name itself, then names starting with it, holding it, then paths
// holding it (shorter first). Nothing typed: the top of the folder.
export function matchPaths(entries, query, limit = 30) {
  const typed = String(query ?? '').normalize('NFKC').toLowerCase().replaceAll('\\','/').replace(/^\.?\/+/u,'').trim();
  const scored = [];
  for (const entry of entries) {
    const lower = entry.path.normalize('NFKC').toLowerCase();
    const base = lower.slice(lower.lastIndexOf('/')+1);
    const score = !typed ? entry.path.split('/').length * 2 + Number(entry.kind === 'file')
      : base === typed ? 0 : base.startsWith(typed) ? 1 : base.includes(typed) ? 2 : lower.includes(typed) ? 3 : -1;
    if (score >= 0) scored.push([score,entry]);
  }
  scored.sort((a,b)=>a[0]-b[0] || (typed ? a[1].path.length-b[1].path.length : 0) || a[1].path.localeCompare(b[1].path));
  return scored.slice(0,limit).map(([,entry])=>entry);
}

// Reads files several at a time (one after another, a folder of thousands took seconds — longer still on Windows,
// where each file opened is scanned); results come back in the order of names.
const reading = 16;
async function readAll(root, names) {
  const files = new Array(names.length);
  let next = 0;
  await Promise.all(Array.from({length:Math.min(reading,names.length)},async()=>{
    while (next < names.length) { const index = next++; files[index] = await localFile(root,names[index]); }
  }));
  return files;
}

async function snapshot(root) {
  const {names,limited} = await walk(root);
  const read = await readAll(root,names);
  const entries = [];
  let bytes = 0;
  let omitted = Number(limited);
  for (const [index,name] of names.entries()) {
    const file = read[index];
    if (!file) continue;
    if (file.omitted || bytes + file.length > maxSnapshot) { entries.push([name,null]); omitted++; continue; }
    bytes += file.length;
    entries.push([name,{hash:createHash('sha256').update(file).digest('hex'),text:text(file)}]);
  }
  return {entries,omitted,limited};
}

function gitHash(file, oid) {
  return createHash(oid.length === 64 ? 'sha256' : 'sha1').update(`blob ${file.length}\0`).update(file).digest('hex');
}

const fingerprint = change => createHash('sha256').update(JSON.stringify(change)).digest('hex');

function restoreBlock(change,block) {
  if (block.whole) return change.before;
  const tokens = value => value.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const before = tokens(change.before);
  const current = tokens(change.after);
  const eol = /\r\n/u.test(change.after) && !/(^|[^\r])\n/u.test(change.after) ? '\r\n' : '\n';
  const original = before.slice(block.oldStart,block.oldStart+block.oldCount).map(line=>
    eol === '\r\n' ? line.replace(/\r?\n$/u,'\r\n') : line);
  current.splice(block.newStart,block.newCount,...original);
  for (let index=0; index<current.length-1; index++) if (!current[index].endsWith('\n')) current[index] += eol;
  if (block.oldStart + block.oldCount === before.length && block.newStart + original.length === current.length &&
      current.length && !change.before.endsWith('\n')) current[current.length-1] = current.at(-1).replace(/\r?\n$/u,'');
  return current.join('');
}

function parsePatch(diff) {
  const parts = diff.split(/(?=^@@ -)/mu);
  const header = parts.shift();
  const hunks = parts.map(patch=>{
    const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u.exec(patch);
    if (!match) return null;
    const oldCount = Number(match[2] ?? 1), newCount = Number(match[4] ?? 1);
    return {patch,oldCount,newCount,oldStart:Number(match[1])-Number(oldCount>0),newStart:Number(match[3])-Number(newCount>0)};
  }).filter(Boolean);
  return {header,hunks};
}

const sha256 = buffer => createHash('sha256').update(buffer).digest('hex');

// Reading and saving one file of the session's work folder for the command prompt (explicit 파일 추가/변경/삭제
// and files the model proposed). The folder is the one chosen in Git 및 파일 변경점 on this PC.
async function readWorkFile(root, name) {
  if (!safeName(name) || name.length > 360) throw new Error('작업 폴더 안의 상대 경로를 확인하세요.');
  const buffer = await localFile(root, name);
  if (buffer === null) return {name, exists:false, hash:null, content:''};
  if (buffer.omitted) throw new Error('이 파일은 크기나 형식 때문에 읽을 수 없습니다.');
  const content = text(buffer);
  if (content === null) throw new Error('텍스트 파일만 저장할 수 있습니다.');
  return {name, exists:true, hash:sha256(buffer), content};
}

async function writeWorkFile(root, name, {content, expected}) {
  const current = await readWorkFile(root, name);
  if (expected !== undefined && expected !== current.hash) throw new Error('확인한 뒤 파일이 바뀌었습니다. 다시 확인하고 저장하세요.');
  if (content === null) {
    if (!current.exists) throw new Error('삭제할 파일이 없습니다.');
    await unlink(path.join(root, ...name.split('/')));
    return {name, kind:'remove', before:current.hash, after:null};
  }
  if (typeof content !== 'string' || Buffer.byteLength(content) > maxFile) throw new Error('저장할 내용은 512KB 이하 텍스트여야 합니다.');
  const parts = name.split('/');
  let parent = root;
  for (const part of parts.slice(0, -1)) {
    parent = path.join(parent, part);
    await mkdir(parent).catch(error => { if (error.code !== 'EEXIST') throw error; });
    const info = await lstat(parent);
    if (!info.isDirectory() || await realpath(parent) !== parent) throw new Error('작업 폴더 밖이나 링크된 폴더에는 저장할 수 없습니다.');
  }
  const target = path.join(parent, parts.at(-1));
  const temporary = `${target}.${randomUUID()}.snc-tmp`;
  try {
    await writeFile(temporary, content, {flag:'wx'});
    await rename(temporary, target);
  } finally { await unlink(temporary).catch(()=>{}); }
  return {name, kind:current.exists ? 'replace' : 'create', before:current.hash, after:sha256(Buffer.from(content))};
}

// For tests: the quick path (one git status) and the long way must find the same files.
export const gitReaders = {gitFiles, gitFilesByListing};

// pickPaths(kind, near): the system dialog for file or folder tags (kind 'file'|'folder'), opening near the work folder.
export function createFileChanges(store, pickFolder, {account = () => '', reviews: reviewOptions = {}, openExternal = null, pickPaths = null} = {}) {
  // Pull requests (GitHub) and merge requests (GitLab): review-requests.mjs.
  const reviews = createReviewRequests({store, ...reviewOptions});
  let selectedFolder, selectedRepository, selectedRepo, restored = false;
  // What the panel last listed, per session ('' without one): the files with their Git or session basis, checked by
  // version before a file is opened or Git is changed. A list started later replaces it; one that ends later than a
  // newer one does not.
  const views = new Map();
  const listing = new Map();
  const changeLog = [];
  let changeCount = 0;
  const viewOf = id => views.get(id ?? '');
  function keepView(id, view) {
    views.delete(id ?? '');
    views.set(id ?? '', view);
    if (views.size > 16) views.delete(views.keys().next().value);
  }
  // A change made through the panel (Commit, Pull, a file put back …) makes every list of that folder out of date.
  function forget(target) {
    for (const [key,view] of views) if (inside(view.folder,target) || inside(target,view.folder)) views.delete(key);
  }
  let activeAccount;
  const statePath = id => path.join(store,`${createHash('sha256').update(activeAccount).digest('hex')}-${id}.json`);

  async function load(id) {
    if (!id) return null;
    try { return JSON.parse(await readFile(statePath(id),'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }

  // A folder chosen for a session is saved at once; a folder outside Git gets its comparison basis (every file as it
  // is now) made in the background, so choosing never waits for a big folder to be read.
  const baselines = new Map();
  async function save(id, folder) {
    const repository = await gitRoot(folder);
    const state = await writeState(id,{folder,repository,baseline:null,started:Date.now()});
    if (!repository) baselineFor(id, folder);
    return state;
  }
  function baselineFor(id, folder) {
    if (baselines.has(id)) return baselines.get(id);
    const making = (async () => {
      const baseline = await snapshot(folder).catch(()=>({entries:[],omitted:0,limited:true}));
      const now = await load(id).catch(()=>null);
      // Kept only while the session still has this folder (another one may have been chosen meanwhile).
      if (now?.folder === folder && !now.baseline) await writeState(id,{...now,baseline});
    })().finally(()=>{ if (baselines.get(id) === making) baselines.delete(id); });
    baselines.set(id, making);
    return making;
  }
  // The basis of a folder outside Git, waited for only where it is needed (comparing the whole folder).
  async function withBaseline(id, state) {
    if (!id || state.repository || state.baseline) return state;
    await baselineFor(id, state.folder);
    return (await load(id)) ?? state;
  }
  async function writeState(id, state) {
    await mkdir(store,{recursive:true,mode:0o700});
    const target = statePath(id);
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary,JSON.stringify(state),{flag:'wx',mode:0o600});
      await rename(temporary,target);
    } finally { await unlink(temporary).catch(()=>{}); }
    return state;
  }

  // The last work folder chosen on this PC is kept, so a new session (also after the app restarts) starts in it
  // instead of having no folder; it is used only while the folder still exists at the same place.
  const lastFolder = 'last-folder';
  // The folders chosen last on this PC, newest first (at most 10): a new session starts in the newest that still exists,
  // so a folder deleted or moved since does not leave the prompt with none.
  async function remember(folder) {
    await mkdir(store,{recursive:true,mode:0o700});
    const before = await load(lastFolder).catch(()=>null);
    const recent = [folder, ...(Array.isArray(before?.recent) ? before.recent : before?.folder ? [before.folder] : [])]
      .filter((item,index,list)=>typeof item === 'string' && list.indexOf(item) === index).slice(0,10);
    const target = statePath(lastFolder), temporary = `${target}.${randomUUID()}.tmp`;
    try { await writeFile(temporary,JSON.stringify({folder,recent}),{flag:'wx',mode:0o600}); await rename(temporary,target); }
    finally { await unlink(temporary).catch(()=>{}); }
  }
  async function restore() {
    restored = true;
    const last = await load(lastFolder).catch(()=>null);
    if (selectedFolder || !last) return;
    const candidates = [last.folder, ...(Array.isArray(last.recent) ? last.recent : [])].filter((item,index,list)=>typeof item === 'string' && list.indexOf(item) === index);
    for (const folder of candidates) {
      // The same folder written another way (Windows: letter case, a mapped drive) is still the one chosen.
      const actual = await realpath(folder).catch(()=>null);
      if (!actual || (actual !== folder && !await sameDirectory(actual,folder))) continue;
      selectedFolder = folder;
      selectedRepository = await gitRoot(folder).catch(()=>null);
      return;
    }
  }

  // A work folder holding several Git repositories (a folder of projects, each its own repository): they are listed
  // with their branch and number of changes, and the one chosen (state.repo; '' is the folder itself) is shown with
  // its own Git status, branches and commits. Without nested repositories the folder is shown as before.
  // A work folder of several repositories, as the panel opens it (later): only the repository shown is read (the one
  // last chosen for the session, else the folder's own repository, else the first); the others' switches show what was
  // read when they were shown before, and nothing is fetched for them. What was read is kept with a stamp of the
  // repository's Git records (HEAD, index, refs, reflog, FETCH_HEAD): a Commit, checkout, Pull, Fetch, Stash or staged
  // change made since, also outside the app, drops it (an edit not yet staged does not change these records; 새로고침
  // reads every repository again: 'repositories'). Without later (other callers) every repository is read and the first
  // one with changes is shown, as before.
  const summaries = new Map();
  const summaryKey = option => `${option.root}\0${option.scope}`;
  function repositoryOptions(id, state, nested) {
    const own = state.repository ? path.relative(state.repository, state.folder).split(path.sep).join('/') : '';
    return [...nested.map(relative=>({path:relative, root:path.join(state.folder, ...relative.split('/')), scope:''})),
      ...(state.repository ? [{path:'', root:state.repository, scope:own}] : state.baseline || baselines.has(id) ? [{path:'', root:null}] : [])];
  }
  async function readSummary(option, fetch) {
    const stamp = await gitStamp(option.root);
    if (fetch) freshenUpstream(option.root);
    const summary = await repositorySummary(option.root, option.scope);
    summaries.delete(summaryKey(option));
    summaries.set(summaryKey(option), {stamp, summary});
    if (summaries.size > 300) summaries.delete(summaries.keys().next().value);
    return summary;
  }
  async function keptSummary(option) {
    const kept = summaries.get(summaryKey(option));
    return kept?.stamp && kept.stamp === await gitStamp(option.root) ? kept.summary : null;
  }
  const switchOf = (state, option, summary) => ({path:option.path,name:option.path || path.basename(state.folder) + (option.root ? '' : ' (폴더 전체)'),
    git:Boolean(option.root),read:Boolean(summary),branch:summary?.branch ?? null,changes:summary ? summary.changes : null,upstream:summary?.upstream ?? null});
  // Each repository's switch: read now (a few git status at a time; fetch: with the background fetch, as before), or
  // as read last when still valid.
  const describe = (state, options, {fresh, fetch = false}) => mapLimit(options, gitReads, async option=>
    switchOf(state, option, !option.root ? null : fresh ? await readSummary(option, fetch) : await keptSummary(option)));
  // Until one is chosen: the folder's own repository, else (later) the first, else the first repository with changes.
  const selectedOf = (repositories, chosen, state, later) => repositories.some(item=>item.path === chosen) ? chosen
    : state.repository ? '' : later ? repositories[0].path : (repositories.find(item=>item.git && item.changes)?.path ?? repositories[0].path);

  async function list(id, state, {later = false, nested: found} = {}) {
    if (!state?.folder) return listView(id, null);
    // No Git on this PC (not installed, or not where the app can find it): the folder is compared as a plain folder
    // — from now on, against what it holds now — and the panel says why, instead of failing with "spawn git ENOENT".
    if (!hasGit()) {
      // A folder not given to a session yet is compared once the session starts (as with Git).
      if (!id) return {...await listView(id, null), gitMissing:true};
      if (state.repository) {
        state = {...state, repository: null};
        await writeState(id,state).catch(()=>{});
      }
      state = await withBaseline(id, state);
      return {...await listView(id, state), gitMissing:true};
    }
    const nested = found ?? await findRepositories(state.folder);
    if (!nested.length) {
      state = await withBaseline(id, state);
      return state.repository || state.baseline ? listView(id, state) : listView(id, null);
    }
    const options = repositoryOptions(id, state, nested);
    const chosen = id ? state.repo : selectedRepo;
    const fresh = later ? null : await describe(state, options, {fresh:true, fetch:true});
    const selected = selectedOf(fresh ?? options, chosen, state, later);
    const view = selected ? {folder:path.join(state.folder, ...selected.split('/')), baseline:null} : await withBaseline(id, state);
    if (selected) view.repository = await realpath(view.folder);
    if (!later) return {...await listView(id, view), folder:state.folder, shown:view.folder, repositories:fresh, repository:selected};
    // The repository shown is read (its files, and its switch), the others' switches come from what was kept.
    const shownOption = options.find(option=>option.path === selected);
    const [result, others, own] = await Promise.all([listView(id, view), describe(state, options.filter(option=>option !== shownOption), {fresh:false}),
      shownOption.root ? readSummary(shownOption, false) : null]);
    const repositories = options.map(option=>option === shownOption ? switchOf(state, option, own) : others.shift());
    return {...result, folder:state.folder, shown:view.folder, repositories, repository:selected};
  }

  // 새로고침 in the panel: every repository's switch read again (no fetch for the repositories not shown).
  async function repositoryList(id, state) {
    if (!state?.folder || !hasGit()) return {folder:state?.folder ?? null, repositories:[], repository:null};
    const nested = await findRepositories(state.folder);
    if (!nested.length) return {folder:state.folder, repositories:[], repository:null};
    const repositories = await describe(state, repositoryOptions(id, state, nested), {fresh:true});
    return {folder:state.folder, repositories, repository:selectedOf(repositories, id ? state.repo : selectedRepo, state, true)};
  }

  async function listView(id, state) {
    const key = id ?? '', turn = (listing.get(key) ?? 0) + 1, since = changeCount;
    listing.set(key, turn);
    views.delete(key);
    if (!state) return {folder:id ? null : selectedFolder ?? null,basis:null,files:[]};
    const {folder,repository,baseline} = state;
    const actual = await realpath(folder).catch(()=>null);
    if (!actual) throw new Error(`작업 폴더를 찾을 수 없습니다(지워졌거나 옮겨졌습니다): ${folder}\n폴더 버튼으로 작업 폴더를 다시 선택하세요.`);
    if (actual !== folder && !(await sameDirectory(actual,folder))) throw new Error('작업 폴더의 위치가 변경되었습니다. 작업 폴더를 다시 선택하세요.');
    // In Git, one status gives the files, the branch, ahead/behind and the stash count (source.fast).
    const source = repository ? await gitFiles(folder,repository) : await walk(folder);
    const branch = repository ? (source.fast ? source.branch : await currentBranch(repository)) : null;
    const previous = repository ? source.baseline : new Map(baseline.entries);
    const names = new Set([...source.names,...previous.keys()]);
    const files = new Map();
    let omitted = repository ? 0 : baseline.omitted + Number(source.limited);
    let visited = 0;
    // The files the loop below compares are read ahead, several at a time (in order of the loop).
    const ahead = new Map(), queue = [];
    for (const name of names) {
      if (queue.length >= maxEntries) break;
      if (repository && source.candidates && previous.get(name) !== undefined && !source.candidates.has(name)) continue;
      if (safeName(name) && !isLog(name) && previous.get(name) !== null) queue.push(name);
    }
    let started = 0;
    const startNext = () => {
      if (started >= queue.length) return;
      const name = queue[started++];
      ahead.set(name, localFile(folder,name).catch(error=>({error})).finally(startNext));
    };
    for (let i = 0; i < reading; i++) startNext();
    const readAhead = async name => {
      const value = await (ahead.get(name) ?? localFile(folder,name));
      if (value?.error) throw value.error;
      return value;
    };
    // An incomplete directory walk cannot prove that a missing path is new.
    for (const name of names) {
      const old = previous.get(name);
      // A committed file Git sees unchanged against HEAD is not read again (nor counted toward the limit).
      if (repository && source.candidates && old !== undefined && !source.candidates.has(name)) continue;
      if (++visited > maxEntries) { omitted++; break; }
      if (!safeName(name)) continue;
      if (isLog(name)) {
        const info = await lstat(path.join(folder,...name.split('/'))).catch(()=>null);
        if (info && !info.isFile()) continue;
        if (info?.size > maxFile) {
          let changed = old === undefined;
          if (!changed && repository) changed = Number((await git(repository,['cat-file','-s',old],1024).catch(()=>'')).toString()) !== info.size;
          else if (!changed) changed = !state.started || info.mtimeMs > state.started || (old && old.hash !== undefined);
          if (changed) files.set(name,{old,kind:old === undefined ? 'added' : 'modified',log:true,size:info.size,now:null});
          continue;
        }
      }
      if (old === null || (baseline?.limited && old === undefined)) continue;
      if (!repository && old === undefined && source.limited) continue;
      const current = await readAhead(name);
      if (current?.omitted) { omitted++; continue; }
      if (!current && old === undefined) continue;
      if (current && old !== undefined) {
        let equal = repository ? gitHash(current,old) === old : createHash('sha256').update(current).digest('hex') === old.hash;
        if (!equal && repository && source.normalize.has(name)) {
          const decoded = text(current);
          if (decoded !== null) equal = gitHash(Buffer.from(decoded.replace(/\r\n/g,'\n')),old) === old;
        }
        if (equal) continue;
      }
      // What happened to the file and, for a new text file, how many lines it has.
      const kind = old === undefined ? 'added' : current ? 'modified' : 'deleted';
      const decoded = kind === 'added' && current.length <= maxFile ? text(current) : null;
      files.set(name,{old,kind,now:current ? createHash('sha256').update(current).digest('hex') : null,...(isLog(name) ? {log:true,size:current?.length ?? 0} : {}),
        ...(decoded !== null ? {added:decoded ? decoded.replace(/\n$/u,'').split('\n').length : 0,removed:0} : {})});
    }
    // Lines added and removed in tracked files (git diff --numstat against HEAD).
    if (repository && source.head && files.size) {
      const relative = path.relative(repository,folder).split(path.sep).join('/');
      const prefix = relative ? relative + '/' : '';
      const stats = await git(repository,['diff','--numstat','-z','HEAD','--',...(relative ? [relative] : [])]).catch(()=>Buffer.alloc(0));
      for (const row of stats.toString('utf8').split('\0')) {
        const match = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/u.exec(row);
        if (!match || !match[3].startsWith(prefix)) continue;
        const entry = files.get(match[3].slice(prefix.length));
        if (entry && match[1] !== '-') { entry.added = Number(match[1]); entry.removed = Number(match[2]); }
      }
    }
    const version = randomUUID();
    // Kept unless a newer list of this session started, or Git was changed in this folder meanwhile (by another session).
    const overlapped = changeLog.some(change=>change.count > since && (inside(folder,change.target) || inside(change.target,folder)));
    if (listing.get(key) === turn && !overlapped) keepView(id,{id,account:activeAccount,folder,repository,files,version,head:source.head});
    const sorted = [...files.keys()].sort((a,b)=>a.localeCompare(b));
    // Whether the branch is behind its upstream (a Pull is due) or ahead of it (a Push is due).
    // fetching: the remote is being read in the background; the panel looks again shortly to show a Pull that is due.
    const fetching = repository ? freshenUpstream(repository,{first:true}) : false;
    // How many stashes the repository keeps (the Stash button shows it), and PR (GitHub), MR (GitLab) or PR/MR from
    // the remote's address (null without a remote), read together.
    const [upstream,stashCount,review] = repository ? await Promise.all([
      source.fast ? source.upstream : upstreamGap(repository),
      source.stashCount ?? stashes(repository).then(list=>list.length,()=>0),
      reviews.hint(repository,git).catch(()=>null),
    ]) : [null,0,null];
    return {folder,basis:repository ? 'git' : 'session',branch,upstream,fetching,stashes:stashCount,review,version,omitted,files:sorted,
      changes:Object.fromEntries(sorted.map(name=>{ const {old,now,...change} = files.get(name); return [name,change]; }))};
  }

  // 무시: patterns typed in (one per line) go into the repository's .gitignore; blank lines, comments and ones already
  // there are skipped.
  async function ignoreAction(repository, input) {
    const rows = String(input.text ?? '').split(/\r?\n/u);
    if (rows.length > 200) throw new Error('한 번에 200줄까지 등록합니다.');
    const patterns = rows.map(checkedPattern).filter(Boolean);
    if (!patterns.length) throw new Error('무시할 패턴을 입력하세요. 예: dist/ · *.tmp · /config/local.json');
    const added = await addIgnore(repository,patterns);
    forget(repository);
    if (!added.length) return {added,message:'이미 등록된 패턴입니다.'};
    const tracked = (await trackedIgnored(repository)).length;
    return {added,message:`.gitignore에 등록했습니다: ${added.join(' · ').slice(0,200)}`
      + (tracked ? ` · 이미 Git이 추적 중인 파일 ${tracked}개는 .gitignore만으로는 빠지지 않습니다.` : '')};
  }

  // An image's two versions as pictures (base64). Without Git the session keeps no earlier copy of a binary file,
  // so only the current picture is shown.
  async function readImage(view, name, mime) {
    const {old} = view.files.get(name);
    const current = await localFile(view.folder,name,maxImage);
    if (current?.omitted) return {unavailable:true};
    let before = null, beforeKept = true;
    if (old !== undefined) {
      if (view.repository) {
        const size = Number((await git(view.repository,['cat-file','-s',old],1024)).toString());
        if (size > maxImage) return {unavailable:true};
        before = await git(view.repository,['cat-file','blob',old],maxImage + 1);
      } else beforeKept = false;
    }
    return {image:true,mime,before:before ? before.toString('base64') : null,after:current ? current.toString('base64') : null,
      beforeSize:before?.length ?? null,afterSize:current?.length ?? null,beforeKept,deleted:!current,added:old === undefined};
  }

  // The end of a large log (its last 256 KB, from a line start), with its size and how many lines are left out.
  async function readLogEnd(view, name) {
    const file = path.join(view.folder,...name.split('/'));
    let handle;
    try {
      handle = await open(file,'r');
      const {size} = await handle.stat();
      const length = Math.min(size,logTail);
      const buffer = Buffer.alloc(length);
      await handle.read(buffer,0,length,size - length);
      let content = buffer.toString('utf8');
      if (length < size) content = content.slice(content.indexOf('\n') + 1);
      return {log:true,tail:content,size,partial:length < size};
    } catch (error) {
      if (error.code === 'ENOENT') return {unavailable:true};
      throw error;
    } finally { await handle?.close(); }
  }

  async function readChange(view, name) {
    const {old} = view.files.get(name);
    const current = await localFile(view.folder,name);
    if (current?.omitted) return {unavailable:true};
    let before = '';
    if (old !== undefined) {
      if (view.repository) {
        const size = Number((await git(view.repository,['cat-file','-s',old],1024)).toString());
        if (size > maxFile) return {unavailable:true};
        before = text(await git(view.repository,['cat-file','blob',old],maxFile + 1));
      } else before = old.text;
    }
    const after = current ? text(current) : '';
    return before === null || after === null ? {unavailable:true} : {before,after,deleted:!current,added:old === undefined};
  }

  // A whole file: a new file is deleted (삭제), a changed one gets its last Commit's (or, without Git, the session
  // start's) content back (폐기). Only when the file is still as listed, so newer edits are never lost.
  async function discardFile(view, name) {
    const entry = view.files.get(name);
    if (!['added','modified'].includes(entry.kind)) throw new Error('추가되거나 변경된 파일만 삭제·폐기할 수 있습니다.');
    if (entry.log && entry.now === null) throw new Error('큰 로그 파일은 여기서 삭제·폐기하지 않습니다.');
    const {repository,folder,head} = view;
    const file = path.join(folder,...name.split('/'));
    const parent = path.dirname(file);
    const stale = new Error('파일이 목록을 읽은 뒤 바뀌었습니다. 새로고침 후 다시 확인하세요.');
    if (await realpath(parent).catch(()=>null) !== parent) throw stale;
    const current = await localFile(folder,name);
    if (current?.omitted) throw new Error('너무 큰 파일이라 여기서 처리하지 않습니다.');
    if ((current ? createHash('sha256').update(current).digest('hex') : null) !== entry.now) throw stale;
    if (repository) {
      if (await gitRoot(folder) !== repository || await gitHead(repository) !== head) throw stale;
      if (await integrationState(repository)) throw new Error('진행 중인 Git 작업을 먼저 마치세요.');
      const scope = path.relative(repository,file).split(path.sep).join('/');
      try {
        if (entry.kind === 'added') {
          await git(repository,['rm','--cached','--quiet','--ignore-unmatch','--',scope]);
          await unlink(file).catch(error=>{ if (error.code !== 'ENOENT') throw error; });
        } else await git(repository,['checkout','HEAD','--',scope]);
      } catch (error) { throw error.code ? gitError(error) : error; }
    } else if (entry.kind === 'added') await unlink(file);
    else {
      if (typeof entry.old?.text !== 'string') throw new Error('세션 기준 비교에서는 이 파일의 이전 내용을 보관하지 않아 되돌릴 수 없습니다.');
      await writeFile(file,entry.old.text);
    }
    return {message:entry.kind === 'added' ? `${name} 파일을 삭제했습니다.` : `${name} 변경을 폐기했습니다.`};
  }

  // 변경점 전부 폐기: every listed change goes back to the basis (the last Commit, or the session's start without Git):
  // added files are deleted, changed files restored, deleted files brought back. Files left alone are named (a large
  // log, a file changed again since the list was read, a deleted file whose content was not kept).
  async function discardAll(view, names = null) {
    if (view.repository && await integrationState(view.repository)) throw new Error('진행 중인 Git 작업을 먼저 마치세요.');
    const done = {added:0,modified:0,deleted:0}, skipped = [];
    for (const [name,entry] of names ? names.map(item => [item, view.files.get(item)]) : view.files) {
      try {
        if (entry.kind === 'deleted') await restoreDeleted(view,name,entry);
        else await discardFile(view,name);
        done[entry.kind] = (done[entry.kind] ?? 0) + 1;
      } catch (error) { skipped.push(`${name}: ${error.message}`); }
    }
    const parts = [done.modified && `변경 ${done.modified}개 폐기`, done.added && `추가 파일 ${done.added}개 삭제`, done.deleted && `지운 파일 ${done.deleted}개 복원`].filter(Boolean);
    const message = (parts.length ? parts.join(' · ') + '했습니다.' : '폐기한 변경이 없습니다.') + (skipped.length ? ` 그대로 둔 파일 ${skipped.length}개: ${skipped.slice(0,3).join(' / ')}${skipped.length > 3 ? ' …' : ''}` : '');
    return {message,done,skipped};
  }
  async function restoreDeleted(view,name,entry) {
    const {repository,folder,head} = view;
    const file = path.join(folder,...name.split('/'));
    if (await localFile(folder,name)) throw new Error('파일이 목록을 읽은 뒤 다시 생겼습니다. 새로고침 후 다시 확인하세요.');
    if (repository) {
      if (await gitRoot(folder) !== repository || await gitHead(repository) !== head) throw new Error('Git 기준이 변경되었습니다. 새로고침 후 다시 확인하세요.');
      const scope = path.relative(repository,file).split(path.sep).join('/');
      try { await git(repository,['checkout','HEAD','--',scope]); } catch (error) { throw error.code ? gitError(error) : error; }
      return;
    }
    if (typeof entry.old?.text !== 'string') throw new Error('세션 기준 비교에서는 이 파일의 이전 내용을 보관하지 않아 되살릴 수 없습니다.');
    await mkdir(path.dirname(file),{recursive:true});
    await writeFile(file,entry.old.text);
  }

  async function undoBlock(view,name,input) {
    if (!view.files.has(name) || !Number.isSafeInteger(input.block) || input.block < 0)
      throw new Error('변경 목록에서 되돌릴 블록을 선택하세요.');
    const {repository,folder,head} = view;
    const change = await readChange(view,name);
    const stale = new Error('파일이나 Git 기준이 변경되었습니다. 새로고침 후 다시 확인하세요.');
    if (change.unavailable || fingerprint(change) !== input.fingerprint) throw stale;
    const {groups,simplified} = compareLines(change.before,change.after);
    const blocks = changeBlocks(groups);
    const entireFile = !blocks.length && input.block === 0 && (change.added || change.deleted || change.before !== change.after);
    const block = entireFile ? {whole:true} : blocks[input.block];
    if (simplified || !block) throw new Error('되돌릴 수 있는 변경 블록을 선택하세요.');
    if (repository) {
      if (await gitRoot(folder) !== repository || await gitHead(repository) !== head) throw stale;
      if (await integrationState(repository)) throw new Error('진행 중인 Git 작업을 먼저 마치세요.');
      const scope = path.relative(repository,path.join(folder,...name.split('/'))).split(path.sep).join('/');
      const args=['diff','--no-renames','--no-color','--no-ext-diff','--no-textconv','--unified=0'];
      const staged=(await git(repository,[...args,'--cached','--',scope])).toString();
      if (staged) {
        const {header,hunks} = parsePatch(staged);
        const overlaps = block.whole || hunks.some(item=>{
          if (!item.oldCount && !block.oldCount) return item.oldStart === block.oldStart;
          if (!item.oldCount || !block.oldCount) return item.oldStart <= block.oldStart+block.oldCount && block.oldStart <= item.oldStart+item.oldCount;
          return item.oldStart < block.oldStart+block.oldCount && block.oldStart < item.oldStart+item.oldCount;
        });
        if (overlaps || !hunks.length) {
          const match = hunks.find(item=>['oldStart','oldCount','newStart','newCount'].every(key=>item[key] === block[key]));
          const exact = block.whole ? staged : (match && header+match.patch);
          const working = await git(repository,[...args,'--',scope]);
          if (!exact || working.length) throw new Error('이 블록에 스테이징한 변경과 작업 파일의 변경이 섞여 있습니다. 해당 변경을 언스테이지한 뒤 다시 시도하세요.');
          await mkdir(store,{recursive:true,mode:0o700});
          const patch = path.join(store,`${randomUUID()}.patch`);
          try {
            await writeFile(patch,exact,{flag:'wx',mode:0o600});
            if (fingerprint(await readChange(view,name)) !== input.fingerprint || await gitHead(repository) !== head) throw stale;
            await git(repository,['apply','--reverse','--index','--unidiff-zero','--',patch]);
          } catch (error) { throw error.code ? gitError(error) : error; }
          finally { await unlink(patch).catch(()=>{}); }
          return;
        }
      }
    }
    const file = path.join(folder,...name.split('/'));
    const parent = path.dirname(file);
    if (await realpath(parent).catch(()=>null) !== parent) throw stale;
    if (fingerprint(await readChange(view,name)) !== input.fingerprint) throw stale;
    if (change.added) { await unlink(file); return; }
    const restored = restoreBlock(change,block);
    if (change.deleted) { await writeFile(file,restored,{flag:'wx'}); return; }
    const temporary = path.join(parent,`.snc-undo-${randomUUID()}.tmp`);
    try {
      await writeFile(temporary,restored,{flag:'wx',mode:(await lstat(file)).mode & 0o777});
      if (fingerprint(await readChange(view,name)) !== input.fingerprint || (repository && await gitHead(repository) !== head)) throw stale;
      await rename(temporary,file);
    } finally { await unlink(temporary).catch(()=>{}); }
  }

  async function searchChanges(view,query,mode) {
    if (typeof query !== 'string' || query.length > 160 || !['all','name','code'].includes(mode))
      throw new Error('검색어와 검색 범위를 확인하세요.');
    const needle = query.trim().toLowerCase();
    const names = [...view.files.keys()];
    const matches = new Set();
    let skipped = 0;
    if (needle && mode !== 'code') for (const name of names) {
      if (name.toLowerCase().includes(needle)) matches.add(name);
    }
    if (needle && mode !== 'name') {
      const candidates = names.filter(name=>!matches.has(name));
      const budget = Date.now() + 8000;
      for (let i=0; i<candidates.length; i+=6) {
        if (Date.now() > budget) { skipped += candidates.length-i; break; }
        await Promise.all(candidates.slice(i,i+6).map(async name=>{
          try {
            const value = await readChange(view,name);
            if (value.unavailable) { skipped++; return; }
            const {groups,simplified} = compareLines(value.before,value.after);
            if (simplified) { skipped++; return; }
            if (groups.some(group=>group.kind !== 'same' && group.values.some(line=>line.toLowerCase().includes(needle)))) matches.add(name);
          } catch { skipped++; }
        }));
      }
    }
    return {files:[...matches],skipped};
  }

  async function dispatch(action,input = {}) {
    const {id = null,name,version} = input;
    if (id !== null && (typeof id !== 'string' || !sessionId.test(id))) throw new Error('세션을 확인하세요.');
    if (['file','undo','discard','discard-all','search','branches','commits','history','history-files','stashes','stash-files',...reviewActions,...ignoreActions,'commit','unpushed','unpushed-files',...gitOperations,...integrationOperations,...stashOperations,...historyOperations].includes(action)) {
      const view = viewOf(id);
      if (!view || view.id !== id || view.account !== account() || view.version !== version)
        throw new Error('변경 목록을 새로고침하세요.');
      if (action === 'file') {
        if (!view.files.has(name)) throw new Error('변경 목록에서 파일을 선택하세요.');
        const mime = imageType(name);
        if (mime) return readImage(view, name, mime);
        const entry = view.files.get(name);
        if (entry.log && entry.size > maxFile) return readLogEnd(view, name);
        const change = await readChange(view, name);
        if (change.unavailable) return change;
        return {...change,fingerprint:fingerprint(change)};
      }
      if (action === 'undo') { await undoBlock(view,name,input); return {}; }
      if (action === 'discard') {
        if (!view.files.has(name)) throw new Error('변경 목록에서 파일을 선택하세요.');
        const result = await discardFile(view,name);
        forget(view.repository ?? view.folder);
        return result;
      }
      if (action === 'discard-all') {
        // names: 선택 폐기 (those files only); without it, every listed change (전부 폐기).
        const names = input.names === undefined ? null : Array.isArray(input.names) ? input.names : [];
        if (names && (!names.length || names.length > 5000 || names.some(item => typeof item !== 'string' || !view.files.has(item))))
          throw new Error('변경 목록에서 폐기할 파일을 고르세요. 목록이 바뀌었으면 새로고침하세요.');
        try { return await discardAll(view, names); }
        finally { forget(view.repository ?? view.folder); }
      }
      if (action === 'search') return searchChanges(view,input.query,input.mode);
      const {repository,folder} = view;
      if (!hasGit()) throw new Error('이 PC에서 Git을 찾지 못해 Git 작업을 할 수 없습니다. Git을 설치하세요(설치하면 1분 안에 쓸 수 있습니다).');
      if (!repository || await gitRoot(folder) !== repository) throw new Error('Git 작업 폴더를 다시 선택하세요.');
      if (action === 'stashes') return stashes(repository);
      if (action === 'stash-files') {
        const stash = (await stashes(repository)).find(item=>item.ref === input.ref && item.oid === input.oid);
        if (!stash) throw new Error('Stash 목록이 변경되었습니다. 다시 열어 확인하세요.');
        return {files:await stashFiles(repository,stash.oid)};
      }
      const info = await branchInfo(repository);
      // Commit every change of the work folder (git add -A for the folder, then git commit).
      if (action === 'commit') {
        const text = typeof input.message === 'string' ? input.message.trim() : '';
        if (!text || text.length > 4000 || text.includes('\0')) throw new Error('Commit 메시지를 입력하세요.');
        if (info.integration) throw new Error('현재 진행 중인 Git 작업을 먼저 마치세요.');
        if (input.expectedBranch !== info.branch) throw new Error('현재 브랜치가 변경되었습니다. 새로고침하세요.');
        if (!await saveAuthor(repository,input)) throw new Error('Commit 작성자 이름과 이메일을 입력하세요. 이 저장소의 Git 설정에 저장됩니다.');
        const relative = path.relative(repository,folder).split(path.sep).join('/');
        // names: 선택 Commit (those files of the list only); without it, every change of the work folder.
        const picked = input.names === undefined ? null : Array.isArray(input.names) ? input.names : [];
        if (picked && (!picked.length || picked.length > 2000 || picked.some(item => typeof item !== 'string' || !view.files.has(item))))
          throw new Error('변경 목록에서 Commit할 파일을 고르세요. 목록이 바뀌었으면 새로고침하세요.');
        const specs = picked ? picked.map(item => path.relative(repository,path.join(folder,...item.split('/'))).split(path.sep).join('/')) : [relative || '.'];
        try {
          await git(repository,['add','-A','--',...specs]);
          // Nothing staged (git says so on stdout, so its error would read as a failure of access).
          if (!(await git(repository,['diff','--cached','--name-only','-z','--',...(picked ? specs : [])])).length && (await git(repository,['rev-parse','--verify','-q','HEAD']).then(()=>true,()=>false)))
            throw new Error('Commit할 변경이 없습니다.');
          // Only the files picked go into the commit (what else was staged stays staged).
          await git(repository,['commit','-m',text,...(picked ? ['--',...specs] : [])],1024*1024,60000);
        } catch (error) { throw error.stderr === undefined && error.message === 'Commit할 변경이 없습니다.' ? error : gitError(error); }
        forget(repository);
        return {message:`${info.branch ?? 'HEAD'}에 ${picked ? `고른 파일 ${picked.length}개를 ` : ''}Commit했습니다: ${text.split('\n')[0].slice(0,80)}`,
          branch:info.branch ?? null};
      }
      if (action === 'branches') return info;
      if (action === 'unpushed') return unpushedCommits(repository,info);
      // Push 확인: what a commit to be pushed changed (only a commit not on the remote yet).
      if (action === 'unpushed-files') {
        const commit = (await unpushedCommits(repository,info)).commits.find(item=>item.oid === input.oid);
        if (!commit) throw new Error('Push할 Commit 목록이 바뀌었습니다. 다시 열어 확인하세요.');
        const root = !(await git(repository,['rev-parse','--verify','-q',`${commit.oid}^1`]).then(()=>true,()=>false));
        return commitDetails(repository,{oid:commit.oid,root});
      }
      if (ignoreActions.includes(action)) return ignoreAction(repository,input);
      if (action === 'reviews') return reviews.status(repository,info,git);
      if (action === 'review-changes') return reviews.changes(repository,info,git,input.base,input.head);
      if (action === 'review-file') return reviews.fileDiff(repository,info,git,input.base,input.path,input.head);
      if (action === 'review-kind') return reviews.saveKind(repository,info,git,input);
      if (action === 'review-open') {
        const url = await reviews.link(repository,info,git,input.url);
        if (openExternal) await openExternal(url);
        return {url};
      }
      // A PR/MR of the current branch: the branch is pushed first when the remote does not have all of it.
      if (action === 'review-create') {
        if (input.expectedBranch !== info.branch) throw new Error('현재 브랜치가 변경되었습니다. 새로고침하세요.');
        if (!info.branch) throw new Error('브랜치로 전환한 뒤 PR/MR을 만드세요.');
        if (info.integration) throw new Error('현재 진행 중인 Git 작업을 먼저 마치세요.');
        const place = await reviews.target(repository,info,git);
        reviews.checked(input,place.head);
        // How: 'api' (a token), or over SSH without one 'push' (GitLab push options) or 'page' (GitHub's page opens).
        const how = await reviews.mode(repository,info,git);
        const opened = async made => {
          if (made.open && openExternal) await openExternal(await reviews.link(repository,info,git,made.url));
          return made;
        };
        if (how === 'push') {
          let made;
          try { made = await reviews.createByPush(repository,info,git,input,args=>gitWithMessages(repository,args)); }
          catch (error) { throw new Error(`Push하지 못해 만들지 않았습니다. ${gitError(error).message}`); }
          forget(repository);
          return opened(made);
        }
        const active = info.local.find(item=>item.name === info.branch);
        const gap = active?.upstream ? await upstreamGap(repository) : null;
        let pushed = '';
        if (!active?.upstream || !gap || gap.ahead) {
          try { pushed = await applyGit(repository,'push',{name:place.head,remoteName:place.remoteName,expectedBranch:info.branch},info); }
          catch (error) { throw new Error(`Push하지 못해 만들지 않았습니다. ${error.message}`); }
          forget(repository);
        }
        const made = how === 'page' ? await opened(await reviews.createOnPage(repository,info,git,input))
          : await reviews.create(repository,await branchInfo(repository),git,input);
        return {...made,message:pushed ? `${pushed} ${made.message}` : made.message};
      }
      if (action === 'commits') {
        view.plan = await integrationPlan(repository,info,input);
        return view.plan;
      }
      if (action === 'history-files') {
        const commit = view.history?.commits.find(item=>item.oid === input.oid);
        if (!commit) throw new Error('Git 이력을 다시 열어 확인하세요.');
        return commitDetails(repository,commit);
      }
      if (action === 'history') {
        // The next page joins the pages read before while the branch is where it was; otherwise it starts over.
        // A page that starts over has skip 0, and the panel draws the list again from the top.
        const joins = Number.isInteger(input.skip) && input.skip > 0 && view.history?.commits.length === input.skip;
        let page = await commitHistory(repository,info,joins ? input.skip : 0);
        if (joins && view.history.head !== page.head) page = await commitHistory(repository,info,0);
        view.history = page.skip ? {...page,commits:[...view.history.commits,...page.commits]} : page;
        return page;
      }
      // Pull, Merge and Cherry-pick make commits too: an author typed in the branch dialog is saved first.
      if (input.authorName !== undefined && !await saveAuthor(repository,input))
        throw new Error('Commit 작성자 이름과 이메일을 입력하세요. 이 저장소의 Git 설정에 저장됩니다.');
      let message;
      if (stashOperations.includes(action)) message = await applyStash(repository,action,input,info);
      else if (historyOperations.includes(action)) message = await applyHistory(repository,action,input,info,view.history);
      else if (integrationOperations.includes(action)) message = await integrate(repository,action,input,info,view.plan);
      else message = await applyGit(repository,action,input,info);
      forget(repository);
      return {message};
    }
    // The work folder of each listed session (shown next to the session in the command prompt).
    if (action === 'folders') {
      const ids = Array.isArray(input.ids) ? input.ids.filter(item => typeof item === 'string' && sessionId.test(item)).slice(0,200) : [];
      const folders = {};
      const states = await Promise.all(ids.map(item=>load(item)));
      for (const [index,item] of ids.entries()) if (states[index]?.folder) folders[item] = states[index].folder;
      return {folders, selected:selectedFolder ?? null};
    }
    if (action === 'read' || action === 'write') {
      const state = await load(id) ?? (selectedFolder ? {folder:selectedFolder} : null);
      if (!state?.folder) throw new Error('먼저 Git 및 파일 변경점에서 작업 폴더를 선택하세요.');
      const actual = await realpath(state.folder).catch(()=>null);
      if (!actual) throw new Error(`작업 폴더를 찾을 수 없습니다(지워졌거나 옮겨졌습니다): ${state.folder}`);
      if (actual !== state.folder && !await sameDirectory(actual,state.folder)) throw new Error('작업 폴더를 다시 선택하세요.');
      // The folder as the disk writes it, so the checks that a file stays inside it compare like with like.
      const root = actual;
      if (action === 'read') return readWorkFile(root, name);
      const saved = await writeWorkFile(root, name, input);
      forget(root);
      return saved;
    }
    // The work folder of one session, for the work agent.
    // Absolute paths written in a request (Windows C:\…): the session works in the folder they name. A folder
    // already chosen that holds them all stays; otherwise their folder (or the parent of a file) becomes it.
    if (action === 'use-paths') {
      // Each item is a path, or alternatives longest first (an unquoted path that may contain spaces).
      const written = Array.isArray(input.paths) ? input.paths.slice(0, 8).map(item => typeof item === 'string' ? [item]
        : Array.isArray(item) ? item.filter(option => typeof option === 'string').slice(0, 4) : []).filter(item => item.length) : [];
      const found = [];
      for (const options of written) {
        for (const [index, item] of options.entries()) {
          const target = await existing(item, process.platform, index === options.length - 1);
          if (target) { found.push({written: item, ...target}); break; }
        }
      }
      if (!found.length) return {folder: null, paths: []};
      const current = (await load(id))?.folder ?? (id ? null : selectedFolder) ?? null;
      let folder = current && found.every(item => inside(current, item.path)) ? current : null;
      if (!folder) {
        const bases = found.map(item => item.directory ? item.path : path.dirname(item.path));
        folder = bases.reduce((common, base) => {
          while (!inside(common, base)) {
            if (path.dirname(common) === common) throw new Error('서로 다른 드라이브의 경로는 한 작업 폴더로 다룰 수 없습니다. 한 폴더 안의 경로만 적어 주세요.');
            common = path.dirname(common);
          }
          return common;
        });
        if (path.dirname(folder) === folder) throw new Error('드라이브 최상위 폴더는 작업 폴더로 쓸 수 없습니다. 그 안의 폴더 경로를 적어 주세요: ' + folder);
        if (id) await save(id, folder);
        selectedFolder = folder;
        selectedRepository = await gitRoot(folder);
        await remember(folder);
        views.delete(id ?? '');
      }
      return {folder, changed: folder !== current, paths: found.map(item => ({written: item.written, rest: item.rest,
        relative: path.relative(folder, item.path).split(path.sep).join('/') || '.', directory: item.directory}))};
    }
    // @ in the command prompt: files and folders of the session's work folder (paths relative to it).
    if (action === 'find-paths') {
      const state = await load(id) ?? (selectedFolder ? {folder:selectedFolder} : null);
      if (!state?.folder) return {folder:null,paths:[]};
      const root = await realpath(state.folder).catch(()=>null);
      if (!root) return {folder:null,paths:[]};
      return {folder:state.folder,paths:matchPaths(await pathIndex(root),typeof input.query === 'string' ? input.query.slice(0,200) : '')};
    }
    // 파일 태그·폴더 태그: chosen in the system dialog (several at once), opening in the work folder.
    if (action === 'pick-paths') {
      const kind = input.kind === 'folder' ? 'folder' : 'file';
      if (!pickPaths) throw new Error('이 화면에서는 파일·폴더를 고를 수 없습니다.');
      const state = await load(id) ?? (selectedFolder ? {folder:selectedFolder} : null);
      const near = state?.folder && await realpath(state.folder).catch(()=>null) ? state.folder : undefined;
      const chosen = (await pickPaths(kind,near) ?? []).filter(item => typeof item === 'string' && path.isAbsolute(item)).slice(0,20);
      return {folder:state?.folder ?? null,paths:chosen.map(item => ({path:item,kind}))};
    }
    if (action === 'overview') {
      const state = await load(id) ?? (selectedFolder ? {folder:selectedFolder} : null);
      if (!state?.folder) return {folder:null,files:[],total:0};
      const root = await realpath(state.folder).catch(()=>null);
      if (root !== state.folder) return {folder:null,files:[],total:0};
      return {folder:root,...await overview(root)};
    }
    if (action === 'folder') {
      const state = await load(id);
      if (!state?.folder) return {folder:null};
      const root = await realpath(state.folder).catch(()=>null);
      if (root === state.folder) return {folder:root};
      // The same folder written another way (Windows: letter case, a mapped drive, 8.3 names): still this session's.
      return {folder:root && await sameDirectory(root,state.folder) ? state.folder : null};
    }
    if (action === 'remove') {
      if (id) await unlink(statePath(id)).catch(error=>{if (error.code !== 'ENOENT') throw error;});
      views.delete(id ?? '');
      return {};
    }
    let state = await load(id);
    if (action === 'choose') {
      // The dialog opens where the last folder was chosen (this session's, else the last one on this PC).
      const last = state?.folder ?? selectedFolder ?? (await load(lastFolder).catch(()=>null))?.folder ?? null;
      const selection = await pickFolder(typeof last === 'string' && await realpath(last).catch(()=>null) === last ? last : undefined);
      if (!selection) return null;
      if (activeAccount !== account()) throw new Error('다시 연결한 뒤 작업 폴더를 선택하세요.');
      const folder = await realpath(selection);
      if (id && state?.folder !== folder) state = await save(id,folder);
      selectedRepository = id ? state.repository : await gitRoot(folder);
      selectedFolder = folder;
      selectedRepo = undefined;
      await remember(folder);
      // Chosen (quick: the app's panel): told at once; the file list (Git status, a big folder) is read next, without
      // holding anything up.
      if (input.quick === true) return {folder, shown:folder, basis:null, files:[], changes:{}, loading:true};
    }
    if (action === 'start' && id && !state && selectedFolder) {
      state = await save(id,selectedFolder);
      if (input.quick === true) return {folder:state.folder, shown:state.folder, basis:null, files:[], changes:{}, loading:true};
    }
    const unsent = !id && selectedFolder ? {folder:selectedFolder,repository:selectedRepository ?? null,baseline:null} : null;
    // One of the Git repositories inside the work folder is chosen to be shown.
    if (action === 'select-repository') {
      const current = state ?? unsent;
      if (!current?.folder) throw new Error('먼저 작업 폴더를 선택하세요.');
      const repo = typeof input.repo === 'string' ? input.repo : '';
      const nested = repo ? await findRepositories(current.folder) : undefined;
      if (repo && !nested?.includes(repo)) throw new Error('목록에서 Git 저장소를 고르세요.');
      if (id && state) await writeState(id, {...state, repo});
      else selectedRepo = repo;
      return list(id, id && state ? {...state, repo} : current, {later:input.later === true, nested});
    }
    if (action === 'repositories') return repositoryList(id, state ?? unsent);
    return list(id,state ?? unsent,{later:input.later === true});
  }

  // Requests run side by side: reading (lists, files, history, branches …) never waits for other reading, nor for
  // another session's work (one request used to wait for every earlier one: a Pull over a slow network or the git
  // status of 30 repositories held up every session's panel, the work folders beside the sessions and @ in the prompt).
  // What changes a session's folder, files or Git waits for that session's reading and goes alone for it; changes to
  // Git go one at a time (two sessions may share a repository). The first request (also after another account
  // connects) sets up alone.
  const everything = createGate(), gitChanges = createGate(), sessionGates = new Map();
  const gateOf = key => { let gate = sessionGates.get(key); if (!gate) sessionGates.set(key, gate = createGate()); return gate; };
  const reading = new Set(['list','repositories','file','search','folder','find-paths','pick-paths','overview','read','branches','commits',
    'history','history-files','stashes','stash-files','reviews','review-changes','review-file','review-open']);
  const changingGit = new Set(['undo','discard','discard-all','commit','write','review-create',...ignoreActions,...gitOperations,...integrationOperations,
    ...stashOperations,...historyOperations]);
  // Git changes in progress or just made, so a list of the same folder read meanwhile (by another session) is not
  // kept as the basis for the next action: it may show the folder half way through the change.
  async function changing(id, run) {
    const view = viewOf(id);
    const entry = view ? {count:Infinity, target:view.repository ?? view.folder} : null;
    if (entry) changeLog.push(entry);
    try { return await run(); }
    finally {
      if (entry) entry.count = ++changeCount;
      while (changeLog.length > 50 && changeLog[0].count !== Infinity) changeLog.shift();
    }
  }
  return (action,input) => {
    if (!['list','repositories','choose','start','select-repository','file','undo','discard','discard-all','remove','search','read','write','folders','folder','use-paths','find-paths','pick-paths','overview','commit','unpushed','unpushed-files','branches','commits','history','history-files','stashes','stash-files',...reviewActions,...ignoreActions,...gitOperations,...integrationOperations,...stashOperations,...historyOperations].includes(action)) throw new Error('파일 변경 요청을 확인하세요.');
    const owner = account();
    const key = typeof input?.id === 'string' ? input.id : '';
    const run = async () => {
      if (owner !== account() || activeAccount !== owner) throw new Error('SNC 서버에 다시 연결하세요.');
      const result = await dispatch(action,input);
      if (owner !== account()) throw new Error('SNC 서버에 다시 연결하세요.');
      return result;
    };
    const admitted = activeAccount === owner && restored ? Promise.resolve() : everything.exclusive(async()=>{
      if (owner !== account()) throw new Error('SNC 서버에 다시 연결하세요.');
      if (activeAccount !== owner) {
        selectedFolder = undefined;
        selectedRepository = undefined;
        views.clear();
        activeAccount = owner;
        restored = false;
      }
      if (!restored) await restore();
    });
    return admitted.then(()=>everything.shared(()=>{
      if (action === 'folders') return run();
      const gate = gateOf(key);
      if (reading.has(action)) return gate.shared(run);
      return gate.exclusive(()=>changingGit.has(action) ? gitChanges.exclusive(()=>changing(input?.id ?? null, run)) : run());
    }));
  };
}

// Reading side by side, changing alone: shared(task) waits only for the change queued before it, exclusive(task)
// for the change and the reading queued before it.
function createGate() {
  let writer = Promise.resolve(), readers = new Set();
  return {
    shared(task) {
      const run = writer.then(task);
      const done = run.then(()=>{},()=>{});
      readers.add(done);
      void done.then(()=>readers.delete(done));
      return run;
    },
    exclusive(task) {
      const run = Promise.all([writer,...readers]).then(task);
      writer = run.then(()=>{},()=>{});
      readers = new Set();
      return run;
    },
  };
}
