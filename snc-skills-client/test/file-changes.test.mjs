import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createFileChanges,freshenUpstream,gitReaders} from '../file-changes.mjs';
import {compareLines,pathList} from '../web/file-changes-view.mjs';

test('변경 파일 목록 복사는 경로/파일명.확장자를 한 줄에 하나씩, 중복 없이 만든다', () => {
  assert.equal(pathList(['src/test.java','docs/guide.md','src/test.java','','README.md']),['src/test.java','docs/guide.md','README.md'].join('\n'));
  assert.equal(pathList([]),'');
});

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
  await writeFile(file('.gitignore'),'ignored.tmp\n');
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
  await writeFile(child('ignored.tmp'),'ignored\n');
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
  assert.match(picked.message,/Commit 1개를 적용/u);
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
  // Each stash carries its name, branch and time; the list counts them; its files can be read before applying.
  assert.equal(first.label,'before review');
  assert.equal(first.branch,'main');
  assert.ok(Math.abs(first.at - Date.now()) < 120000);
  let count;
  ({version,stashes:count} = await changes('list'));
  assert.equal(count,1);
  const {files:kept} = await changes('stash-files',{version,ref:first.ref,oid:first.oid});
  assert.deepEqual(kept.map(item=>[item.status,item.path]).sort(),[['A','extra.txt'],['M','source.txt']]);
  await assert.rejects(changes('stash-files',{version,ref:first.ref,oid:'0'.repeat(40)}),/변경되었습니다/u);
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
  assert.match(message,/Commit했습니다: 정리/u);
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

test('absolute paths written in a request choose the work folder (Windows C:\\… and others)', async () => {
  const {mkdtemp, rm, writeFile, realpath, mkdir: makeDir} = await import('node:fs/promises');
  const {absoluteOf} = await import('../file-changes.mjs');
  assert.equal(absoluteOf('C:\\SNC\\test\\a.txt', 'win32'), 'C:\\SNC\\test\\a.txt');
  assert.equal(absoluteOf('c:/work/app', 'win32'), 'c:\\work\\app');
  assert.equal(absoluteOf('"C:\\My Docs\\a.txt"', 'win32'), 'C:\\My Docs\\a.txt');
  assert.equal(absoluteOf('\\\\server\\share\\x.txt', 'win32'), '\\\\server\\share\\x.txt');
  assert.equal(absoluteOf('/api/users', 'win32'), null);
  assert.equal(absoluteOf('src/a.js', 'win32'), null);
  const store = await mkdtemp(path.join(os.tmpdir(), 'snc-paths-store-'));
  const work = await realpath(await mkdtemp(path.join(os.tmpdir(), 'snc-paths-work-')));
  try {
    await makeDir(path.join(work, 'src'));
    await writeFile(path.join(work, 'src', 'a.txt'), 'a\n');
    await writeFile(path.join(work, 'b.txt'), 'b\n');
    const changes = createFileChanges(store, async () => null, {account: () => 'me'});
    const id = '11111111-2222-4333-8444-555555555555';
    // A folder with a Korean particle after it, and a file in it: the folder becomes the session's work folder.
    const first = await changes('use-paths', {id, paths: [work + '에서', path.join(work, 'src', 'a.txt') + '를']});
    assert.equal(first.folder, work);
    assert.equal(first.changed, true);
    assert.deepEqual(first.paths.map(item => [item.relative, item.rest]), [['.', '에서'], ['src/a.txt', '를']]);
    assert.deepEqual(await changes('folder', {id}), {folder: work});
    // A path inside the chosen folder keeps it; a file not made yet counts by its folder.
    const second = await changes('use-paths', {id, paths: [path.join(work, 'new.txt')]});
    assert.deepEqual([second.folder, second.changed, second.paths[0].relative], [work, false, 'new.txt']);
    // A file elsewhere moves the session to that file's folder.
    const other = await changes('use-paths', {id, paths: [path.join(work, 'src', 'a.txt')]});
    assert.equal(other.folder, work);
    // On a PC with no folder chosen yet, a file's own folder becomes the work folder.
    const fresh = await mkdtemp(path.join(os.tmpdir(), 'snc-paths-fresh-'));
    try {
      const narrow = await createFileChanges(fresh, async () => null, {account: () => 'me'})('use-paths', {id: null, paths: [path.join(work, 'src', 'a.txt')]});
      assert.equal(narrow.folder, path.join(work, 'src'));
    } finally { await rm(fresh, {recursive: true, force: true}); }
    assert.deepEqual(await changes('use-paths', {id, paths: [path.join(work, 'missing-dir', 'x', 'y.txt')]}), {folder: null, paths: []});
    // A folder name with a space: of the alternatives (longest first) the longest that exists is used, and a
    // cut-off name is never taken for a new file.
    await makeDir(path.join(work, 'my docs'));
    const spaced = await changes('use-paths', {id, paths: [[path.join(work, 'my docs') + ' 정리해줘', path.join(work, 'my docs'), path.join(work, 'my')]]});
    assert.deepEqual([spaced.folder, spaced.paths[0].written], [work, path.join(work, 'my docs')]);
    assert.deepEqual(await changes('use-paths', {id, paths: [[path.join(work, 'nope here'), path.join(work, 'nope')]]}), {folder: null, paths: []});
    await assert.rejects(changes('use-paths', {id, paths: [path.parse(work).root + 'snc-no-such-file-at-root.txt']}), /드라이브 최상위/u);
  } finally {
    await rm(store, {recursive: true, force: true});
    await rm(work, {recursive: true, force: true});
  }
});

test('the folder overview lists the work folder for answers, without dependencies, build output or secrets', async () => {
  const {mkdtemp, rm, writeFile, realpath, mkdir: makeDir} = await import('node:fs/promises');
  const store = await mkdtemp(path.join(os.tmpdir(), 'snc-overview-store-'));
  const work = await realpath(await mkdtemp(path.join(os.tmpdir(), 'snc-overview-work-')));
  try {
    for (const folder of ['src', 'node_modules/x', 'dist', '.git']) await makeDir(path.join(work, folder), {recursive: true});
    for (const file of ['README.md', 'src/cancel.js', 'node_modules/x/index.js', 'dist/app.js', '.env', '.git/config'])
      await writeFile(path.join(work, file), 'x\n');
    const changes = createFileChanges(store, async () => work, {account: () => 'me'});
    assert.deepEqual(await changes('overview', {id: null}), {folder: null, files: [], total: 0});
    await changes('choose', {id: null});
    assert.deepEqual(await changes('overview', {id: null}), {folder: work, files: ['README.md', 'src/cancel.js'], total: 2});
    const {aboutFolder, keyFiles} = await import('../web/file-proposals.mjs');
    assert.equal(aboutFolder('이 프로젝트 설명해줘'), true);
    assert.equal(aboutFolder('이 폴더에 어떤 파일들이 있어?'), true);
    assert.equal(aboutFolder('결제 취소 시나리오 설계해줘'), false);
    assert.equal(aboutFolder('코드 리뷰 원칙 세 가지 알려줘'), false);
    assert.deepEqual(keyFiles(['package.json', 'src/README.md', 'README.md', 'index.html', 'a.js']), ['README.md', 'package.json', 'index.html']);
  } finally {
    await rm(store, {recursive: true, force: true});
    await rm(work, {recursive: true, force: true});
  }
});

test('remote checkout takes an editable local name, pull merges diverged branches and Continue registers fixed conflicts',async t=>{
  const {root,store,file,changes} = await setup(t);
  const others = path.dirname(store);
  const origin = path.join(others,'origin.git'), second = path.join(others,'second');
  const run = (directory,...args)=>execFileSync('git',['-C',directory,...args],{stdio:'pipe'}).toString().trim();
  const commit = (directory,message)=>run(directory,'-c','user.name=SNC test','-c','user.email=test@example.invalid','-c','commit.gpgSign=false','commit','-qam',message);
  run(others,'init','-q','--bare','-b','main',origin);
  run(root,'init','-q','-b','main'); run(root,'remote','add','origin',origin);
  run(root,'config','commit.gpgSign','false'); run(root,'config','core.autocrlf','false');
  await writeFile(file('a.txt'),'base\n'); run(root,'add','.'); commit(root,'base');
  run(root,'push','-qu','origin','main');
  run(others,'clone','-q',origin,second);
  let result = await changes('choose'), state;
  const op = async(action,input={})=>{
    result = await changes('list');
    state = await changes('branches',{version:result.version});
    return changes(action,{version:result.version,expectedBranch:state.branch,...input});
  };
  // The same name as an existing local branch is refused; another name tracks origin/main.
  await op('fetch',{remoteName:'origin'});
  await assert.rejects(op('track',{name:'main',remoteName:'origin'}),/이미 있습니다/u);
  await assert.rejects(op('track',{name:'main',remoteName:'origin',localName:'bad name'}),/쓸 수 없습니다/u);
  assert.match((await op('track',{name:'main',remoteName:'origin',localName:'review/main'})).message,/review\/main 이름으로/u);
  assert.equal(run(root,'rev-parse','--abbrev-ref','review/main@{upstream}'),'origin/main');
  await op('switch',{name:'main'});
  // Both sides change a.txt: Pull merges, stops on the conflict, and asks for an author first when none is set.
  await writeFile(path.join(second,'a.txt'),'remote\n'); commit(second,'remote'); run(second,'push','-q','origin','main');
  await writeFile(file('a.txt'),'local\n'); commit(root,'local');
  await mkdir(file('untracked')); await writeFile(file('untracked/x.txt'),'x\n');
  // No global Git author on this run: the app's git reads HOME and XDG_CONFIG_HOME (it drops GIT_* variables).
  const saved = {HOME:process.env.HOME,XDG_CONFIG_HOME:process.env.XDG_CONFIG_HOME,USERPROFILE:process.env.USERPROFILE};
  t.after(()=>{ for (const [key,value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value; });
  process.env.HOME = process.env.USERPROFILE = process.env.XDG_CONFIG_HOME = others;
  run(root,'config','user.useConfigOnly','true');
  await assert.rejects(op('pull',{name:'main',remoteName:'origin'}),/작성자 정보가 없습니다/u);
  assert.match((await op('pull',{name:'main',remoteName:'origin',authorName:'SNC test',authorEmail:'test@example.invalid'})).message,/충돌/u);
  assert.deepEqual((await changes('branches',{version:(await changes('list')).version})).integration,{kind:'merge',conflicts:['a.txt']});
  await assert.rejects(op('continue'),/충돌 표시/u);
  await writeFile(file('a.txt'),'resolved\n');
  await op('continue');
  assert.equal(run(root,'status','--porcelain','--untracked-files=no'),'');
  assert.match(run(root,'log','-1','--format=%P'),/^\S+ \S+$/u);
  await op('push',{name:'main',remoteName:'origin'});
  assert.equal(run(root,'rev-parse','HEAD'),run(root,'rev-parse','origin/main'));
});

test('a work folder with several Git repositories lists them, shows the chosen one, and keeps the choice for the session',async t=>{
  const {root,store,file,changes} = await setup(t);
  const repo = (name, files, commit = true) => {
    const dir = path.join(root, ...name.split('/'));
    execFileSync('git',['init','-q','-b','main',dir]);
    execFileSync('git',['-C',dir,'config','user.email','t@example.test']);
    execFileSync('git',['-C',dir,'config','user.name','T']);
    return {dir, write: async (relative, text) => { await mkdir(path.dirname(path.join(dir, relative)),{recursive:true}); await writeFile(path.join(dir, relative), text); },
      commit: () => commit && execFileSync('git',['-C',dir,'add','-A']) && execFileSync('git',['-C',dir,'commit','-qm','init'])};
  };
  const api = repo('api'), web = repo('apps/web');
  await api.write('server.js','v1\n'); api.commit();
  await web.write('index.html','<h1>v1</h1>\n'); web.commit();
  // Not repositories: a dependency folder holding one, and a plain folder.
  await mkdir(path.join(root,'node_modules','dep','.git'),{recursive:true});
  await writeFile(file('notes.txt'),'메모\n');
  const first = await changes('choose',{id:'multi'});
  assert.deepEqual(first.repositories.map(item=>[item.path,item.git,item.branch]),[['api',true,'main'],['apps/web',true,'main'],['',false,null]]);
  assert.equal(first.repositories.at(-1).name,'project (폴더 전체)');
  // Nothing changed anywhere yet: the first repository is shown, with its own Git status.
  assert.deepEqual([first.repository,first.basis,first.branch,first.shown],['api','git','main',api.dir]);
  // A change in apps/web: it shows in the list, and choosing it shows its files and branch.
  await web.write('index.html','<h1>v2</h1>\n');
  await web.write('app.js','new\n');
  const listed = await changes('list',{id:'multi'});
  assert.equal(listed.repositories.find(item=>item.path==='apps/web').changes,2);
  assert.equal(listed.repositories.find(item=>item.path==='api').changes,0);
  const chosen = await changes('select-repository',{id:'multi',repo:'apps/web'});
  assert.deepEqual([chosen.repository,chosen.basis,chosen.files],['apps/web','git',['app.js','index.html']]);
  assert.equal(chosen.changes['index.html'].kind,'modified');
  // Commit goes to the chosen repository only.
  const committed = await changes('commit',{id:'multi',version:chosen.version,message:'웹 v2',expectedBranch:'main'});
  assert.match(committed.message,/main에 Commit/u);
  assert.match(execFileSync('git',['-C',web.dir,'log','--oneline','-1']).toString(),/웹 v2/u);
  assert.doesNotMatch(execFileSync('git',['-C',api.dir,'log','--oneline']).toString(),/웹 v2/u);
  // The choice stays with the session (also after a restart); the folder itself can be chosen too.
  const reopened = createFileChanges(store,async()=>root);
  assert.equal((await reopened('list',{id:'multi'})).repository,'apps/web');
  const whole = await reopened('select-repository',{id:'multi',repo:''});
  assert.deepEqual([whole.repository,whole.basis],['','session']);
  await assert.rejects(reopened('select-repository',{id:'multi',repo:'../elsewhere'}),/목록에서 Git 저장소/u);
  await assert.rejects(reopened('select-repository',{id:'multi',repo:'node_modules/dep'}),/목록에서 Git 저장소/u);
});

test('a branch behind its upstream shows that a Pull is due, and one ahead that a Push is due',async t=>{
  const {root,changes} = await setup(t);
  const run = (dir,...args) => execFileSync('git',['-C',dir,...args]).toString();
  const remote = path.join(root,'..','remote.git');
  execFileSync('git',['init','-q','--bare','-b','main',remote]);
  run(root,'init','-q','-b','main');
  run(root,'config','user.email','t@example.test'); run(root,'config','user.name','T');
  await writeFile(path.join(root,'a.txt'),'1\n');
  run(root,'add','-A'); run(root,'commit','-qm','one');
  run(root,'remote','add','origin',remote); run(root,'push','-q','-u','origin','main');
  // Someone else pushes two commits.
  const other = path.join(root,'..','other');
  execFileSync('git',['clone','-q',remote,other]);
  run(other,'config','user.email','o@example.test'); run(other,'config','user.name','O');
  for (const n of ['2','3']) { await writeFile(path.join(other,'a.txt'),n+'\n'); run(other,'commit','-qam','c'+n); }
  run(other,'push','-q');
  // The first listing starts a fetch in the background; the next one shows the Pull that is due.
  const first = await changes('choose',{id:'pull'});
  assert.equal(first.fetching,true);
  let listed;
  for (let attempt = 0; attempt < 50; attempt++) { listed = await changes('list',{id:'pull'}); if (listed.upstream?.behind) break; await new Promise(r=>setTimeout(r,100)); }
  assert.deepEqual(listed.upstream,{ahead:0,behind:2});
  assert.equal(listed.fetching,false,'fetched at most every 3 minutes');
  // A local commit not pushed yet: ahead.
  await writeFile(path.join(root,'b.txt'),'local\n');
  run(root,'add','-A'); run(root,'commit','-qm','local');
  assert.deepEqual((await changes('list',{id:'pull'})).upstream,{ahead:1,behind:2});
});

test('a changed image comes as its earlier and current pictures, also when larger than a text file may be',async t=>{
  const {root,changes} = await setup(t);
  const run = (...args) => execFileSync('git',['-C',root,...args]);
  run('init','-q','-b','main'); run('config','user.email','t@example.test'); run('config','user.name','T');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
  await writeFile(path.join(root,'logo.png'),png);
  run('add','-A'); run('commit','-qm','logo');
  // The new picture is over the 512 KB a text file may be (padding after the image data).
  const bigger = Buffer.concat([png,Buffer.alloc(600*1024,1)]);
  await writeFile(path.join(root,'logo.png'),bigger);
  await writeFile(path.join(root,'icon.svg'),'<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><script>alert(1)</script></svg>');
  const listed = await changes('choose',{id:'img'});
  assert.deepEqual(listed.files,['icon.svg','logo.png']);
  const logo = await changes('file',{id:'img',name:'logo.png',version:listed.version});
  assert.equal(logo.image,true);
  assert.equal(logo.mime,'image/png');
  assert.equal(Buffer.from(logo.before,'base64').equals(png),true);
  assert.equal(logo.afterSize,bigger.length);
  assert.deepEqual([logo.added,logo.deleted],[false,false]);
  const svg = await changes('file',{id:'img',name:'icon.svg',version:listed.version});
  assert.deepEqual([svg.image,svg.mime,svg.added,svg.before],[true,'image/svg+xml',true,null]);
});

test('삭제 removes a new file, 폐기 puts a changed file back to its last Commit; nothing else, and never newer edits',async t=>{
  const {root,changes} = await setup(t);
  const run = (...args) => execFileSync('git',['-C',root,...args]).toString();
  run('init','-q','-b','main'); run('config','user.email','t@example.test'); run('config','user.name','T');
  await writeFile(path.join(root,'kept.txt'),'원래\n');
  await writeFile(path.join(root,'gone.txt'),'지울 것\n');
  run('add','-A'); run('commit','-qm','init');
  await writeFile(path.join(root,'kept.txt'),'바뀜\n');
  await writeFile(path.join(root,'new.txt'),'새 파일\n');
  await writeFile(path.join(root,'staged.txt'),'스테이징한 새 파일\n');
  run('add','staged.txt');
  await rm(path.join(root,'gone.txt'));
  let listed = await changes('choose',{id:'discard'});
  assert.deepEqual(listed.files,['gone.txt','kept.txt','new.txt','staged.txt']);
  assert.equal(listed.changes['kept.txt'].now,undefined,'the content hash stays on this PC');
  // A file changed again after the list was read is not touched.
  await writeFile(path.join(root,'kept.txt'),'더 바뀜\n');
  await assert.rejects(changes('discard',{id:'discard',name:'kept.txt',version:listed.version}),/목록을 읽은 뒤 바뀌었습니다/u);
  listed = await changes('list',{id:'discard'});
  assert.match((await changes('discard',{id:'discard',name:'kept.txt',version:listed.version})).message,/변경을 폐기/u);
  assert.equal(await readFile(path.join(root,'kept.txt'),'utf8'),'원래\n');
  listed = await changes('list',{id:'discard'});
  assert.match((await changes('discard',{id:'discard',name:'new.txt',version:listed.version})).message,/삭제했습니다/u);
  await assert.rejects(readFile(path.join(root,'new.txt')));
  listed = await changes('list',{id:'discard'});
  await changes('discard',{id:'discard',name:'staged.txt',version:listed.version});
  await assert.rejects(readFile(path.join(root,'staged.txt')));
  assert.equal(run('status','--porcelain'),' D gone.txt\n','only the deleted file is left, as it was');
  // A deleted file is not restored from here.
  listed = await changes('list',{id:'discard'});
  await assert.rejects(changes('discard',{id:'discard',name:'gone.txt',version:listed.version}),/추가되거나 변경된 파일만/u);
});

test('log files show in the changes, also ignored ones; a large log is listed by size and opened at its end',async t=>{
  const {root,changes} = await setup(t);
  const run = (...args) => execFileSync('git',['-C',root,...args]).toString();
  run('init','-q','-b','main'); run('config','user.email','t@example.test'); run('config','user.name','T');
  await writeFile(path.join(root,'.gitignore'),'*.log\nlogs/\nnode_modules/\n');
  await writeFile(path.join(root,'app.js'),'1\n');
  run('add','-A'); run('commit','-qm','init');
  await writeFile(path.join(root,'app.log'),'시작\n끝\n');
  await mkdir(path.join(root,'logs'));
  await writeFile(path.join(root,'logs','server.out'),'server up\n');
  // Over 512 KB: listed by size, opened at its end.
  const lines = Array.from({length:30000},(_,index)=>`${String(index).padStart(5,'0')} 요청 처리`).join('\n')+'\n';
  await writeFile(path.join(root,'logs','big.log'),lines);
  // Ignored dependencies are not read for logs (a log inside is not listed).
  await mkdir(path.join(root,'node_modules','dep'),{recursive:true});
  await writeFile(path.join(root,'node_modules','dep','install.log'),'x\n');
  const listed = await changes('choose',{id:'logs'});
  assert.deepEqual(listed.files,['app.log','logs/big.log','logs/server.out']);
  assert.deepEqual([listed.changes['app.log'].kind,listed.changes['app.log'].log],['added',true]);
  const big = listed.changes['logs/big.log'];
  assert.deepEqual([big.kind,big.log,big.size],['added',true,Buffer.byteLength(lines)]);
  const small = await changes('file',{id:'logs',name:'app.log',version:listed.version});
  assert.equal(small.after,'시작\n끝\n');
  const end = await changes('file',{id:'logs',name:'logs/big.log',version:listed.version});
  assert.equal(end.log,true);
  assert.equal(end.partial,true);
  assert.ok(end.tail.endsWith('29999 요청 처리\n'));
  assert.ok(!end.tail.startsWith('00000'),'only the end');
  assert.ok(/^\d{5} /u.test(end.tail),'starts at a whole line');
  // A large log is not deleted from here (it has no content hash to check).
  await assert.rejects(changes('discard',{id:'logs',name:'logs/big.log',version:listed.version}),/큰 로그/u);
});

test('무시: patterns typed in go into .gitignore (CRLF kept, blanks, comments and repeats skipped) and leave the list',async t=>{
  const {root,file,changes} = await setup(t);
  const git = initRepository(root);
  await writeFile(file('.gitignore'),'# build\r\nnode_modules/\r\n');
  await writeFile(file('app.js'),'one\n');
  git('add','.gitignore','app.js'); git('commit','-qm','base');
  await writeFile(file('app.js'),'two\n');
  await writeFile(file('cache.tmp'),'x\n');
  await mkdir(file('out'));
  await writeFile(file('out/bundle.js'),'x\n');
  let {version,files} = await changes('choose');
  assert.ok(files.includes('cache.tmp') && files.includes('out/bundle.js'));
  const result = await changes('ignore-add',{version,text:'cache.tmp\n\n# note\nout/\nnode_modules/\n'});
  assert.deepEqual(result.added,['cache.tmp','out/']);
  assert.equal(await readFile(file('.gitignore'),'utf8'),'# build\r\nnode_modules/\r\ncache.tmp\r\nout/\r\n');
  ({version,files} = await changes('list'));
  assert.ok(!files.includes('cache.tmp') && !files.includes('out/bundle.js'),'the new files are gone from the list');
  assert.equal((await changes('ignore-add',{version,text:'out/'})).message,'이미 등록된 패턴입니다.');
  ({version} = await changes('list'));
  // A tracked file is not hidden by .gitignore alone: the answer says so.
  assert.match((await changes('ignore-add',{version,text:'/app.js'})).message,/추적 중인 파일 1개/u);
  ({version} = await changes('list'));
  await assert.rejects(changes('ignore-add',{version,text:'  \n# only a comment'}),/패턴을 입력하세요/u);
  ({version} = await changes('list'));
  await assert.rejects(changes('ignore-add',{version,text:'/'}),/모든 파일/u);
});

test('a repository with more than 10,000 committed files lists every change: unchanged committed files are not read or counted',async t=>{
  const {root,file,changes} = await setup(t);
  const git = initRepository(root);
  git('config','gc.auto','0'); // no background gc still writing when the folder is removed
  for (let folder = 0; folder < 101; folder++) {
    await mkdir(file(`m${folder}`));
    await Promise.all(Array.from({length:100},(_,index)=>writeFile(file(`m${folder}/f${index}.txt`),`${folder}/${index}\n`)));
  }
  git('add','.'); git('commit','-qm','base');
  await writeFile(file('m7/f7.txt'),'changed\n');
  await writeFile(file('new.txt'),'new\n');
  await rm(file('m9/f9.txt'));
  const {files,omitted,changes:listed} = await changes('choose');
  assert.deepEqual(files,['m7/f7.txt','m9/f9.txt','new.txt']);
  assert.equal(omitted,0);
  assert.deepEqual([listed['m7/f7.txt'].kind,listed['m9/f9.txt'].kind,listed['new.txt'].kind],['modified','deleted','added']);
});

test('the quick Git reading (one git status) finds what the long way finds: changed, deleted, staged, untracked, CRLF, subfolder',async t=>{
  const {root,file} = await setup(t);
  const git = initRepository(root);
  git('config','core.autocrlf','true');
  await mkdir(file('sub/deep'),{recursive:true});
  await writeFile(file('sub/kept.txt'),'same\n');
  await writeFile(file('sub/edit.txt'),'one\ntwo\n');
  await writeFile(file('sub/gone.txt'),'bye\n');
  await writeFile(file('sub/crlf.txt'),'a\nb\n');
  await writeFile(file('sub/name with space.txt'),'x\n');
  await writeFile(file('outside.txt'),'o\n');
  git('add','.'); git('commit','-qm','base');
  await writeFile(file('sub/edit.txt'),'one\nTWO\n');
  await rm(file('sub/gone.txt'));
  await writeFile(file('sub/crlf.txt'),'a\r\nb\r\n');
  await writeFile(file('sub/staged.txt'),'new\n'); git('add','sub/staged.txt');
  await writeFile(file('sub/deep/untracked.txt'),'u\n');
  await writeFile(file('sub/name with space.txt'),'y\n');
  await writeFile(file('outside.txt'),'changed outside\n');
  for (const folder of [root,file('sub')]) {
    const quick = await gitReaders.gitFiles(folder,root);
    const long = await gitReaders.gitFilesByListing(folder,root);
    assert.equal(quick.fast,true);
    const changed = source => [...source.candidates].sort();
    // Every file the long way would compare and find changed is among the quick candidates, with the same HEAD object.
    for (const name of changed(long)) {
      assert.ok(quick.candidates.has(name) || !long.baseline.has(name) || name.endsWith('crlf.txt'),name);
      if (quick.baseline.has(name)) assert.equal(quick.baseline.get(name),long.baseline.get(name),name);
    }
    for (const name of long.names.filter(name=>!long.baseline.has(name) && !quick.baseline.has(name))) assert.ok(quick.names.includes(name) || !/untracked|staged/u.test(name),name);
    assert.equal(quick.head,long.head);
  }
  // And the panel shows the same list either way (the quick way is what it uses).
  const changes = createFileChanges(path.join(path.dirname(root),'state-quick'),async()=>file('sub'));
  const {files,branch,stashes} = await changes('choose');
  assert.deepEqual(files,['deep/untracked.txt','edit.txt','gone.txt','name with space.txt','staged.txt']);
  assert.equal(branch,'main');
  assert.equal(stashes,0);
});

test('Git 이력: 최근 Commit과 Push 여부를 보이고, 돌아가기(변경 유지·버리기)·되돌리기·강제 Push를 한다',async t=>{
  const {root,store,file,changes} = await setup(t);
  const others = path.dirname(store);
  const origin = path.join(others,'origin.git');
  execFileSync('git',['init','-q','--bare','-b','main',origin]);
  const run = initRepository(root);
  run('remote','add','origin',origin);
  for (const [index,text] of ['one','two','three'].entries()) {
    await writeFile(file('a.txt'),text+'\n');
    run('add','.');
    run('commit','-qm',`c${index + 1}`);
  }
  run('push','-q','-u','origin','main');
  await writeFile(file('a.txt'),'four\n');
  run('add','.');
  run('commit','-qm','c4');
  let {version} = await changes('choose');
  let history = await changes('history',{version});
  assert.deepEqual(history.commits.map(item=>item.subject),['c4','c3','c2','c1']);
  assert.deepEqual(history.commits.map(item=>item.pushed),[false,true,true,true]);
  assert.equal(history.upstream,'origin/main');
  const act = async(action,input)=>{
    const result = await changes(action,{version,expectedBranch:'main',expectedHead:history.head,...input});
    ({version} = await changes('list'));
    history = await changes('history',{version});
    return result.message;
  };
  // A stale view is refused.
  await assert.rejects(changes('reset',{version,expectedBranch:'main',expectedHead:history.commits[1].oid,oid:history.commits[1].oid,mode:'keep'}),/다른 Commit/u);
  // Back to c3 keeping c4's change in the work folder.
  assert.match(await act('reset',{oid:history.commits[1].oid,mode:'keep'}),/돌아갔습니다.*작업 폴더에 그대로/u);
  assert.equal(history.commits[0].subject,'c3');
  assert.equal(await readFile(file('a.txt'),'utf8'),'four\n');
  // Back to c2 dropping everything after it (and the uncommitted change); c3 was pushed, so a force push is needed.
  assert.match(await act('reset',{oid:history.commits[1].oid,mode:'discard'}),/지웠습니다.*강제 Push/u);
  assert.equal(await readFile(file('a.txt'),'utf8'),'two\n');
  // Revert needs a clean tree and makes a new commit undoing c2.
  assert.match(await act('revert',{oid:history.commits[0].oid}),/되돌리는 새 Commit/u);
  assert.match(history.commits[0].subject,/^Revert "c2"/u);
  assert.equal(await readFile(file('a.txt'),'utf8'),'one\n');
  // Force push puts this branch over origin/main.
  assert.match(await act('force-push',{}),/덮어썼습니다/u);
  assert.equal(execFileSync('git',['--git-dir',origin,'rev-parse','main']).toString().trim(),run('rev-parse','HEAD'));
  // Someone else pushes after this PC last looked: the lease stops the force push.
  const second = path.join(others,'second');
  execFileSync('git',['clone','-q',origin,second]);
  await writeFile(path.join(second,'b.txt'),'theirs\n');
  execFileSync('git',['-C',second,'add','.']);
  execFileSync('git',['-C',second,'-c','user.name=x','-c','user.email=x@example.invalid','-c','commit.gpgSign=false','commit','-qm','theirs']);
  execFileSync('git',['-C',second,'push','-q','origin','main']);
  await assert.rejects(act('force-push',{}),/다른 Commit이 올라와/u);
});

test('Git 이력은 40개씩 읽고, 이어 읽은 Commit으로도 돌아갈 수 있으며, 브랜치가 바뀌면 처음부터 다시 읽는다',async t=>{
  const {root,file,changes} = await setup(t);
  const run = initRepository(root);
  for (let index = 1; index <= 45; index++) {
    await writeFile(file('a.txt'),`${index}\n`);
    run('add','.');
    run('commit','-qm',`c${index}`);
  }
  let {version} = await changes('choose');
  const first = await changes('history',{version});
  assert.equal(first.commits.length,40);
  assert.equal(first.more,true);
  assert.equal(first.commits[0].subject,'c45');
  const second = await changes('history',{version,skip:40});
  assert.equal(second.skip,40);
  assert.deepEqual(second.commits.map(item=>item.subject),['c5','c4','c3','c2','c1']);
  assert.equal(second.more,false);
  // A commit from the second page can be gone back to.
  await changes('reset',{version,expectedBranch:'main',expectedHead:first.head,oid:second.commits[2].oid,mode:'discard'});
  assert.equal(await readFile(file('a.txt'),'utf8'),'3\n');
  ({version} = await changes('list'));
  // A skip that does not follow what was read starts over from the top.
  const again = await changes('history',{version,skip:40});
  assert.equal(again.skip,0);
  assert.deepEqual(again.commits.map(item=>item.subject),['c3','c2','c1']);
});

test('Git 이력의 Commit을 열면 작성자·Commit한 사람·전체 메시지와 바뀐 파일(추가·수정·삭제·이름 변경·바이너리, 줄 수)을 보인다',async t=>{
  const {root,file,changes} = await setup(t);
  const run = initRepository(root);
  await writeFile(file('keep.txt'),'a\nb\n');
  await writeFile(file('gone.txt'),'x\n');
  await writeFile(file('old-name.txt'),'same content here\nline two\nline three\n');
  run('add','.');
  run('commit','-qm','first');
  await writeFile(file('keep.txt'),'a\nB\nc\n');
  await rm(file('gone.txt'));
  await mkdir(file('docs'));
  await writeFile(file('docs/new.md'),'# new\n');
  await writeFile(file('logo.bin'),Buffer.from([0,1,2,0,255]));
  execFileSync('git',['-C',root,'mv','old-name.txt','new-name.txt']);
  run('add','-A');
  execFileSync('git',['-C',root,'-c','user.name=Committer','-c','user.email=committer@example.invalid','commit','-q','--author=Writer <writer@example.invalid>','-m','second\n\nwhy it changed\nmore'],{stdio:'pipe'});
  const {version} = await changes('choose');
  const history = await changes('history',{version});
  const second = await changes('history-files',{version,oid:history.commits[0].oid});
  assert.equal(second.author,'Writer');
  assert.equal(second.email,'writer@example.invalid');
  assert.equal(second.committer,'Committer');
  assert.equal(second.message,'second\n\nwhy it changed\nmore');
  const byPath = Object.fromEntries(second.files.map(item=>[item.path,item]));
  assert.deepEqual(Object.keys(byPath).sort(),['docs/new.md','gone.txt','keep.txt','logo.bin','new-name.txt']);
  assert.deepEqual([byPath['keep.txt'].status,byPath['keep.txt'].added,byPath['keep.txt'].deleted],['M',2,1]);
  assert.deepEqual([byPath['gone.txt'].status,byPath['gone.txt'].deleted],['D',1]);
  assert.deepEqual([byPath['docs/new.md'].status,byPath['docs/new.md'].added],['A',1]);
  assert.deepEqual([byPath['new-name.txt'].status,byPath['new-name.txt'].from],['R','old-name.txt']);
  assert.equal(byPath['logo.bin'].binary,true);
  // The first commit: everything it added.
  const first = await changes('history-files',{version,oid:history.commits[1].oid});
  assert.deepEqual(first.files.map(item=>item.status+' '+item.path).sort(),['A gone.txt','A keep.txt','A old-name.txt']);
  await assert.rejects(changes('history-files',{version,oid:'0'.repeat(40)}),/다시 열어/u);
});

// Pull with what is not committed yet (Codex edits the work folder all the time): the changes are put aside and back,
// a file changed on both sides gets conflict markers to fix (the original stays in the stash), and each outcome says
// what happened.
test('Pull goes through with uncommitted changes, says when it is up to date and names what is in the way',async t=>{
  const {root,store,file,changes} = await setup(t);
  const others = path.dirname(store);
  const origin = path.join(others,'origin.git'), second = path.join(others,'second');
  const run = (directory,...args)=>execFileSync('git',['-C',directory,...args],{stdio:'pipe'}).toString().trim();
  const commit = (directory,message)=>run(directory,'-c','user.name=SNC test','-c','user.email=test@example.invalid','-c','commit.gpgSign=false','commit','-qam',message);
  run(others,'init','-q','--bare','-b','main',origin);
  run(root,'init','-q','-b','main'); run(root,'remote','add','origin',origin);
  for (const [key,value] of [['user.name','SNC test'],['user.email','test@example.invalid'],['commit.gpgSign','false'],['core.autocrlf','false']]) run(root,'config',key,value);
  await writeFile(file('a.txt'),'base\n'); await writeFile(file('b.txt'),'b\n'); run(root,'add','.'); commit(root,'base');
  run(root,'push','-qu','origin','main');
  run(others,'clone','-q',origin,second);
  await changes('choose');
  const pull = async()=>{
    const {version} = await changes('list');
    const info = await changes('branches',{version});
    return (await changes('pull',{version,expectedBranch:info.branch,name:'main',remoteName:'origin'})).message;
  };
  const remote = async(name,text)=>{ await writeFile(path.join(second,name),text); run(second,'add','.'); commit(second,'remote '+name); run(second,'push','-q','origin','main'); };
  assert.equal(await pull(),'이미 최신입니다 (origin/main).');
  // Changed here and there: pulled, the file holds both sides with markers, the index is clean, the original is kept.
  await remote('a.txt','remote\n');
  await writeFile(file('a.txt'),'mine\n'); await writeFile(file('b.txt'),'mine too\n');
  const message = await pull();
  assert.match(message,/Commit 1개를 가져왔습니다\. 다만 .*충돌 표시.*\na\.txt$/su);
  assert.equal(run(root,'rev-parse','HEAD'),run(second,'rev-parse','HEAD'));
  assert.match(await readFile(file('a.txt'),'utf8'),/<<<<<<< [^\n]*\nremote\n=======\nmine\n>>>>>>> /u);
  assert.equal(await readFile(file('b.txt'),'utf8'),'mine too\n');
  assert.equal(run(root,'diff','--name-only','--diff-filter=U'),'');
  assert.match(run(root,'stash','list'),/autostash/u);
  // Changes in other files only: they come back as they were.
  await writeFile(file('a.txt'),'fixed\n'); commit(root,'fixed'); run(root,'push','-q','origin','main'); run(second,'pull','-q','origin','main');
  await remote('b.txt','remote b\n');
  await writeFile(file('a.txt'),'local edit\n');
  assert.match(await pull(),/^origin\/main에서 Commit 1개를 가져왔습니다\.$/u);
  assert.equal(await readFile(file('a.txt'),'utf8'),'local edit\n');
  // An untracked file where the remote adds one: said as such (not as a change to commit).
  await remote('new.txt','remote\n');
  await writeFile(file('new.txt'),'mine\n');
  await assert.rejects(pull(),/추적하지 않는 파일이 덮어써질 수 있어/u);
  // Commit with nothing to commit says so.
  await rm(file('new.txt')); run(root,'checkout','--','a.txt');
  const {version} = await changes('list');
  await assert.rejects(changes('commit',{version,expectedBranch:'main',message:'빈 Commit'}),/^Error: Commit할 변경이 없습니다\.$/u);
});

// Choosing a folder: the dialog opens at the folder chosen last (also for a new session and after a restart), and a
// folder outside Git is compared without Git's records or installed dependencies (most of a folder's files).
test('the folder dialog opens at the last folder chosen, and a plain folder leaves out .git and node_modules',async t=>{
  const temp = await mkdtemp(path.join(os.tmpdir(),'snc-choose-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const first = path.join(temp,'first'), second = path.join(temp,'second');
  for (const folder of [first,second]) await mkdir(folder);
  await mkdir(path.join(first,'node_modules','pkg'),{recursive:true});
  await writeFile(path.join(first,'node_modules','pkg','index.js'),'x\n');
  await writeFile(path.join(first,'app.js'),'one\n');
  const store = path.join(temp,'state');
  const asked = [];
  let answer = first;
  const pick = async last=>{ asked.push(last); return answer; };
  const session = '11111111-1111-4111-8111-111111111111', other = '22222222-2222-4222-8222-222222222222';
  let changes = createFileChanges(store,pick);
  await changes('choose',{id:session});
  assert.deepEqual(asked,[undefined]);
  // Changes after choosing: installed dependencies are not compared.
  await writeFile(path.join(first,'app.js'),'two\n');
  await writeFile(path.join(first,'node_modules','pkg','index.js'),'changed\n');
  await writeFile(path.join(first,'node_modules','new.js'),'new\n');
  const listed = JSON.stringify((await changes('list',{id:session})).files);
  assert.match(listed,/app\.js/u);
  assert.doesNotMatch(listed,/node_modules/u);
  // Choosing again in the same session opens at its folder; another session (after a restart) at the last one chosen.
  answer = second;
  await changes('choose',{id:session});
  assert.equal(asked[1],first);
  changes = createFileChanges(store,pick);
  await changes('choose',{id:other});
  assert.equal(asked[2],second);
});

// A folder with a subfolder that cannot be read (Windows user folders hold such junctions; here: no permission) is
// still chosen, compared and given to the work agent; only that subfolder is passed over.
test('a work folder with an unreadable subfolder is still chosen and given to the agent',{skip:process.platform === 'win32' || process.getuid?.() === 0},async t=>{
  const temp = await mkdtemp(path.join(os.tmpdir(),'snc-locked-'));
  const folder = path.join(temp,'work'), locked = path.join(folder,'locked');
  await mkdir(locked,{recursive:true});
  await writeFile(path.join(locked,'secret.txt'),'x\n');
  await writeFile(path.join(folder,'app.js'),'one\n');
  const {chmod} = await import('node:fs/promises');
  await chmod(locked,0o000);
  t.after(async()=>{ await chmod(locked,0o755).catch(()=>{}); await rm(temp,{recursive:true,force:true}); });
  const session = '33333333-3333-4333-8333-333333333333';
  const changes = createFileChanges(path.join(temp,'state'),async()=>folder);
  const chosen = await changes('choose',{id:session});
  assert.equal(chosen.folder,folder);
  assert.equal((await changes('folder',{id:session})).folder,folder);
  await writeFile(path.join(folder,'app.js'),'two\n');
  assert.match(JSON.stringify((await changes('list',{id:session})).files),/app\.js/u);
});

// No Git on this PC: a folder with repositories inside is still chosen and compared as a plain folder (no
// "spawn git ENOENT"); a folder gone says so plainly.
test('without Git a work folder is chosen and compared as a plain folder, and a deleted one is said plainly',async t=>{
  const {resetGitProgram} = await import('../git-program.mjs');
  const temp = await mkdtemp(path.join(os.tmpdir(),'snc-nogit-'));
  const folder = path.join(temp,'work'), nested = path.join(folder,'repo');
  await mkdir(nested,{recursive:true});
  execFileSync('git',['-C',nested,'init','-q','-b','main']);
  await writeFile(path.join(folder,'a.txt'),'a\n');
  const saved = process.env.PATH;
  process.env.PATH = path.join(temp,'no-git-here');
  resetGitProgram();
  t.after(async()=>{ process.env.PATH = saved; resetGitProgram(); await rm(temp,{recursive:true,force:true}); });
  const session = '55555555-5555-4555-8555-555555555555';
  const changes = createFileChanges(path.join(temp,'state'),async()=>folder);
  const chosen = await changes('choose',{id:session});
  assert.equal(chosen.basis,'session');
  assert.equal(chosen.gitMissing,true);
  await writeFile(path.join(folder,'a.txt'),'b\n');
  const listed = await changes('list',{id:session});
  assert.match(JSON.stringify(listed.files),/a\.txt/u);
  await assert.rejects(changes('branches',{id:session,version:listed.version}),/Git을 찾지 못해/u);
  await rm(folder,{recursive:true,force:true});
  await assert.rejects(changes('list',{id:session}),error=>/찾을 수 없습니다/u.test(error.message) && !/ENOENT/u.test(error.message));
});

// Choosing from the app's panel (quick) answers as soon as the folder is taken: a big folder outside Git gets its
// comparison basis in the background, and the list read after it still compares against the folder as chosen.
test('a folder chosen from the panel is taken at once and its basis is made in the background',async t=>{
  const temp = await mkdtemp(path.join(os.tmpdir(),'snc-quick-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const folder = path.join(temp,'큰 폴더');
  await mkdir(path.join(folder,'docs'),{recursive:true});
  await Promise.all(Array.from({length:1500},(_,i)=>writeFile(path.join(folder,'docs',`page-${i}.md`),`# ${i}\n`.repeat(20))));
  const session = '66666666-6666-4666-8666-666666666666';
  const changes = createFileChanges(path.join(temp,'state'),async()=>folder);
  const started = performance.now();
  const chosen = await changes('choose',{id:session,quick:true});
  const quick = performance.now() - started;
  assert.deepEqual({folder:chosen.folder,loading:chosen.loading,files:chosen.files},{folder,loading:true,files:[]});
  assert.equal((await changes('folder',{id:session})).folder,folder,'the session has its folder right away');
  // The list (read next, quietly) waits for the basis and then compares against the folder as chosen.
  const first = await changes('list',{id:session});
  assert.equal(first.basis,'session');
  assert.deepEqual(first.files,[]);
  await writeFile(path.join(folder,'docs','page-7.md'),'changed\n');
  assert.match(JSON.stringify((await changes('list',{id:session})).files),/page-7\.md/u);
  // Starting a session with the folder chosen before it existed is as quick.
  const draft = createFileChanges(path.join(temp,'state2'),async()=>folder);
  await draft('choose',{id:null,quick:true});
  const begun = await draft('start',{id:'77777777-7777-4777-8777-777777777777',quick:true});
  assert.equal(begun.loading,true);
  assert.ok(quick < 1500,`chosen in ${Math.round(quick)} ms`);
});

// The folder chosen last was deleted (or moved) before the app started again: a new session starts in the newest
// folder chosen before it that still exists, not with none.
test('after a restart a new session starts in the newest chosen folder that still exists',async t=>{
  const temp = await mkdtemp(path.join(os.tmpdir(),'snc-recent-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const [older, newest] = [path.join(temp,'예전 폴더'), path.join(temp,'지운 폴더')];
  for (const folder of [older,newest]) await mkdir(folder);
  const store = path.join(temp,'state');
  let answer = older;
  const first = createFileChanges(store,async()=>answer);
  await first('choose',{id:null,quick:true});
  answer = newest;
  await first('choose',{id:null,quick:true});
  await rm(newest,{recursive:true,force:true});
  const asked = [];
  const again = createFileChanges(store,async last=>{ asked.push(last); return null; });
  assert.equal((await again('list',{id:null})).folder,older);
  await again('choose',{id:null});
  assert.deepEqual(asked,[older],'the dialog opens there too');
});

// 파일·폴더 태그: @ in the command prompt finds files and folders of the session's work folder; the + menu's 파일 태그
// and 폴더 태그 open the system dialog in that folder.
test('file and folder tags: @ finds paths of the work folder (best match first, dependencies left out) and the dialog opens there', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(),'snc-tags-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const root = path.join(temp,'project');
  for (const dir of ['src/app','docs','node_modules/app','.git']) await mkdir(path.join(root,dir),{recursive:true});
  for (const name of ['src/app.js','src/app/main.js','docs/apple.md','README.md','node_modules/app/index.js','.git/config']) await writeFile(path.join(root,name),'x\n');
  const asked = [];
  const changes = createFileChanges(path.join(temp,'state'),async()=>root,{pickPaths:async (kind,near)=>{ asked.push([kind,near]); return [path.join(root,'docs'),'relative/not-taken']; }});
  // No work folder yet: nothing to list.
  assert.deepEqual(await changes('find-paths',{id:'tag-session',query:'app'}),{folder:null,paths:[]});
  await changes('choose',{id:'tag-session',quick:true});
  const found = await changes('find-paths',{id:'tag-session',query:'app'});
  assert.equal(found.folder,root);
  assert.deepEqual(found.paths.slice(0,3),[{path:'src/app',kind:'folder'},{path:'src/app.js',kind:'file'},{path:'docs/apple.md',kind:'file'}]);
  assert.ok(found.paths.every(item => !item.path.startsWith('node_modules') && !item.path.startsWith('.git')));
  // A path typed with a folder, and nothing typed (the top of the folder first).
  assert.deepEqual((await changes('find-paths',{id:'tag-session',query:'src/app/m'})).paths,[{path:'src/app/main.js',kind:'file'}]);
  assert.deepEqual((await changes('find-paths',{id:'tag-session',query:''})).paths.slice(0,3).map(item=>item.path),['docs','src','README.md']);
  // The dialog opens in the work folder; only absolute paths come back.
  assert.deepEqual(await changes('pick-paths',{id:'tag-session',kind:'folder'}),{folder:root,paths:[{path:path.join(root,'docs'),kind:'folder'}]});
  assert.deepEqual(asked,[['folder',root]]);
  await assert.rejects(createFileChanges(path.join(temp,'other'),async()=>root)('pick-paths',{id:null,kind:'file'}),/고를 수 없습니다/u);
});

// A folder of several repositories as the panel opens it (later): only the repository shown is read; the others'
// switches show what was read when they were shown, dropped when their Git records changed since (a Commit, checkout …
// also outside the app); 새로고침 ('repositories') reads them all again.
test('several repositories: only the one shown is read, the others when chosen, kept until their Git records change',async t=>{
  const {root,changes} = await setup(t);
  const repo = async name => {
    const dir = path.join(root,...name.split('/'));
    await mkdir(dir,{recursive:true});
    const run = initRepository(dir);
    await writeFile(path.join(dir,'index.txt'),'v1\n');
    run('add','-A'); run('commit','-qm','init');
    return {dir,run};
  };
  const api = await repo('api'), web = await repo('apps/web'), cli = await repo('tools/cli');
  const switches = result => result.repositories.map(item=>[item.path,item.branch,item.changes,item.read]);
  await changes('choose',{id:'lazy',quick:true});
  // Nothing chosen yet: the first repository is shown and read, the others not (the work folder itself, compared from
  // the session's start, is the last switch).
  await writeFile(path.join(web.dir,'index.txt'),'v2\n');
  const first = await changes('list',{id:'lazy',later:true});
  assert.deepEqual([first.repository,first.basis,first.files],['api','git',[]]);
  assert.deepEqual(switches(first),[['api','main',0,true],['apps/web',null,null,false],['tools/cli',null,null,false],['',null,null,false]]);
  // Chosen: read and shown; the one shown before keeps what was read.
  const chosen = await changes('select-repository',{id:'lazy',repo:'apps/web',later:true});
  assert.deepEqual([chosen.repository,chosen.files,chosen.shown],['apps/web',['index.txt'],web.dir]);
  assert.deepEqual(switches(chosen).slice(0,3),[['api','main',0,true],['apps/web','main',1,true],['tools/cli',null,null,false]]);
  // The choice stays with the session: the next list shows apps/web again.
  assert.equal((await changes('list',{id:'lazy',later:true})).repository,'apps/web');
  // Another branch in api (outside the app): what was kept of it is dropped, and read again when it is chosen.
  api.run('switch','-q','-c','feature');
  assert.deepEqual(switches(await changes('list',{id:'lazy',later:true}))[0],['api',null,null,false]);
  const back = await changes('select-repository',{id:'lazy',repo:'api',later:true});
  assert.deepEqual(switches(back).slice(0,2),[['api','feature',0,true],['apps/web','main',1,true]]);
  // A Commit in apps/web (outside the app) drops what was kept of it too.
  web.run('commit','-qam','v2');
  assert.deepEqual(switches(await changes('list',{id:'lazy',later:true}))[1],['apps/web',null,null,false]);
  // 새로고침: every repository read again.
  await writeFile(path.join(cli.dir,'new.txt'),'new\n');
  const all = await changes('repositories',{id:'lazy'});
  assert.deepEqual(switches(all),[['api','feature',0,true],['apps/web','main',0,true],['tools/cli','main',1,true],['',null,null,false]]);
  assert.equal(all.repository,'api');
  // Without later (other callers) every repository is read, as before, and finds the same.
  const whole = await changes('list',{id:'lazy'});
  assert.deepEqual(whole.repositories,all.repositories);
  // No folder, or a folder without repositories inside: no switches.
  assert.deepEqual((await changes('repositories',{id:'nothing'})).repositories,[]);
});

// What was kept of a repository's switch stays through a fetch that brought nothing (every background fetch writes
// FETCH_HEAD), and is dropped by one that moved a remote branch (a Pull may now be due).
test('several repositories: a fetch that brings commits drops what was kept of the switch, one that brings nothing does not',async t=>{
  const {root,store,changes} = await setup(t);
  const others = path.dirname(store);
  const origin = path.join(others,'origin.git');
  execFileSync('git',['init','-q','--bare','-b','main',origin]);
  const dirs = {};
  for (const name of ['one','two']) {
    dirs[name] = path.join(root,name);
    await mkdir(dirs[name]);
    const run = initRepository(dirs[name]);
    run('commit','-q','--allow-empty','-m','init');
  }
  const run = (...args) => execFileSync('git',['-C',dirs.one,...args],{stdio:'pipe'}).toString();
  run('remote','add','origin',origin); run('push','-q','-u','origin','main');
  await changes('choose',{id:'kept',quick:true});
  await changes('list',{id:'kept',later:true});
  const kept = async () => (await changes('select-repository',{id:'kept',repo:'two',later:true})).repositories[0];
  // one was shown (and its background fetch brought nothing): still kept when two is shown.
  await new Promise(resolve=>setTimeout(resolve,700));
  assert.deepEqual(await kept().then(item=>[item.path,item.read,item.upstream]),['one',true,{ahead:0,behind:0}]);
  run('fetch','-q');
  assert.equal((await kept()).read,true);
  // Someone pushes; a fetch brings it: dropped, and read again (Pull due) when one is shown.
  const other = path.join(others,'other');
  execFileSync('git',['clone','-q',origin,other]);
  execFileSync('git',['-C',other,'-c','user.name=O','-c','user.email=o@example.invalid','commit','-q','--allow-empty','-m','theirs']);
  execFileSync('git',['-C',other,'push','-q']);
  run('fetch','-q');
  assert.equal((await kept()).read,false);
  const shown = await changes('select-repository',{id:'kept',repo:'one',later:true});
  assert.deepEqual([shown.upstream,shown.repositories[0].upstream],[{ahead:0,behind:1},{ahead:0,behind:1}]);
});

// Requests no longer wait for every earlier one: reading goes on while another session's Git change (here a Fetch
// from a slow remote) runs, and a list of the same folder read meanwhile is not kept as the basis for an action.
test('reading does not wait for another session\'s slow Git change, and a list read meanwhile is not used for actions',async t=>{
  const {root,store,changes} = await setup(t);
  const others = path.dirname(store);
  const origin = path.join(others,'origin.git');
  execFileSync('git',['init','-q','--bare','-b','main',origin]);
  const run = initRepository(root);
  await writeFile(path.join(root,'a.txt'),'1\n');
  run('add','-A'); run('commit','-qm','one');
  run('remote','add','origin',origin); run('push','-q','-u','origin','main');
  // The remote answers after a second.
  run('config','remote.origin.uploadpack','sleep 1; git-upload-pack');
  const second = path.join(others,'second');
  await mkdir(second);
  const run2 = initRepository(second);
  await writeFile(path.join(second,'b.txt'),'1\n');
  run2('add','-A'); run2('commit','-qm','one');
  const a = await changes('choose',{id:'slow-a'});
  await changes('use-paths',{id:'slow-b',paths:[second]});
  await changes('use-paths',{id:'slow-c',paths:[root]});
  await changes('list',{id:'slow-b'});
  const events = [];
  const note = (name, promise) => promise.then(value=>{ events.push(name); return value; },error=>{ events.push(name); throw error; });
  const fetched = note('fetch',changes('fetch',{id:'slow-a',version:a.version,remoteName:'origin',expectedBranch:'main'}));
  const own = note('own history',changes('history',{id:'slow-a',version:a.version}));
  const other = note('other list',changes('list',{id:'slow-b'}));
  const folders = note('folders',changes('folders',{ids:['slow-a','slow-b']}));
  const same = note('same folder list',changes('list',{id:'slow-c'}));
  assert.match((await fetched).message,/가져왔습니다/u);
  // The session's own reading waits for its change (and then asks for a new list, as before).
  await assert.rejects(own,/새로고침/u);
  const [listedB,listedC] = await Promise.all([other,same,folders]);
  assert.deepEqual(events.slice(-2),['fetch','own history']);
  assert.ok(events.indexOf('other list') < events.indexOf('fetch') && events.indexOf('folders') < events.indexOf('fetch'),events.join(' → '));
  // Another folder's list is the basis for that session's next action; one of the folder being fetched is not.
  assert.equal((await changes('branches',{id:'slow-b',version:listedB.version})).branch,'main');
  await assert.rejects(changes('branches',{id:'slow-c',version:listedC.version}),/새로고침/u);
  const again = await changes('list',{id:'slow-c'});
  assert.deepEqual((await changes('branches',{id:'slow-c',version:again.version})).remote.map(item=>item.name),['main']);
  // Each session keeps its own list: listing one does not make another's out of date.
  const listedA = await changes('list',{id:'slow-a'});
  await changes('list',{id:'slow-b'});
  assert.equal((await changes('branches',{id:'slow-a',version:listedA.version})).branch,'main');
});

// Background fetches of a folder of many repositories run a few at a time, the repository shown first.
test('background fetches run three at a time, and the repository shown goes ahead of those waiting',async t=>{
  const temp = await mkdtemp(path.join(os.tmpdir(),'snc-fetches-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const seconds = {r1:0.3,r2:1.2,r3:1.2,r4:0.3,r5:0.3};
  const repositories = {};
  for (const [name,wait] of Object.entries(seconds)) {
    const dir = path.join(temp,name), origin = path.join(temp,name + '.git');
    await mkdir(dir);
    execFileSync('git',['init','-q','--bare','-b','main',origin]);
    const run = initRepository(dir);
    run('commit','-q','--allow-empty','-m','one');
    run('remote','add','origin',origin); run('push','-q','-u','origin','main');
    run('config','remote.origin.uploadpack',`sleep ${wait}; git-upload-pack`);
    repositories[name] = dir;
  }
  const started = Date.now(), done = [];
  const finished = Object.keys(seconds).map(name=>new Promise(resolve=>{
    assert.equal(freshenUpstream(repositories[name],{every:0,onDone:ok=>{ done.push([name,ok,Date.now() - started]); resolve(); }}),true);
  }));
  // r5 is shown now: it goes ahead of r4, which waits.
  assert.equal(freshenUpstream(repositories.r5,{first:true}),true);
  assert.equal(freshenUpstream(repositories.r1,{first:true}),false,'r1 is fetching already');
  await Promise.all(finished);
  const order = done.map(([name])=>name);
  assert.ok(done.every(([,ok])=>ok),JSON.stringify(done));
  assert.ok(order.indexOf('r5') < order.indexOf('r4'),order.join(' '));
  // Three at a time: r4 started only after r1 and then r5 were done (all at once, it was done after 0.3 seconds).
  assert.ok(done.find(([name])=>name === 'r4')[2] >= 850,JSON.stringify(done));
});

// 선택 폐기 · 전부 폐기: added files deleted, changed ones back to the last Commit, deleted ones back; only the files
// picked; a file changed again after the list was read is left alone and named.
test('선택 폐기는 고른 파일만, 전부 폐기는 목록 전체를 기준으로 되돌리고 추가된 파일은 삭제한다', async t => {
  const {root,changes} = await setup(t);
  const run = (...args) => execFileSync('git',['-C',root,...args]).toString();
  run('init','-q','-b','main'); run('config','user.email','t@example.test'); run('config','user.name','T');
  for (const name of ['a.txt','b.txt','gone.txt']) await writeFile(path.join(root,name),'원래 '+name+'\n');
  run('add','-A'); run('commit','-qm','init');
  await writeFile(path.join(root,'a.txt'),'바뀜\n');
  await writeFile(path.join(root,'b.txt'),'바뀜\n');
  await writeFile(path.join(root,'new.txt'),'새 파일\n');
  await mkdir(path.join(root,'sub'));
  await writeFile(path.join(root,'sub','staged.txt'),'스테이징한 새 파일\n');
  run('add','sub/staged.txt');
  await rm(path.join(root,'gone.txt'));
  let listed = await changes('choose',{id:'discard-many'});
  assert.deepEqual(listed.files,['a.txt','b.txt','gone.txt','new.txt','sub/staged.txt']);
  // Only the files picked.
  const some = await changes('discard-all',{id:'discard-many',version:listed.version,names:['a.txt','new.txt']});
  assert.match(some.message,/변경 1개 폐기 · 추가 파일 1개 삭제했습니다/u);
  assert.equal(await readFile(path.join(root,'a.txt'),'utf8'),'원래 a.txt\n');
  await assert.rejects(readFile(path.join(root,'new.txt')));
  assert.equal(await readFile(path.join(root,'b.txt'),'utf8'),'바뀜\n');
  // A name not in the list, or an old list, is refused.
  listed = await changes('list',{id:'discard-many'});
  await assert.rejects(changes('discard-all',{id:'discard-many',version:listed.version,names:['nope.txt']}),/폐기할 파일을 고르세요/u);
  await assert.rejects(changes('discard-all',{id:'discard-many',version:listed.version,names:[]}),/폐기할 파일을 고르세요/u);
  // Everything left; a file changed again since the list was read stays as it is and is named.
  await writeFile(path.join(root,'b.txt'),'더 바뀜\n');
  const every = await changes('discard-all',{id:'discard-many',version:listed.version});
  assert.match(every.message,/추가 파일 1개 삭제 · 지운 파일 1개 복원했습니다\. 그대로 둔 파일 1개: b\.txt/u);
  assert.equal(await readFile(path.join(root,'gone.txt'),'utf8'),'원래 gone.txt\n');
  await assert.rejects(readFile(path.join(root,'sub','staged.txt')));
  assert.equal(await readFile(path.join(root,'b.txt'),'utf8'),'더 바뀜\n');
  listed = await changes('list',{id:'discard-many'});
  assert.match((await changes('discard-all',{id:'discard-many',version:listed.version})).message,/변경 1개 폐기했습니다/u);
  assert.deepEqual((await changes('list',{id:'discard-many'})).files,[]);
  assert.equal(run('status','--porcelain'),'');
});

test('Git이 없는 폴더에서도 전부 폐기는 세션 시작 때로 되돌린다(추가 삭제, 변경·삭제 복원)', async t => {
  const {root,changes} = await setup(t);
  await writeFile(path.join(root,'keep.txt'),'처음\n');
  await writeFile(path.join(root,'gone.txt'),'처음 gone\n');
  await changes('choose',{id:'plain-discard'});
  await writeFile(path.join(root,'keep.txt'),'바뀜\n');
  await writeFile(path.join(root,'added.txt'),'새로\n');
  await rm(path.join(root,'gone.txt'));
  let listed;
  for (let i = 0; i < 50; i++) { listed = await changes('list',{id:'plain-discard'}); if (listed.basis && listed.files.length === 3) break; await new Promise(r => setTimeout(r,100)); }
  assert.deepEqual(listed.files,['added.txt','gone.txt','keep.txt']);
  const result = await changes('discard-all',{id:'plain-discard',version:listed.version});
  assert.match(result.message,/변경 1개 폐기 · 추가 파일 1개 삭제 · 지운 파일 1개 복원했습니다/u, result.message);
  assert.equal(await readFile(path.join(root,'keep.txt'),'utf8'),'처음\n');
  assert.equal(await readFile(path.join(root,'gone.txt'),'utf8'),'처음 gone\n');
  await assert.rejects(readFile(path.join(root,'added.txt')));
});

test('선택 Commit은 고른 파일만 Commit하고 나머지 변경과 스테이징은 그대로 둔다', async t => {
  const {root,changes} = await setup(t);
  const run = (...args) => execFileSync('git',['-C',root,...args]).toString();
  run('init','-q','-b','main'); run('config','user.email','t@example.test'); run('config','user.name','T');
  for (const name of ['a.txt','b.txt','gone.txt']) await writeFile(path.join(root,name),'원래\n');
  run('add','-A'); run('commit','-qm','init');
  await writeFile(path.join(root,'a.txt'),'바뀜\n');
  await writeFile(path.join(root,'b.txt'),'바뀜\n');
  await writeFile(path.join(root,'new.txt'),'새 파일\n');
  await rm(path.join(root,'gone.txt'));
  let listed = await changes('choose',{id:'commit-some'});
  const result = await changes('commit',{id:'commit-some',version:listed.version,message:'고른 것만',expectedBranch:'main',names:['a.txt','new.txt','gone.txt']});
  assert.match(result.message,/main에 고른 파일 3개를 Commit했습니다: 고른 것만/u);
  assert.equal(result.branch,'main');
  assert.deepEqual(run('show','--name-only','--format=','HEAD').trim().split('\n').sort(),['a.txt','gone.txt','new.txt']);
  assert.equal(run('status','--porcelain').trim(),'M b.txt');
  // A name not in the list is refused; without names every change goes in.
  listed = await changes('list',{id:'commit-some'});
  await assert.rejects(changes('commit',{id:'commit-some',version:listed.version,message:'x',expectedBranch:'main',names:['nope.txt']}),/Commit할 파일을 고르세요/u);
  await changes('commit',{id:'commit-some',version:listed.version,message:'나머지',expectedBranch:'main'});
  assert.equal(run('status','--porcelain'),'');
});

test('Push 확인: 원격에 없는 Commit을 최신순으로 보여 주고, 고른 Commit까지만 Push하면 그 뒤 Commit은 남는다', async t => {
  const {root,changes} = await setup(t);
  const remote = root + '-remote.git';
  t.after(()=>rm(remote,{recursive:true,force:true}));
  execFileSync('git',['init','-q','--bare','-b','main',remote]);
  const run = (...args) => execFileSync('git',['-C',root,...args]).toString();
  run('init','-q','-b','main'); run('config','user.email','t@example.test'); run('config','user.name','T');
  await writeFile(path.join(root,'a.txt'),'0\n'); run('add','-A'); run('commit','-qm','시작');
  run('remote','add','origin',remote); run('push','-q','-u','origin','main');
  for (const n of [1,2,3]) { await writeFile(path.join(root,'a.txt'),`${n}\n`); run('commit','-qam',`변경 ${n}`); }
  let listed = await changes('choose',{id:'push-pick'});
  const list = await changes('unpushed',{id:'push-pick',version:listed.version});
  assert.equal(list.upstream,'origin/main');
  assert.deepEqual(list.commits.map(item=>item.subject),['변경 3','변경 2','변경 1']);
  // What a commit to be pushed changed can be seen first; a commit already on the remote is not read.
  const files = await changes('unpushed-files',{id:'push-pick',version:listed.version,oid:list.commits[0].oid});
  assert.deepEqual(files.files.map(file=>[file.status,file.path,file.added,file.deleted]),[['M','a.txt',1,1]]);
  await assert.rejects(changes('unpushed-files',{id:'push-pick',version:listed.version,oid:run('rev-parse','HEAD~3').trim()}),/Commit 목록이 바뀌었습니다/u);
  // Up to 변경 2: 변경 1 and 2 go, 변경 3 stays here.
  const upTo = list.commits[1].oid;
  const pushed = await changes('push',{id:'push-pick',version:listed.version,remoteName:'origin',name:'main',expectedBranch:'main',upTo});
  assert.match(pushed.message,/까지 푸시했습니다/u);
  assert.equal(execFileSync('git',['-C',remote,'rev-parse','main']).toString().trim(),upTo);
  listed = await changes('list',{id:'push-pick'});
  run('fetch','-q','origin');
  assert.deepEqual((await changes('unpushed',{id:'push-pick',version:listed.version})).commits.map(item=>item.subject),['변경 3']);
  // A commit not in the list (already pushed) is refused; without upTo the branch goes.
  await assert.rejects(changes('push',{id:'push-pick',version:listed.version,remoteName:'origin',name:'main',expectedBranch:'main',upTo}),/Commit 목록이 바뀌었습니다/u);
  await changes('push',{id:'push-pick',version:listed.version,remoteName:'origin',name:'main',expectedBranch:'main'});
  assert.equal(execFileSync('git',['-C',remote,'rev-parse','main']).toString().trim(),run('rev-parse','HEAD').trim());
});
