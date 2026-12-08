import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createFileChanges} from '../file-changes.mjs';
import {compareLines} from '../web/file-changes-view.mjs';

async function setup(t) {
  const temp = await mkdtemp(path.join(os.tmpdir(),'snc-changes-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const root = path.join(temp,'project');
  await mkdir(root);
  const store = path.join(temp,'state');
  const file = name=>path.join(root,name);
  return {root,store,file,changes:createFileChanges(store,async()=>root)};
}

test('session baseline survives a restart and detects new, modified and deleted files',async t=>{
  const {root,store,file,changes} = await setup(t);
  await writeFile(file('edit.txt'),'line 1\nold\nline 3\n');
  await writeFile(file('deleted.txt'),'original\n');
  assert.equal((await changes('choose')).basis,null);
  await writeFile(file('edit.txt'),'line 1\nbaseline\nline 3\n');
  assert.deepEqual((await changes('start',{id:'session-a'})).files,[]);
  await writeFile(file('edit.txt'),'line 1\nchanged\nline 3\n');
  await writeFile(file('added.txt'),'new file\n');
  await writeFile(file('.env'),'example');
  await rm(file('deleted.txt'));
  const reopened = createFileChanges(store,async()=>root);
  const {files,version,basis} = await reopened('list',{id:'session-a'});
  assert.equal(basis,'session');
  assert.deepEqual(files,['added.txt','deleted.txt','edit.txt']);
  const get = name=>reopened('file',{id:'session-a',name,version});
  const {fingerprint,...edited} = await get('edit.txt');
  assert.match(fingerprint,/^[a-f0-9]{64}$/u);
  assert.deepEqual(edited,{before:'line 1\nbaseline\nline 3\n',after:'line 1\nchanged\nline 3\n',deleted:false,added:false});
  assert.equal((await get('deleted.txt')).deleted,true);
  assert.equal((await get('added.txt')).added,true);
  await assert.rejects(get('../other.txt'));
  await reopened('remove',{id:'session-a'});
  assert.equal((await reopened('list',{id:'session-a'})).folder,null);
});

test('Git baseline handles staged and untracked files, ignores generated files and limits subfolder scope',async t=>{
  const {root,store,file} = await setup(t);
  const git = (...args)=>execFileSync('git',['-C',root,...args],{stdio:'pipe'});
  git('init','-q');
  git('config','core.autocrlf','true');
  const project = file('하위 폴더');
  await mkdir(project);
  const child = name=>path.join(project,name);
  await writeFile(file('.gitignore'),'ignored.log\n');
  await writeFile(file('outside.txt'),'outside\n');
  await writeFile(child('edit.txt'),'before\r\n');
  await writeFile(child('same.txt'),'unchanged\r\n');
  await writeFile(child('deleted.txt'),'deleted\n');
  git('add','.');
  git('-c','user.name=SNC test','-c','user.email=test@example.invalid','-c','commit.gpgSign=false','commit','-qm','baseline');
  const changes = createFileChanges(store,async()=>project);
  assert.deepEqual((await changes('choose',{id:'git-a'})).files,[]);
  await writeFile(child('edit.txt'),'staged\r\n');
  git('add','.');
  await writeFile(child('edit.txt'),'current\r\n');
  await writeFile(child('new.txt'),'new\n');
  await writeFile(child('ignored.log'),'ignored\n');
  await writeFile(file('outside.txt'),'changed outside\n');
  await rm(child('deleted.txt'));
  const result = await changes('list',{id:'git-a'});
  assert.equal(result.basis,'git');
  assert.deepEqual(result.files,['deleted.txt','edit.txt','new.txt']);
  const edit = await changes('file',{id:'git-a',version:result.version,name:'edit.txt'});
  assert.equal(edit.before,'before\n');
  assert.equal(edit.after,'current\r\n');
});

test('a new repository has an empty baseline',async t=>{
  const {root,file,changes} = await setup(t);
  execFileSync('git',['-C',root,'init','-q'],{stdio:'pipe'});
  await writeFile(file('new.txt'),'initial\n');
  const result = await changes('choose',{id:'unborn'});
  assert.equal(result.basis,'git');
  assert.deepEqual(result.files,['new.txt']);
});

test('display preserves current text and marks both removed and added lines',()=>{
  const {groups} = compareLines('first\r\nremove\r\nlast\r\n','first\nadd\nlast\n');
  assert.deepEqual(groups,[
    {kind:'same',values:['first']},{kind:'removed',values:['remove']},
    {kind:'added',values:['add']},{kind:'same',values:['last']},
  ]);
});

test('distant edits in a large file preserve unchanged lines between them',()=>{
  const original = Array.from({length:3000},(_,index)=>`line ${index}`);
  const edited = [...original];
  edited.splice(2900,2,'tail replacement');
  edited.splice(75,0,'new near start');
  const {groups,simplified} = compareLines(original.join('\n'),edited.join('\n'));
  assert.equal(simplified,false);
  assert.deepEqual(groups.filter(group=>group.kind !== 'same').flatMap(group=>group.values).sort(),
    ['line 2900','line 2901','new near start','tail replacement']);
  assert.deepEqual(groups.filter(group=>group.kind !== 'removed').flatMap(group=>group.values),edited);
});

test('search matches filenames and modified or deleted code, excluding unchanged lines',async t=>{
  const {file,changes} = await setup(t);
  await writeFile(file('service.js'),'const shared = true;\nconst Before = 1;\n');
  await changes('choose',{id:'search'});
  await writeFile(file('service.js'),'const shared = true;\nconst After = 2;\n');
  await writeFile(file('after.txt'),'filename only\n');
  const {version} = await changes('list',{id:'search'});
  const search=(query,mode)=>changes('search',{id:'search',version,query,mode});
  assert.deepEqual((await search('after','all')).files.sort(),['after.txt','service.js']);
  assert.deepEqual((await search('AFTER','name')).files,['after.txt']);
  assert.deepEqual((await search('BEFORE','code')).files,['service.js']);
  assert.deepEqual((await search('shared','code')).files,[]);
});

test('branches can fetch, switch, pull, push and delete against a local bare remote',async t=>{
  const {root,store,file,changes} = await setup(t);
  const others = path.dirname(store);
  const origin = path.join(others,'origin.git');
  const otherClone = path.join(others,'second');
  const run = (directory,...args)=>execFileSync('git',['-C',directory,...args],{stdio:'pipe'}).toString().trim();
  const commit = (directory,message)=>run(directory,'-c','user.name=SNC test','-c','user.email=test@example.invalid','-c','commit.gpgSign=false','commit','-qm',message);
  run(others,'init','-q','--bare','-b','main',origin);
  run(root,'init','-q','-b','main');
  run(root,'remote','add','origin',origin);
  await writeFile(file('base.txt'),'baseline\n');
  run(root,'add','.');
  commit(root,'baseline');
  let result = await changes('choose');
  let state = await changes('branches',{version:result.version});
  assert.equal(state.branch,'main');
  assert.deepEqual(state.remote,[]);
  const op = async(action,input={})=>{
    await changes(action,{version:result.version,expectedBranch:state.branch,...input});
    result = await changes('list');
    state = await changes('branches',{version:result.version});
  };
  await op('push',{name:'main',remoteName:'origin'});
  assert.equal(state.local.find(item=>item.name==='main').upstreamBranch,'main');
  run(others,'clone','-q',origin,otherClone);
  run(otherClone,'branch','release/old');
  run(otherClone,'push','-q','origin','release/old');
  await writeFile(path.join(otherClone,'base.txt'),'upstream update\n');
  run(otherClone,'add','.');
  commit(otherClone,'update');
  run(otherClone,'push','-q','origin','main');
  await op('fetch',{remoteName:'origin'});
  assert.deepEqual(state.remote.map(item=>item.name),['main','release/old']);
  await op('pull',{name:'main',remoteName:'origin'});
  assert.equal(run(root,'rev-parse','HEAD'),run(otherClone,'rev-parse','HEAD'));
  await op('track',{name:'release/old',remoteName:'origin'});
  assert.equal(state.branch,'release/old');
  await op('switch',{name:'main'});
  const local = state.local.find(item=>item.name==='release/old');
  const remote = state.remote.find(item=>item.name==='release/old');
  await assert.rejects(changes('delete-remote',{name:remote.name,remoteName:'origin',version:result.version,
    expectedBranch:'main',oid:'0'.repeat(40)}),/삭제 대상/u);
  await op('delete-local',{name:local.name,oid:local.oid});
  await op('delete-remote',{name:remote.name,remoteName:'origin',oid:remote.oid});
  assert.deepEqual(state.local.map(item=>item.name),['main']);
  assert.deepEqual(state.remote.map(item=>item.name),['main']);
  assert.equal(run(others,'--git-dir',origin,'branch','--list','release/old'),'');
});

function initRepository(root) {
  const run = (...args)=>execFileSync('git',['-C',root,...args],{stdio:'pipe'}).toString().trim();
  run('init','-q','-b','main');
  run('config','user.name','SNC test');
  run('config','user.email','test@example.invalid');
  run('config','commit.gpgSign','false');
  run('config','core.autocrlf','false');
  return run;
}

test('commit integration applies selected commits in source order and supports a full merge',async t=>{
  const {root,file,changes} = await setup(t);
  const git = initRepository(root);
  await writeFile(file('base.txt'),'baseline\n');
  git('add','.'); git('commit','-qm','baseline');
  git('switch','-qc','feature');
  for (const name of ['include-first','omit','include-last']) {
    await writeFile(file(name),name+'\n'); git('add','.'); git('commit','-qm',name);
  }
  git('switch','-q','main');
  let {version} = await changes('choose');
  const plan = await changes('commits',{version,name:'feature'});
  assert.deepEqual(plan.commits.map(commit=>commit.subject),['include-first','omit','include-last']);
  await changes('merge-selected',{version,expectedBranch:'main',planId:plan.id,commits:[plan.commits[2].oid,plan.commits[0].oid]});
  assert.deepEqual(git('log','-2','--format=%s').split('\n'),['include-last','include-first']);
  assert.ok(!git('ls-tree','--name-only','HEAD').split('\n').includes('omit'));
  ({version} = await changes('list'));
  const after = await changes('commits',{version,name:'feature'});
  const omitted = after.commits.find(commit=>commit.subject === 'omit');
  const picked = await changes('cherry-pick',{version,expectedBranch:'main',planId:after.id,commits:[omitted.oid]});
  assert.match(picked.message,/커밋 1개를 적용/u);
  assert.equal(git('log','-1','--format=%s'),'omit');
  ({version} = await changes('list'));
  const full = await changes('commits',{version,name:'feature'});
  await changes('merge',{version,expectedBranch:'main',planId:full.id});
  assert.equal(git('merge-base','HEAD','feature'),git('rev-parse','feature'));
});

test('cherry-pick conflict is detected and abort restores the original working tree',async t=>{
  const {root,file,changes} = await setup(t);
  const git = initRepository(root);
  await writeFile(file('conflict.txt'),'base\n');
  git('add','.'); git('commit','-qm','base'); git('switch','-qc','feature');
  await writeFile(file('conflict.txt'),'feature\n');
  git('commit','-qam','feature'); git('switch','-q','main');
  await writeFile(file('conflict.txt'),'main\n');
  git('commit','-qam','main');
  let {version} = await changes('choose');
  const plan = await changes('commits',{version,name:'feature'});
  const answer = await changes('cherry-pick',{version,expectedBranch:'main',planId:plan.id,commits:[plan.commits[0].oid]});
  assert.match(answer.message,/충돌/u);
  ({version} = await changes('list'));
  assert.deepEqual((await changes('branches',{version})).integration,{kind:'cherry-pick',conflicts:['conflict.txt']});
  await changes('abort',{version,expectedBranch:'main'});
  assert.equal(git('status','--porcelain'),'');
  assert.equal(git('show','HEAD:conflict.txt'),'main');
});

test('undo restores one block, rejects stale previews, and preserves unrelated staged changes',async t=>{
  const {root,file,changes} = await setup(t);
  const git = initRepository(root);
  const original = 'one\nunchanged 1\nunchanged 2\nunchanged 3\nfive\n';
  const name = 'example.txt';
  await writeFile(file(name),original);
  git('add','.'); git('commit','-qm','base');
  await writeFile(file(name),original.replace('one','first'));
  git('add','.');
  await writeFile(file(name),original.replace('one','first').replace('five','last'));
  let {version} = await changes('choose');
  const preview = await changes('file',{version,name});
  await assert.rejects(changes('undo',{version,name,fingerprint:'stale',block:1}),/변경되었습니다/u);
  await changes('undo',{version,name,fingerprint:preview.fingerprint,block:1});
  assert.equal(git('diff','--',name),'');
  assert.match(git('diff','--cached','--',name),/\+first/u);
  ({version} = await changes('list'));
  const staged = await changes('file',{version,name});
  await changes('undo',{version,name,fingerprint:staged.fingerprint,block:0});
  assert.equal(git('status','--porcelain'),'');
});

test('stash saves, applies with its index, pops, and drops without applying',async t=>{
  const {root,file,changes} = await setup(t);
  const git = initRepository(root);
  await writeFile(file('source.txt'),'base\n');
  git('add','.'); git('commit','-qm','base');
  await writeFile(file('source.txt'),'staged\n');
  git('add','.');
  await writeFile(file('extra.txt'),'untracked\n');
  let {version} = await changes('choose');
  const act = async(action,input={})=>{
    await changes(action,{version,expectedBranch:'main',...input});
    ({version} = await changes('list'));
    return changes('stashes',{version});
  };
  const [first] = await act('stash-save',{label:'before review',untracked:true});
  assert.match(first.message,/before review/u);
  assert.equal(git('status','--porcelain'),'');
  await assert.rejects(changes('stash-drop',{version,expectedBranch:'main',ref:first.ref,oid:'0'.repeat(40)}),/변경되었습니다/u);
  assert.equal((await act('stash-apply',{...first,restoreIndex:true})).length,1);
  assert.equal(git('show',':source.txt'),'staged');
  assert.equal(await readFile(file('extra.txt'),'utf8'),'untracked\n');
  git('reset','--hard','HEAD'); await rm(file('extra.txt'));
  assert.equal((await act('stash-pop',{...first,restoreIndex:true})).length,0);
  assert.equal(git('show',':source.txt'),'staged');
  const [second] = await act('stash-save',{label:'discard fixture',untracked:true});
  assert.equal((await act('stash-drop',second)).length,0);
  assert.equal(git('status','--porcelain'),'');
});

test('Git rows carry the change type and line counts, and commit records every change of the folder',async t=>{
  const {root,file,changes} = await setup(t);
  const run = (...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'});
  run('init','-q'); run('config','user.name','t'); run('config','user.email','t@example.com');
  await writeFile(file('kept.txt'),'a\nb\nc\n');
  await writeFile(file('gone.txt'),'x\n');
  run('add','-A'); run('commit','-qm','init');
  await writeFile(file('kept.txt'),'a\nB\nc\nd\n');
  await writeFile(file('new.txt'),'1\n2\n');
  await rm(file('gone.txt'));
  await changes('choose');
  const listed = await changes('start',{id:'session-git'});
  assert.deepEqual(listed.changes,{'gone.txt':{kind:'deleted',added:0,removed:1},'kept.txt':{kind:'modified',added:2,removed:1},'new.txt':{kind:'added',added:2,removed:0}});
  await assert.rejects(changes('commit',{id:'session-git',version:listed.version,message:' ',expectedBranch:listed.branch}),/메시지/u);
  const {message} = await changes('commit',{id:'session-git',version:listed.version,message:'정리',expectedBranch:listed.branch});
  assert.match(message,/커밋했습니다: 정리/u);
  assert.equal(run('status','--porcelain'),'');
  assert.equal(run('log','-1','--format=%s').trim(),'정리');
  assert.deepEqual((await changes('list',{id:'session-git'})).files,[]);
});

test('a new session starts in the last chosen work folder, also after the app restarts', async () => {
  const {mkdtemp, rm, writeFile, realpath} = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const {createFileChanges} = await import('../file-changes.mjs');
  const store = await mkdtemp(path.join(os.tmpdir(), 'snc-last-folder-'));
  const folder = await realpath(await mkdtemp(path.join(os.tmpdir(), 'snc-last-work-')));
  try {
    await writeFile(path.join(folder, 'a.txt'), 'a\n');
    const first = createFileChanges(store, async () => folder, {account: () => 'me'});
    await first('choose', {id: null});
    // The app restarts: a new session (no id yet) shows the folder, and the session created from it keeps it.
    const restarted = createFileChanges(store, async () => null, {account: () => 'me'});
    assert.equal((await restarted('list', {id: null})).folder, folder);
    const id = '11111111-2222-4333-8444-555555555555';
    assert.equal((await restarted('start', {id})).folder, folder);
    assert.deepEqual(await restarted('folder', {id}), {folder});
    assert.equal((await restarted('write', {id, name: 'a.txt', content: null, expected: (await restarted('read', {id, name: 'a.txt'})).hash})).kind, 'remove');
    // Another account does not get it.
    assert.equal((await createFileChanges(store, async () => null, {account: () => 'other'})('list', {id: null})).folder, null);
  } finally {
    await rm(store, {recursive: true, force: true});
    await rm(folder, {recursive: true, force: true});
  }
});
