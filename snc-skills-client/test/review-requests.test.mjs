import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createFileChanges} from '../file-changes.mjs';
import {hostKind,parseRemote} from '../review-requests.mjs';

test('remote URLs of GitHub and GitLab are read (https, ssh, scp-like, nested groups); local paths are not', () => {
  assert.deepEqual(parseRemote('https://github.com/acme/app.git'),{protocol:'https',host:'github.com',port:'',project:'acme/app'});
  assert.deepEqual(parseRemote('https://user:secret@GitLab.example.com:8443/group/sub/app'),{protocol:'https',host:'gitlab.example.com',port:'8443',project:'group/sub/app'});
  assert.deepEqual(parseRemote('git@github.com:acme/app.git'),{protocol:'https',host:'github.com',port:'',project:'acme/app'});
  assert.deepEqual(parseRemote('ssh://git@gitlab.com:22/group/app.git'),{protocol:'https',host:'gitlab.com',port:'',project:'group/app'});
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
async function setup(t, url, {env = {}, cli = null} = {}) {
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
    reviews:{fetch,env,cliToken:async()=>cli,seal:text=>'sealed:'+[...text].reverse().join(''),unseal:text=>[...text.slice(7)].reverse().join('')},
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
  const shown = await act('review-file',{base:'main',path:'a.txt'});
  assert.match(shown.diff,/^\+more$/mu);
  await assert.rejects(act('review-changes',{base:'no-such-branch'}),/원격 브랜치 목록/u);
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

test('GitLab (self-hosted, nested group): a saved token is sealed, used only there, and a merge request is created', async t => {
  const {calls,answers,store,act} = await setup(t,'git@git.acme.co.kr:team/web/app.git');
  // A host whose name says neither: the kind is chosen with the token; without one nothing is asked of the host.
  const unknown = await act('reviews');
  assert.equal(unknown.kind,null);
  assert.equal(calls.length,0);
  await assert.rejects(act('review-token',{token:'glpat-abc1234567'}),/GitHub인지 GitLab인지/u);
  await act('review-token',{kind:'gitlab',token:'glpat-abc1234567'});
  const file = await readFile(path.join(store,'review-tokens.json'),'utf8');
  assert.ok(!file.includes('glpat-abc1234567'),'the token is kept sealed');
  answers.push([200,{default_branch:'develop'}],[200,[]]);
  const listed = await act('reviews');
  assert.equal(listed.kind,'gitlab'); assert.equal(listed.label,'MR'); assert.equal(listed.auth,'saved');
  assert.ok(!JSON.stringify(listed).includes('glpat'),'the token never goes back to the screen');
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
  await assert.rejects(act('reviews'),/토큰이 맞지 않거나/u);
  await act('review-token',{remove:true});
  assert.equal(JSON.parse(await readFile(path.join(store,'review-tokens.json'),'utf8'))['git.acme.co.kr'],undefined);
});

test('without a token the requests are not listed, but the browser page that creates one is given', async t => {
  const {calls,act} = await setup(t,'https://gitlab.com/group/app.git');
  const listed = await act('reviews');
  assert.equal(listed.auth,null);
  assert.equal(calls.length,0);
  assert.equal(listed.newPage,'https://gitlab.com/group/app/-/merge_requests/new?merge_request%5Bsource_branch%5D=main');
  await assert.rejects(act('review-create',{expectedBranch:'main',title:'x',base:'develop'}),/토큰이 없습니다/u);
});
