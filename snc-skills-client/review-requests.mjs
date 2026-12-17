// Pull requests (GitHub) and merge requests (GitLab) for the repository shown in the Git panel.
// - The host comes from the branch's remote URL (HTTPS or SSH): github.com or GitHub Enterprise (/api/v3), GitLab.com
//   or a self-hosted GitLab (/api/v4). For a host whose name says neither, GitHub or GitLab is chosen once.
// - No token is asked for or kept. The site is reached with this PC user's own Git login for that host (git credential
//   fill), else GH_TOKEN/GITHUB_TOKEN/GITLAB_TOKEN, else a signed-in gh/glab; it is only sent to that host and never
//   back to the screen.
// - Without any of these, GitLab's MR is made by the Push itself (push options) and GitHub's new pull request page
//   opens filled in; the open ones are on the site.
import {execFile,spawn} from 'node:child_process';
import {gitProgram} from './git-program.mjs';
import {mkdir,readFile,rename,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';

const exec = promisify(execFile);
const kinds = ['github','gitlab'];

/** {protocol, host, port, project, ssh} for an https, ssh or scp-like (git@host:group/repo.git) remote URL; null otherwise. */
export function parseRemote(url) {
  const text = String(url ?? '').trim();
  const clean = project => project.replace(/\.git$/u,'').replace(/\/+$/u,'');
  let match = /^(https?):\/\/(?:[^@/]+@)?([^/:]+)(?::(\d+))?\/(.+)$/u.exec(text);
  if (match) return valid({protocol:match[1],host:match[2].toLowerCase(),port:match[3] ?? '',project:clean(match[4]),ssh:false});
  match = /^ssh:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/u.exec(text);
  if (match) return valid({protocol:'https',host:match[1].toLowerCase(),port:'',project:clean(match[2]),ssh:true});
  match = /^(?:[^@/\s]+@)?([^/:\s]+):(?!\/)(.+)$/u.exec(text);
  if (match && match[1].includes('.')) return valid({protocol:'https',host:match[1].toLowerCase(),port:'',project:clean(match[2]),ssh:true});
  return null;
}
function valid(remote) {
  return /^[a-z0-9.-]+$/u.test(remote.host) && /^[\w.-]+(?:\/[\w.-]+)+$/u.test(remote.project) ? remote : null;
}

/** 'github' or 'gitlab' from the host's name (or what was chosen for it), else null. */
export function hostKind(host, chosen) {
  if (kinds.includes(chosen)) return chosen;
  if (host === 'github.com' || /(?:^|\.)github\./u.test(host)) return 'github';
  if (/(?:^|[.-])gitlab(?:[.-]|$)/u.test(host)) return 'gitlab';
  return null;
}

export function createReviewRequests({store, fetch = globalThis.fetch, env = process.env, cliToken = commandLineToken, osLogin = gitLogin} = {}) {
  const file = store ? path.join(store,'review-tokens.json') : null;
  // Only which site a host is (GitHub or GitLab) is kept here. A token kept by an earlier version is removed.
  async function saved() {
    if (!file) return {};
    let entries;
    try { entries = JSON.parse(await readFile(file,'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
    const old = Object.values(entries).some(entry=>entry && 'token' in entry);
    for (const entry of Object.values(entries)) if (entry && typeof entry === 'object') delete entry.token;
    if (old) await keep(entries);
    return entries;
  }
  async function keep(entries) {
    tokensVersion++;
    if (!file) return;
    await mkdir(store,{recursive:true});
    const temporary = `${file}.${process.pid}.tmp`;
    await writeFile(temporary,JSON.stringify(entries),{mode:0o600});
    await rename(temporary,file);
  }

  // The remote of the branch (its upstream's, else origin, else the only one) and what it points at.
  async function target(repository, info, git) {
    const active = info.local.find(item=>item.name === info.branch);
    const remoteName = active?.upstream || (info.remotes.includes('origin') ? 'origin' : info.remotes[0]);
    if (!remoteName) throw new Error('원격 저장소(remote)가 없습니다. PR/MR은 GitHub나 GitLab에 연결된 저장소에서 만듭니다.');
    const url = (await git(repository,['remote','get-url','--',remoteName])).toString().trim();
    const remote = parseRemote(url);
    if (!remote) throw new Error(`원격 저장소 주소를 GitHub·GitLab 주소로 읽지 못했습니다: ${url.replace(/\/\/[^@/]+@/u,'//')}`);
    const entries = await saved();
    const kind = hostKind(remote.host, entries[remote.host]?.kind);
    const origin = `${remote.protocol}://${remote.host}${remote.port ? ':' + remote.port : ''}`;
    const api = kind === 'github' ? (remote.host === 'github.com' ? 'https://api.github.com' : `${origin}/api/v3`) : kind === 'gitlab' ? `${origin}/api/v4` : null;
    return {remoteName,remote,kind,origin,api,web:`${origin}/${remote.project}`,
      head:active?.upstream === remoteName && active.upstreamBranch ? active.upstreamBranch : info.branch,entries};
  }
  // No token is ever asked for or kept by the app. The site is reached with what this PC's user already has: the
  // OS user's Git login for that host (git credential fill: Git Credential Manager, keychain …; never a login window),
  // then GH_TOKEN/GITHUB_TOKEN/GITLAB_TOKEN, then a signed-in gh/glab. Without any, GitLab's MR is made by the Push and
  // GitHub's page opens filled in.
  async function token(place, repository) {
    const login = place.kind && repository ? await osLogin(repository,place.remote).catch(()=>null) : null;
    if (login) return {value:login,source:'os'};
    const names = place.kind === 'github' ? (place.remote.host === 'github.com' ? ['GH_TOKEN','GITHUB_TOKEN'] : ['GH_ENTERPRISE_TOKEN'])
      : place.kind === 'gitlab' ? ['GITLAB_TOKEN'] : [];
    for (const name of names) if (env[name]) return {value:env[name],source:'env'};
    const value = place.kind ? await cliToken(place.kind,place.remote.host).catch(()=>null) : null;
    return value ? {value,source:place.kind === 'github' ? 'gh' : 'glab'} : null;
  }
  async function call(place, secret, method, route, body) {
    const response = await fetch(place.api + route,{method,
      headers:{Accept:place.kind === 'github' ? 'application/vnd.github+json' : 'application/json',
        Authorization:`Bearer ${secret.value}`,'User-Agent':'SNC-Workspace',
        ...(place.kind === 'github' ? {'X-GitHub-Api-Version':'2022-11-28'} : {}),
        ...(body ? {'Content-Type':'application/json'} : {})},
      body:body ? JSON.stringify(body) : undefined,signal:AbortSignal.timeout(20000)});
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (response.ok) return data;
    const detail = [data?.message,...(Array.isArray(data?.errors) ? data.errors.map(item=>item?.message ?? item?.code ?? item) : [])]
      .flat().filter(item=>typeof item === 'string').join(' · ').slice(0,300);
    if (response.status === 401) throw new Error('이 PC의 로그인 정보가 맞지 않거나 만료되었습니다. 이 저장소에서 Git으로 다시 로그인(Pull/Push)하세요.');
    if (response.status === 403) throw new Error(`이 로그인 계정으로는 할 수 없습니다(권한 부족). ${detail}`.trim());
    if (response.status === 404) throw new Error(`저장소를 찾을 수 없습니다. 주소와 이 PC 로그인 계정의 저장소 접근 권한을 확인하세요.`);
    throw new Error(`${place.kind === 'github' ? 'GitHub' : 'GitLab'} 응답 ${response.status}: ${detail || '요청을 처리하지 못했습니다.'}`);
  }
  const project = place => encodeURIComponent(place.remote.project);
  const shape = (place, item) => place.kind === 'github'
    ? {number:item.number,title:item.title,url:item.html_url,source:item.head?.ref,target:item.base?.ref,author:item.user?.login,draft:Boolean(item.draft),updated:item.updated_at}
    : {number:item.iid,title:item.title,url:item.web_url,source:item.source_branch,target:item.target_branch,author:item.author?.username,draft:Boolean(item.draft ?? item.work_in_progress),updated:item.updated_at};
  // The page that creates one in the browser (no token needed there).
  // With a title and description it opens filled in (the description shortened to fit an address).
  const newPage = (place, target, {title = '', body = ''} = {}) => { const base = target === place.head ? null : target; const text = body.slice(0,4000); return place.kind === 'gitlab'
    ? `${place.web}/-/merge_requests/new?${new URLSearchParams({'merge_request[source_branch]':place.head,...(base ? {'merge_request[target_branch]':base} : {}),
      ...(title ? {'merge_request[title]':title} : {}),...(text ? {'merge_request[description]':text} : {})})}`
    : `${place.web}/compare/${base ? encodeURIComponent(base) + '...' : ''}${encodeURIComponent(place.head)}?${new URLSearchParams({expand:'1',
      ...(title ? {quick_pull:'1',title} : {}),...(text ? {body:text} : {})})}`; };

  // How a new one is made: with a token through the site's API; over SSH without a token, GitLab by the Push itself
  // (push options) and GitHub on its own page, opened filled in.
  async function mode(repository, info, git) {
    const place = await target(repository,info,git);
    if (!place.kind) throw new Error('GitHub인지 GitLab인지 먼저 고르세요.');
    if (await token(place,repository)) return 'api';
    // Without a login the app can use: GitLab by the Push (push options work over SSH and HTTPS), GitHub on its page.
    return place.kind === 'gitlab' ? 'push' : 'page';
  }
  // GitLab over SSH: git push -o merge_request.create … (one line each; the description's line breaks become <br>).
  // run(args) runs git and gives {stdout, stderr}; GitLab answers with the new MR's address.
  async function createByPush(repository, info, git, input, run) {
    const place = await target(repository,info,git);
    const {title,body,baseBranch,draft} = checked(input,place.head);
    const active = info.local.find(item=>item.name === info.branch);
    const options = ['merge_request.create',`merge_request.target=${baseBranch}`,`merge_request.title=${title}`,
      ...(body ? [`merge_request.description=${body.replace(/\r?\n/gu,'<br>')}`] : []),...(draft ? ['merge_request.draft'] : [])];
    const {stdout,stderr} = await run(['push','--no-follow-tags','--recurse-submodules=no',...(!active?.upstream ? ['--set-upstream'] : []),
      ...options.flatMap(option=>['-o',option]),'--',place.remoteName,`refs/heads/${info.branch}:refs/heads/${place.head}`]);
    const said = `${stdout}\n${stderr}`;
    const address = /https?:\/\/\S+?\/-\/merge_requests\/(\d+)/u.exec(said);
    if (address) return {number:Number(address[1]),url:address[0],title,message:`MR을 만들었습니다 · #${address[1]} ${title}`};
    if (/Everything up-to-date/iu.test(said)) return {url:newPage(place,baseBranch,{title,body}),open:true,
      message:'새로 Push할 Commit이 없어 Push로는 MR을 만들 수 없습니다. 사이트의 MR 만들기 화면을 열었습니다.'};
    return {url:`${place.web}/-/merge_requests`,open:true,message:'Push했지만 GitLab이 MR 주소를 알려 주지 않았습니다(Push 옵션이 꺼진 서버일 수 있음). 사이트를 열었습니다.'};
  }
  // GitHub over SSH: the branch is pushed first, then its "new pull request" page opens filled in.
  async function createOnPage(repository, info, git, input) {
    const place = await target(repository,info,git);
    const {title,body,baseBranch} = checked(input,place.head);
    return {url:newPage(place,baseBranch,{title,body}),open:true,message:'사이트의 PR 만들기 화면을 제목·설명을 채워 열었습니다. 사이트에서 만들기를 누르세요.'};
  }

  // What a new one would say: the commits of this branch not on the target (its oldest subject as the title).
  async function suggestion(repository, git, place, defaultBranch) {
    const range = defaultBranch ? [`refs/remotes/${place.remoteName}/${defaultBranch}..HEAD`] : ['-1'];
    const subjects = await git(repository,['log','--no-merges','--format=%s','-n','30',...range]).then(out=>out.toString().split('\n').filter(Boolean),()=>[]);
    return {title:subjects.at(-1) ?? '',body:subjects.length > 1 ? subjects.reverse().map(line=>`- ${line}`).join('\n') : '',commits:subjects.length};
  }
  // The label for the Git panel's button, from the remote alone (no request to the host): PR, MR, PR/MR, or null.
  // Reused until the repository's .git/config (where the remotes are) changes or a token is saved.
  const hints = new Map();
  let tokensVersion = 0;
  async function hint(repository, git) {
    const config = await stat(path.join(repository,'.git','config')).catch(()=>null);
    const stamp = config ? `${config.mtimeMs}:${config.size}:${tokensVersion}` : null;
    const kept = hints.get(repository);
    if (stamp && kept?.stamp === stamp) return kept.value;
    const value = await readHint(repository,git);
    if (stamp) hints.set(repository,{stamp,value});
    return value;
  }
  async function readHint(repository, git) {
    const remotes = (await git(repository,['remote']).catch(()=>'')).toString().split('\n').filter(Boolean);
    const remoteName = remotes.includes('origin') ? 'origin' : remotes[0];
    if (!remoteName) return null;
    const remote = parseRemote((await git(repository,['remote','get-url','--',remoteName]).catch(()=>'')).toString().trim());
    if (!remote) return null;
    const kind = hostKind(remote.host,(await saved().catch(()=>({})))[remote.host]?.kind);
    return kind === 'gitlab' ? 'MR' : kind === 'github' ? 'PR' : 'PR/MR';
  }

  async function status(repository, info, git) {
    const place = await target(repository,info,git);
    const targets = info.remote.filter(item=>item.remote === place.remoteName).map(item=>item.name).filter(name=>name !== 'HEAD');
    const base = {kind:place.kind,host:place.remote.host,project:place.remote.project,web:place.web,remote:place.remoteName,
      branch:info.branch,head:place.head,label:place.kind === 'gitlab' ? 'MR' : place.kind === 'github' ? 'PR' : 'PR/MR',targets};
    const guess = targets.find(name=>name === 'main') ?? targets.find(name=>name === 'master') ?? targets.find(name=>name === 'develop') ?? null;
    const ssh = place.remote.ssh;
    if (!place.kind) return {...base,ssh,auth:null,open:[],message:'이 주소가 GitHub인지 GitLab인지 알 수 없습니다. 종류를 고르세요.'};
    const secret = await token(place,repository);
    // Without a login to use, nothing is asked for: GitLab makes the MR with the Push itself, GitHub's page opens filled in.
    const listPage = place.kind === 'gitlab' ? `${place.web}/-/merge_requests` : `${place.web}/pulls`;
    if (!secret) return {...base,ssh,auth:null,open:[],defaultBranch:guess,suggest:await suggestion(repository,git,place,guess),newPage:newPage(place,guess),listPage,
      via:place.kind === 'gitlab' ? 'push' : 'page'};
    const [about,items] = place.kind === 'github'
      ? await Promise.all([call(place,secret,'GET',`/repos/${place.remote.project}`),call(place,secret,'GET',`/repos/${place.remote.project}/pulls?state=open&per_page=30`)])
      : await Promise.all([call(place,secret,'GET',`/projects/${project(place)}`),call(place,secret,'GET',`/projects/${project(place)}/merge_requests?state=opened&per_page=30&order_by=updated_at`)]);
    const open = (Array.isArray(items) ? items : []).map(item=>shape(place,item));
    const defaultBranch = about?.default_branch ?? guess;
    return {...base,ssh,listPage,auth:secret.source,defaultBranch,open,suggest:await suggestion(repository,git,place,defaultBranch),
      current:open.find(item=>item.source === place.head) ?? null,newPage:newPage(place,defaultBranch)};
  }

  async function create(repository, info, git, input) {
    const place = await target(repository,info,git);
    if (!place.kind) throw new Error('GitHub인지 GitLab인지 먼저 고르세요.');
    const secret = await token(place,repository);
    if (!secret) throw new Error('이 PC의 로그인 정보를 찾지 못했습니다.');
    const {title,body,baseBranch,draft} = checked(input,place.head);
    const made = place.kind === 'github'
      ? await call(place,secret,'POST',`/repos/${place.remote.project}/pulls`,{title,body,head:place.head,base:baseBranch,draft})
      : await call(place,secret,'POST',`/projects/${project(place)}/merge_requests`,{source_branch:place.head,target_branch:baseBranch,
        title:draft && !/^draft:/iu.test(title) ? `Draft: ${title}` : title,description:body});
    const item = shape(place,made ?? {});
    return {...item,message:`${place.kind === 'github' ? 'PR' : 'MR'}을 만들었습니다 · #${item.number} ${item.title}`};
  }

  // The title, description and target of a new one (before anything is pushed).
  function checked(input, head) {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    const body = typeof input.body === 'string' ? input.body.trim() : '';
    const baseBranch = typeof input.base === 'string' ? input.base.trim() : '';
    if (!title || title.length > 250 || /[\x00-\x1f]/u.test(title)) throw new Error('제목을 한 줄로 250자까지 입력하세요.');
    if (body.length > 60000) throw new Error('설명이 너무 깁니다.');
    if (!baseBranch || baseBranch.length > 250 || /[\x00-\x20~^:?*[\\]/u.test(baseBranch)) throw new Error('대상 브랜치를 고르세요.');
    if (baseBranch === head) throw new Error('현재 브랜치와 다른 대상 브랜치를 고르세요.');
    const draft = input.draft === true;
    return {title,body,baseBranch,draft};
  }

  // Which site a host is, when its name says neither (GitHub or GitLab). Nothing else is kept: never a token.
  async function saveKind(repository, info, git, input) {
    const place = await target(repository,info,git);
    if (!kinds.includes(input.kind)) throw new Error('GitHub인지 GitLab인지 고르세요.');
    const entries = await saved();
    entries[place.remote.host] = {kind:input.kind};
    await keep(entries);
    return {message:`${place.remote.host}을(를) ${input.kind === 'gitlab' ? 'GitLab' : 'GitHub'}으로 기억합니다.`};
  }

  // What a new PR/MR would carry: the files changed on this branch since it left the target (target...HEAD, as the
  // site shows it), with lines added and removed, and the commits; one file's diff on request.
  async function targetRef(repository, info, git, base) {
    const place = await target(repository,info,git);
    const name = typeof base === 'string' ? base : '';
    if (!info.remote.some(item=>item.remote === place.remoteName && item.name === name)) throw new Error('대상 브랜치를 원격 브랜치 목록에서 고르세요.');
    return `refs/remotes/${place.remoteName}/${name}`;
  }
  // head: an open PR/MR's source branch, read from this PC's copy of the remote (no request to the site); without
  // it, the current branch.
  async function headRef(repository, info, git, head) {
    if (head === undefined || head === null || head === '') return 'HEAD';
    const place = await target(repository,info,git);
    if (typeof head !== 'string' || !info.remote.some(item=>item.remote === place.remoteName && item.name === head))
      throw new Error(`${String(head).slice(0,120)} 브랜치가 이 PC에 없습니다. 브랜치 관리에서 Fetch한 뒤 다시 보세요.`);
    return `refs/remotes/${place.remoteName}/${head}`;
  }
  async function changes(repository, info, git, base, head) {
    const ref = await targetRef(repository,info,git,base);
    const tip = await headRef(repository,info,git,head);
    const [status,counts,log] = await Promise.all([
      git(repository,['diff','--name-status','--no-renames','-z',`${ref}...${tip}`],8*1024*1024,30000),
      git(repository,['diff','--numstat','--no-renames','-z',`${ref}...${tip}`],8*1024*1024,30000),
      git(repository,['log','--no-merges','--format=%s','-n','200',`${ref}..${tip}`],1024*1024,30000),
    ]);
    const lines = new Map();
    for (const row of counts.toString('utf8').split('\0')) {
      const match = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/u.exec(row);
      if (match) lines.set(match[3],match[1] === '-' ? null : {added:Number(match[1]),removed:Number(match[2])});
    }
    const parts = status.toString('utf8').split('\0');
    const files = [];
    for (let index = 0; index + 1 < parts.length; index += 2) {
      const path = parts[index + 1];
      files.push({status:parts[index].slice(0,1),path,...(lines.get(path) ?? {binary:true})});
    }
    const commits = log.toString('utf8').split('\n').filter(Boolean);
    // paths: every changed file (added, changed, deleted), for 변경 파일 목록 복사 before a PR/MR (the list shows 300).
    return {base,head:head || null,files:files.slice(0,300),paths:files.slice(0,20000).map(file=>file.path),total:files.length,commits:commits.length,
      added:files.reduce((sum,file)=>sum + (file.added ?? 0),0),removed:files.reduce((sum,file)=>sum + (file.removed ?? 0),0)};
  }
  async function fileDiff(repository, info, git, base, name, head) {
    const ref = await targetRef(repository,info,git,base);
    const tip = await headRef(repository,info,git,head);
    if (typeof name !== 'string' || !name || name.length > 1000) throw new Error('파일을 고르세요.');
    // The file where the branch left the target (merge base, as the site compares) and at the branch's tip, drawn like
    // the Git panel's own comparison (변경점만 / 전체 파일).
    const fork = (await git(repository,['merge-base',ref,tip],4096,30000)).toString().trim();
    if (!/^[0-9a-f]{40,64}$/u.test(fork)) throw new Error('두 브랜치의 공통 Commit을 찾지 못했습니다.');
    const limit = 512 * 1024;
    const read = async commit => {
      const size = Number((await git(repository,['cat-file','-s',`${commit}:${name}`],1024,30000).catch(()=>'')).toString());
      if (!Number.isInteger(size) || (size === 0 && !(await git(repository,['cat-file','-e',`${commit}:${name}`],1024,30000).then(()=>true,()=>false)))) return null;
      if (size > limit) return {large:true};
      const bytes = await git(repository,['cat-file','-p',`${commit}:${name}`],limit + 1024,30000);
      if (bytes.includes(0)) return {binary:true};
      try { return {text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)}; } catch { return {binary:true}; }
    };
    const [before,after] = await Promise.all([read(fork),read(tip)]);
    if (!before && !after) throw new Error('파일을 찾지 못했습니다.');
    if (before?.large || after?.large || before?.binary || after?.binary) return {path:name,unavailable:true,large:Boolean(before?.large || after?.large)};
    return {path:name,before:before?.text ?? '',after:after?.text ?? '',added:!before,deleted:!after};
  }

  // A link may be opened only on the host of this repository.
  async function link(repository, info, git, url) {
    const place = await target(repository,info,git);
    let parsed;
    try { parsed = new URL(String(url)); } catch { throw new Error('링크를 확인하세요.'); }
    if (parsed.origin !== new URL(place.origin).origin) throw new Error('이 저장소 사이트의 링크만 열 수 있습니다.');
    return parsed.href;
  }

  return {status,create,saveKind,link,target,checked,hint,changes,fileDiff,mode,createByPush,createOnPage};
}

// This PC user's Git login for the host (what `git pull`/`git push` over HTTPS use: Git Credential Manager, the
// keychain, a credential store), read with `git credential fill` in the repository. Never a prompt or a login window:
// with nothing stored it simply finds nothing. The password of that login is the site's token (GCM keeps an OAuth
// token or a personal access token there).
export async function gitLogin(repository, remote) {
  const host = remote.port ? `${remote.host}:${remote.port}` : remote.host;
  const env = {...Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/iu.test(key))),
    GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never',GIT_ASKPASS:'',SSH_ASKPASS:'',SSH_ASKPASS_REQUIRE:'never',LC_ALL:'C'};
  const output = await new Promise((resolve,reject)=>{
    const child = spawn(gitProgram(),['-c','credential.interactive=never','-c','core.askPass=','-C',repository,'credential','fill'],
      {env,windowsHide:true,stdio:['pipe','pipe','ignore']});
    let text = '';
    const timer = setTimeout(()=>{ child.kill(); reject(new Error('timeout')); },8000);
    child.stdout.on('data',chunk=>{ text += chunk; if (text.length > 64 * 1024) child.kill(); });
    child.once('error',error=>{ clearTimeout(timer); reject(error); });
    child.once('close',code=>{ clearTimeout(timer); code === 0 ? resolve(text) : reject(new Error('no login')); });
    child.stdin.end(`protocol=https\nhost=${host}\n\n`);
  });
  const password = /^password=(.+)$/mu.exec(output)?.[1]?.trim();
  return password && /^[\x21-\x7e]{8,2000}$/u.test(password) ? password : null;
}

// gh or glab, when installed and signed in to that host (no window, no prompt).
async function commandLineToken(kind, host) {
  const [command,args] = kind === 'github' ? ['gh',['auth','token','--hostname',host]] : ['glab',['config','get','token','--host',host]];
  const {stdout} = await exec(command,args,{timeout:5000,windowsHide:true,env:{...process.env,GH_PROMPT_DISABLED:'1',NO_COLOR:'1'}});
  const value = stdout.toString().trim();
  return /^[\w.-]{10,400}$/u.test(value) ? value : null;
}
