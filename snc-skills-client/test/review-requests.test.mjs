import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createFileChanges} from '../file-changes.mjs';
import {hostKind,parseRemote} from '../review-requests.mjs';

test('remote URLs of GitHub and GitLab are read (https, ssh, scp-like, nested groups); local paths are not', () => {
  assert.deepEqual(parseRemote('https://github.com/acme/app.git'),{protocol:'https',host:'github.com',port:'',project:'acme/app',ssh:false});
  assert.deepEqual(parseRemote('https://user:secret@GitLab.example.com:8443/group/sub/app'),{protocol:'https',host:'gitlab.example.com',port:'8443',project:'group/sub/app',ssh:false});
  assert.deepEqual(parseRemote('git@github.com:acme/app.git'),{protocol:'https',host:'github.com',port:'',project:'acme/app',ssh:true});
  assert.deepEqual(parseRemote('ssh://git@gitlab.com:22/group/app.git'),{protocol:'https',host:'gitlab.com',port:'',project:'group/app',ssh:true});
  assert.equal(parseRemote('/srv/git/app.git'),null);
  assert.equal(parseRemote('C:/work/app'),null);
  assert.equal(parseRemote('https://github.com/only-owner'),null);
  assert.equal(hostKind('github.com'),'github');
  assert.equal(hostKind('github.acme.co.kr'),'github');
  assert.equal(hostKind('gitlab.acme.co.kr'),'gitlab');
  assert.equal(hostKind('git.acme.co.kr'),null);
  assert.equal(hostKind('git.acme.co.kr','gitlab'),'gitlab');
});

// A repository whose origin reads as a GitHub or GitLab address but pushes to a local bare repository, and a stand-in
// for the host's API that records what it was asked.
async function setup(t, url, {env = {}, cli = null, login = null} = {}) {
  const temp = await mkdtemp(path.join(os.tmpdir(),'snc-reviews-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const root = path.join(temp,'project'), bare = path.join(temp,'remote.git');
  await mkdir(root);
  const git = (...args)=>execFileSync('git',['-C',root,...args],{stdio:'pipe'}).toString().trim();
  execFileSync('git',['init','-q','--bare','-b','main',bare]);
  git('init','-q','-b','main');
  git('config','user.name','SNC test'); git('config','user.email','test@example.invalid'); git('config','commit.gpgSign','false');
  await writeFile(path.join(root,'a.txt'),'one\n');
  git('add','a.txt'); git('commit','-qm','base');
  git('remote','add','origin',url);
  git('config','remote.origin.pushurl',bare);
  git('push','-q','-u','origin','main');
  // This PC user's Git login, as git credential fill finds it: none here (no helper from the computer's own
  // settings), or a stand-in helper that answers with one.
  git('config','credential.helper','');
  if (login) git('config','--add','credential.helper',`!f() { cat >/dev/null; echo username=someone; echo password=${login}; }; f`);
  const calls = [];
  const answers = [];
  const fetch = async (address, init) => {
    calls.push({url:address,method:init.method,headers:init.headers,body:init.body ? JSON.parse(init.body) : null});
    const [status,body] = answers.shift() ?? [200,{}];
    return new Response(JSON.stringify(body),{status});
  };
  const opened = [];
  const store = path.join(temp,'state');
  const changes = createFileChanges(store,async()=>root,{
    reviews:{fetch,env,cliToken:async()=>cli},
    openExternal:async address=>{opened.push(address);}});
  let {version} = await changes('choose');
  const act = async (action, input = {}) => {
    const result = await changes(action,{version,...input});
    ({version} = await changes('list'));
    return result;
  };
  return {root,git,bare,calls,answers,opened,store,act};
}

test('GitHub: open pull requests are listed with the token of gh; a new one pushes the branch first and is linked', async t => {
  const {git,bare,calls,answers,opened,act} = await setup(t,'https://github.com/acme/app.git',{cli:'gho_fromcommandline'});
  answers.push([200,{default_branch:'main'}],[200,[
    {number:7,title:'Other work',html_url:'https://github.com/acme/app/pull/7',head:{ref:'other'},base:{ref:'main'},user:{login:'kim'},draft:false,updated_at:'2026-12-14T00:00:00Z'}]]);
  const listed = await act('reviews');
  assert.equal(listed.kind,'github'); assert.equal(listed.label,'PR'); assert.equal(listed.auth,'gh');
  assert.equal(listed.defaultBranch,'main');
  assert.deepEqual(listed.open.map(item=>[item.number,item.source,item.author]),[[7,'other','kim']]);
  assert.equal(listed.current,null);
  assert.equal(calls[1].url,'https://api.github.com/repos/acme/app/pulls?state=open&per_page=30');
  assert.equal(calls[1].headers.Authorization,'Bearer gho_fromcommandline');

  // A branch that is only here: Create pushes it (and links it) before asking GitHub.
  git('switch','-qc','feature/login');
  await writeFile(path.join(git('rev-parse','--show-toplevel'),'b.txt'),'two\n');
  git('add','b.txt'); git('commit','-qm','login screen');
  // What it would carry against the target, as the site shows it (target...HEAD), and one file's diff.
  await writeFile(path.join(git('rev-parse','--show-toplevel'),'a.txt'),'one\nmore\n');
  git('add','a.txt'); git('commit','-qm','more lines');
  const carried = await act('review-changes',{base:'main'});
  assert.deepEqual(carried.files.map(file=>[file.status,file.path,file.added,file.removed]),[['M','a.txt',1,0],['A','b.txt',1,0]]);
  assert.deepEqual([carried.commits,carried.total,carried.added,carried.removed],[2,2,2,0]);
  // 변경 파일 목록 복사: every path (also beyond the 300 shown).
  assert.deepEqual(carried.paths,['a.txt','b.txt']);
  // A file as it was where the branch left the target and at the branch's tip (drawn like the Git panel's comparison).
  assert.deepEqual(await act('review-file',{base:'main',path:'a.txt'}),{path:'a.txt',before:'one\n',after:'one\nmore\n',added:false,deleted:false});
  assert.deepEqual(await act('review-file',{base:'main',path:'b.txt'}),{path:'b.txt',before:'',after:'two\n',added:true,deleted:false});
  await assert.rejects(act('review-changes',{base:'no-such-branch'}),/원격 브랜치 목록/u);
  // An open PR/MR's own changes: its source branch from this PC's copy of the remote, not the current branch.
  git('push','-q','origin','HEAD:refs/heads/other'); // updates this PC's origin/other too
  const other = await act('review-changes',{base:'main',head:'other'});
  assert.deepEqual([other.head,other.total,other.commits],['other',2,2]);
  assert.deepEqual((await act('review-file',{base:'main',head:'other',path:'a.txt'})).after,'one\nmore\n');
  await assert.rejects(act('review-changes',{base:'main',head:'not-fetched'}),/이 PC에 없습니다/u);
  await assert.rejects(act('review-create',{expectedBranch:'feature/login',title:'',base:'main'}),/제목/u);
  answers.push([201,{number:8,title:'Login screen',html_url:'https://github.com/acme/app/pull/8',head:{ref:'feature/login'},base:{ref:'main'},user:{login:'me'},draft:true}]);
  const made = await act('review-create',{expectedBranch:'feature/login',title:'Login screen',body:'- login screen',base:'main',draft:true});
  assert.equal(made.number,8);
  assert.match(made.message,/푸시했습니다.*PR을 만들었습니다 · #8/su);
  assert.equal(execFileSync('git',['-C',bare,'rev-parse','feature/login']).toString().trim(),git('rev-parse','HEAD'));
  assert.equal(git('rev-parse','--abbrev-ref','@{upstream}'),'origin/feature/login');
  const post = calls.at(-1);
  assert.equal(post.method,'POST');
  assert.equal(post.url,'https://api.github.com/repos/acme/app/pulls');
  assert.deepEqual(post.body,{title:'Login screen',body:'- login screen',head:'feature/login',base:'main',draft:true});

  // Links open in the system browser only on the repository's host.
  await act('review-open',{url:'https://github.com/acme/app/pull/8'});
  assert.deepEqual(opened,['https://github.com/acme/app/pull/8']);
  await assert.rejects(act('review-open',{url:'https://evil.example/acme'}),/이 저장소 사이트의 링크만/u);
  await assert.rejects(act('review-open',{url:'javascript:alert(1)'}),/이 저장소 사이트의 링크만|링크를 확인/u);
});

test('GitLab (self-hosted, nested group): this PC user\'s Git login is used, only there, never kept or shown, and a merge request is created', async t => {
  if (process.platform === 'win32') return t.skip('shell credential helper');
  const {calls,answers,store,act} = await setup(t,'git@git.acme.co.kr:team/web/app.git',{login:'glpat-abc1234567'});
  // A host whose name says neither: only which site it is is chosen; nothing is asked of the host before that.
  const unknown = await act('reviews');
  assert.equal(unknown.kind,null);
  assert.equal(calls.length,0);
  await assert.rejects(act('review-kind',{}),/GitHub인지 GitLab인지/u);
  await act('review-kind',{kind:'gitlab'});
  answers.push([200,{default_branch:'develop'}],[200,[]]);
  const listed = await act('reviews');
  assert.equal(listed.kind,'gitlab'); assert.equal(listed.label,'MR'); assert.equal(listed.auth,'os');
  assert.ok(!JSON.stringify(listed).includes('glpat'),'the login never goes back to the screen');
  assert.ok(!(await readFile(path.join(store,'review-tokens.json'),'utf8')).includes('glpat'),'and is never kept by the app');
  assert.equal(calls[0].url,'https://git.acme.co.kr/api/v4/projects/team%2Fweb%2Fapp');
  assert.equal(calls[0].headers.Authorization,'Bearer glpat-abc1234567');
  assert.match(listed.newPage,/^https:\/\/git\.acme\.co\.kr\/team\/web\/app\/-\/merge_requests\/new\?/u);
  answers.push([201,{iid:3,title:'Draft: Fix',web_url:'https://git.acme.co.kr/team/web/app/-/merge_requests/3',source_branch:'main',target_branch:'develop',draft:true}]);
  const made = await act('review-create',{expectedBranch:'main',title:'Fix',body:'why',base:'develop',draft:true});
  assert.equal(made.number,3);
  assert.match(made.message,/^MR을 만들었습니다 · #3/u, 'nothing to push: main is on the remote already');
  assert.deepEqual(calls.at(-1).body,{source_branch:'main',target_branch:'develop',title:'Draft: Fix',description:'why'});
  // Errors of the host read plainly.
  answers.push([401,{message:'401 Unauthorized'}]);
  await assert.rejects(act('reviews'),/로그인 정보가 맞지 않거나/u);
});

test('a token kept by an earlier version is removed and never used', async t => {
  const {store,calls,act} = await setup(t,'https://gitlab.com/group/app.git');
  const {mkdir:makeFolder} = await import('node:fs/promises');
  await makeFolder(store,{recursive:true});
  await writeFile(path.join(store,'review-tokens.json'),JSON.stringify({'gitlab.com':{kind:'gitlab',token:'local:old-token-123'}}));
  const listed = await act('reviews');
  assert.equal(listed.auth,null);
  assert.equal(calls.length,0);
  assert.deepEqual(JSON.parse(await readFile(path.join(store,'review-tokens.json'),'utf8')),{'gitlab.com':{kind:'gitlab'}});
});

test('without a login of this PC user nothing is asked for: the open ones are on the site, and GitLab\'s MR is made by the Push', async t => {
  const {calls,act} = await setup(t,'https://gitlab.com/group/app.git');
  const listed = await act('reviews');
  assert.equal(listed.auth,null);
  assert.equal(listed.via,'push');
  assert.equal(listed.listPage,'https://gitlab.com/group/app/-/merge_requests');
  assert.equal(calls.length,0);
  assert.equal(listed.newPage,'https://gitlab.com/group/app/-/merge_requests/new?merge_request%5Bsource_branch%5D=main');
  // This stand-in remote does not take push options, so the Push (and the MR) is refused plainly.
  await assert.rejects(act('review-create',{expectedBranch:'main',title:'x',base:'develop'}),/Push하지 못해 만들지 않았습니다/u);
});

test('GitLab over SSH needs no token: the Push itself makes the MR (push options), and with nothing new the filled page opens', async t => {
  if (process.platform === 'win32') return t.skip('shell hook');
  const {chmod,readFile} = await import('node:fs/promises');
  const {git,bare,calls,opened,act} = await setup(t,'git@gitlab.example.com:team/app.git');
  // The remote stands in for GitLab: it takes push options and answers with the new MR's address.
  execFileSync('git',['-C',bare,'config','receive.advertisePushOptions','true']);
  const hook = path.join(bare,'hooks','post-receive');
  await writeFile(hook,`#!/bin/sh\ni=0\nwhile [ $i -lt "\${GIT_PUSH_OPTION_COUNT:-0}" ]; do eval "echo \\"\\$GIT_PUSH_OPTION_$i\\"" >> "${bare}/options.txt"; i=$((i+1)); done\necho "View merge request for feature/pay:"\necho "  https://gitlab.example.com/team/app/-/merge_requests/9"\n`);
  await chmod(hook,0o755);
  const listed = await act('reviews');
  assert.equal(listed.kind,'gitlab');
  assert.equal(listed.ssh,true);
  assert.equal(listed.auth,null);
  assert.equal(listed.via,'push');
  assert.equal(listed.listPage,'https://gitlab.example.com/team/app/-/merge_requests');
  assert.equal(calls.length,0,'nothing is asked of the site');
  git('switch','-qc','feature/pay');
  await writeFile(path.join(git('rev-parse','--show-toplevel'),'pay.txt'),'pay\n');
  git('add','pay.txt'); git('commit','-qm','pay');
  const made = await act('review-create',{expectedBranch:'feature/pay',title:'결제 추가',body:'- 결제\n- 화면',base:'main',draft:true});
  assert.equal(made.number,9);
  assert.equal(made.url,'https://gitlab.example.com/team/app/-/merge_requests/9');
  assert.match(made.message,/^MR을 만들었습니다 · #9/u);
  assert.deepEqual((await readFile(path.join(bare,'options.txt'),'utf8')).trim().split('\n'),
    ['merge_request.create','merge_request.target=main','merge_request.title=결제 추가','merge_request.description=- 결제<br>- 화면','merge_request.draft']);
  assert.equal(execFileSync('git',['-C',bare,'rev-parse','feature/pay']).toString().trim(),git('rev-parse','HEAD'));
  assert.equal(git('rev-parse','--abbrev-ref','@{upstream}'),'origin/feature/pay');
  assert.deepEqual(opened,[]);
  // Nothing new to push: GitLab cannot make it with the Push, so its page opens filled in.
  const again = await act('review-create',{expectedBranch:'feature/pay',title:'다시',base:'main'});
  assert.match(again.message,/Push할 Commit이 없어/u);
  assert.equal(opened.length,1);
  const page = new URL(opened[0]);
  assert.equal(page.origin + page.pathname,'https://gitlab.example.com/team/app/-/merge_requests/new');
  assert.equal(page.searchParams.get('merge_request[title]'),'다시');
  assert.equal(page.searchParams.get('merge_request[target_branch]'),'main');
});

test('GitHub over SSH needs no token: the branch is pushed and its new pull request page opens filled in', async t => {
  const {git,bare,calls,opened,act} = await setup(t,'git@github.com:acme/app.git');
  const listed = await act('reviews');
  assert.deepEqual([listed.kind,listed.ssh,listed.auth,listed.via],['github',true,null,'page']);
  git('switch','-qc','feature/login');
  await writeFile(path.join(git('rev-parse','--show-toplevel'),'b.txt'),'two\n');
  git('add','b.txt'); git('commit','-qm','login');
  const made = await act('review-create',{expectedBranch:'feature/login',title:'Login',body:'why',base:'main'});
  assert.match(made.message,/푸시했습니다.*PR 만들기 화면/su);
  assert.equal(execFileSync('git',['-C',bare,'rev-parse','feature/login']).toString().trim(),git('rev-parse','HEAD'));
  const page = new URL(opened[0]);
  assert.equal(page.origin + page.pathname,'https://github.com/acme/app/compare/main...feature%2Flogin');
  assert.deepEqual([page.searchParams.get('quick_pull'),page.searchParams.get('title'),page.searchParams.get('body')],['1','Login','why']);
  assert.equal(calls.length,0);
});

test('an SSH host whose name says neither: only GitHub or GitLab is chosen, no token', async t => {
  const {store,calls,act} = await setup(t,'git@git.acme.co.kr:team/app.git');
  const before = await act('reviews');
  assert.deepEqual([before.kind,before.ssh],[null,true]);
  await act('review-kind',{kind:'gitlab'});
  const after = await act('reviews');
  assert.deepEqual([after.kind,after.via,after.auth],['gitlab','push',null]);
  const {readFile} = await import('node:fs/promises');
  assert.deepEqual(JSON.parse(await readFile(path.join(store,'review-tokens.json'),'utf8')),{'git.acme.co.kr':{kind:'gitlab'}});
  assert.equal(calls.length,0);
});
