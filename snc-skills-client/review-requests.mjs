// Pull requests (GitHub) and merge requests (GitLab) for the repository shown in the Git panel.
// - The host comes from the branch's remote URL: github.com or GitHub Enterprise (/api/v3), GitLab.com or a
//   self-hosted GitLab (/api/v4). For a host whose name says neither, the kind is chosen when a token is saved.
// - A token is looked for in this order: one saved in the app for that host (sealed by the OS key store),
//   GH_TOKEN/GITHUB_TOKEN or GITLAB_TOKEN, then the gh or glab command line when it is signed in. A token is only ever
//   sent to the host it belongs to, and never back to the screen.
// - Without a token the open requests cannot be listed, but the page that creates one opens in the browser.
import {execFile} from 'node:child_process';
import {mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';

const exec = promisify(execFile);
const kinds = ['github','gitlab'];

/** {protocol, host, port, project} for an https, ssh or scp-like (git@host:group/repo.git) remote URL; null otherwise. */
export function parseRemote(url) {
  const text = String(url ?? '').trim();
  const clean = project => project.replace(/\.git$/u,'').replace(/\/+$/u,'');
  let match = /^(https?):\/\/(?:[^@/]+@)?([^/:]+)(?::(\d+))?\/(.+)$/u.exec(text);
  if (match) return valid({protocol:match[1],host:match[2].toLowerCase(),port:match[3] ?? '',project:clean(match[4])});
  match = /^ssh:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/u.exec(text);
  if (match) return valid({protocol:'https',host:match[1].toLowerCase(),port:'',project:clean(match[2])});
  match = /^(?:[^@/\s]+@)?([^/:\s]+):(?!\/)(.+)$/u.exec(text);
  if (match && match[1].includes('.')) return valid({protocol:'https',host:match[1].toLowerCase(),port:'',project:clean(match[2])});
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

export function createReviewRequests({store, seal = text => 'local:' + text, unseal = text => text.replace(/^local:/u,''),
  fetch = globalThis.fetch, env = process.env, cliToken = commandLineToken} = {}) {
  const file = store ? path.join(store,'review-tokens.json') : null;
  async function saved() {
    if (!file) return {};
    try { return JSON.parse(await readFile(file,'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
  }
  async function keep(entries) {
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
  async function token(place) {
    const entry = place.entries[place.remote.host];
    if (entry?.token) return {value:unseal(entry.token),source:'saved'};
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
    if (response.status === 401) throw new Error('토큰이 맞지 않거나 만료되었습니다. 새 토큰을 저장하세요.');
    if (response.status === 403) throw new Error(`이 토큰으로는 할 수 없습니다(권한 부족). ${detail}`.trim());
    if (response.status === 404) throw new Error(`저장소를 찾을 수 없습니다. 주소와 토큰의 저장소 접근 권한을 확인하세요.`);
    throw new Error(`${place.kind === 'github' ? 'GitHub' : 'GitLab'} 응답 ${response.status}: ${detail || '요청을 처리하지 못했습니다.'}`);
  }
  const project = place => encodeURIComponent(place.remote.project);
  const shape = (place, item) => place.kind === 'github'
    ? {number:item.number,title:item.title,url:item.html_url,source:item.head?.ref,target:item.base?.ref,author:item.user?.login,draft:Boolean(item.draft),updated:item.updated_at}
    : {number:item.iid,title:item.title,url:item.web_url,source:item.source_branch,target:item.target_branch,author:item.author?.username,draft:Boolean(item.draft ?? item.work_in_progress),updated:item.updated_at};
  // The page that creates one in the browser (no token needed there).
  const newPage = (place, target) => { const base = target === place.head ? null : target; return place.kind === 'gitlab'
    ? `${place.web}/-/merge_requests/new?${new URLSearchParams({'merge_request[source_branch]':place.head,...(base ? {'merge_request[target_branch]':base} : {})})}`
    : `${place.web}/compare/${base ? encodeURIComponent(base) + '...' : ''}${encodeURIComponent(place.head)}?expand=1`; };

  // What a new one would say: the commits of this branch not on the target (its oldest subject as the title).
  async function suggestion(repository, git, place, defaultBranch) {
    const range = defaultBranch ? [`refs/remotes/${place.remoteName}/${defaultBranch}..HEAD`] : ['-1'];
    const subjects = await git(repository,['log','--no-merges','--format=%s','-n','30',...range]).then(out=>out.toString().split('\n').filter(Boolean),()=>[]);
    return {title:subjects.at(-1) ?? '',body:subjects.length > 1 ? subjects.reverse().map(line=>`- ${line}`).join('\n') : '',commits:subjects.length};
  }
  // The label for the Git panel's button, from the remote alone (no request to the host): PR, MR, PR/MR, or null.
  async function hint(repository, git) {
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
    if (!place.kind) return {...base,auth:null,open:[],message:'이 주소가 GitHub인지 GitLab인지 알 수 없습니다. 종류를 고르고 토큰을 저장하세요.'};
    const secret = await token(place);
    if (!secret) return {...base,auth:null,open:[],defaultBranch:guess,suggest:await suggestion(repository,git,place,guess),newPage:newPage(place,guess)};
    const [about,items] = place.kind === 'github'
      ? await Promise.all([call(place,secret,'GET',`/repos/${place.remote.project}`),call(place,secret,'GET',`/repos/${place.remote.project}/pulls?state=open&per_page=30`)])
      : await Promise.all([call(place,secret,'GET',`/projects/${project(place)}`),call(place,secret,'GET',`/projects/${project(place)}/merge_requests?state=opened&per_page=30&order_by=updated_at`)]);
    const open = (Array.isArray(items) ? items : []).map(item=>shape(place,item));
    const defaultBranch = about?.default_branch ?? guess;
    return {...base,auth:secret.source,defaultBranch,open,suggest:await suggestion(repository,git,place,defaultBranch),
      current:open.find(item=>item.source === place.head) ?? null,newPage:newPage(place,defaultBranch)};
  }

  async function create(repository, info, git, input) {
    const place = await target(repository,info,git);
    if (!place.kind) throw new Error('GitHub인지 GitLab인지 먼저 고르고 토큰을 저장하세요.');
    const secret = await token(place);
    if (!secret) throw new Error('토큰이 없습니다. 토큰을 저장하거나 브라우저에서 만드세요.');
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

  async function saveToken(repository, info, git, input) {
    const place = await target(repository,info,git);
    const entries = await saved();
    if (input.remove === true) {
      delete entries[place.remote.host];
      await keep(entries);
      return {message:`${place.remote.host} 토큰을 지웠습니다.`};
    }
    const kind = kinds.includes(input.kind) ? input.kind : place.kind;
    if (!kind) throw new Error('GitHub인지 GitLab인지 고르세요.');
    const value = typeof input.token === 'string' ? input.token.trim() : '';
    if (!value) throw new Error('토큰을 입력하세요.');
    if (value.length > 400 || /\s/u.test(value)) throw new Error('토큰 형식을 확인하세요.');
    entries[place.remote.host] = {kind,token:seal(value)};
    await keep(entries);
    return {message:`${place.remote.host} 토큰을 저장했습니다.`};
  }

  // What a new PR/MR would carry: the files changed on this branch since it left the target (target...HEAD, as the
  // site shows it), with lines added and removed, and the commits; one file's diff on request.
  async function targetRef(repository, info, git, base) {
    const place = await target(repository,info,git);
    const name = typeof base === 'string' ? base : '';
    if (!info.remote.some(item=>item.remote === place.remoteName && item.name === name)) throw new Error('대상 브랜치를 원격 브랜치 목록에서 고르세요.');
    return `refs/remotes/${place.remoteName}/${name}`;
  }
  async function changes(repository, info, git, base) {
    const ref = await targetRef(repository,info,git,base);
    const [status,counts,log] = await Promise.all([
      git(repository,['diff','--name-status','--no-renames','-z',`${ref}...HEAD`],8*1024*1024,30000),
      git(repository,['diff','--numstat','--no-renames','-z',`${ref}...HEAD`],8*1024*1024,30000),
      git(repository,['log','--no-merges','--format=%s','-n','200',`${ref}..HEAD`],1024*1024,30000),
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
    return {base,files:files.slice(0,300),total:files.length,commits:commits.length,
      added:files.reduce((sum,file)=>sum + (file.added ?? 0),0),removed:files.reduce((sum,file)=>sum + (file.removed ?? 0),0)};
  }
  async function fileDiff(repository, info, git, base, name) {
    const ref = await targetRef(repository,info,git,base);
    if (typeof name !== 'string' || !name || name.length > 1000) throw new Error('파일을 고르세요.');
    const output = await git(repository,['diff','--no-renames','--no-color',`${ref}...HEAD`,'--',name],2*1024*1024,30000);
    const text = output.toString('utf8');
    return {path:name,diff:text.length > 256 * 1024 ? text.slice(0,256 * 1024) : text,cut:text.length > 256 * 1024};
  }

  // A link may be opened only on the host of this repository.
  async function link(repository, info, git, url) {
    const place = await target(repository,info,git);
    let parsed;
    try { parsed = new URL(String(url)); } catch { throw new Error('링크를 확인하세요.'); }
    if (parsed.origin !== new URL(place.origin).origin) throw new Error('이 저장소 사이트의 링크만 열 수 있습니다.');
    return parsed.href;
  }

  return {status,create,saveToken,link,target,checked,hint,changes,fileDiff};
}

// gh or glab, when installed and signed in to that host (no window, no prompt).
async function commandLineToken(kind, host) {
  const [command,args] = kind === 'github' ? ['gh',['auth','token','--hostname',host]] : ['glab',['config','get','token','--host',host]];
  const {stdout} = await exec(command,args,{timeout:5000,windowsHide:true,env:{...process.env,GH_PROMPT_DISABLED:'1',NO_COLOR:'1'}});
  const value = stdout.toString().trim();
  return /^[\w.-]{10,400}$/u.test(value) ? value : null;
}
