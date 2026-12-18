import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, symlink, mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileProposals, mentionedPaths, nameFromLine, parseFileCommand} from '../web/file-proposals.mjs';
import {createFileChanges} from '../file-changes.mjs';

test('explicit file instructions and path= code blocks become files to save; unsafe paths are refused', () => {
  assert.deepEqual(parseFileCommand('파일 추가 src/a.js: console.log(1)'), {name:'src/a.js', content:'console.log(1)'});
  assert.deepEqual(parseFileCommand('파일 변경 README.md:\n# 제목\n본문'), {name:'README.md', content:'# 제목\n본문'});
  assert.deepEqual(parseFileCommand('파일 삭제 old.txt'), {name:'old.txt', content:null});
  assert.equal(parseFileCommand('파일 추가 ../x.js: a'), null);
  assert.equal(parseFileCommand('파일 추가 /etc/passwd: a'), null);
  assert.equal(parseFileCommand('로그인 파일 고쳐줘'), null);
  assert.deepEqual(parseFileCommand('a.txt 삭제해줘'), {name:'a.txt', content:null});
  assert.deepEqual(parseFileCommand('src/old.js 파일 지워줘'), {name:'src/old.js', content:null});
  assert.equal(parseFileCommand('로그인 버그 삭제해줘'), null);
  const answer = '설명\n```js path=src/app.js\nconst a = 1;\n```\n표\n```json\n{"x":1}\n```\n```python file="tools/run.py"\nprint(1)\n```\n```js path=../evil.js\nx\n```';
  assert.deepEqual(fileProposals(answer), [{name:'src/app.js', content:'const a = 1;\n'}, {name:'tools/run.py', content:'print(1)\n'}]);
  assert.deepEqual(fileProposals('```delete path=old.js\n```'), [{name:'old.js', content:null}]);
  // A file name on the line above a block also names it; addresses and prose do not.
  assert.deepEqual(fileProposals('**src/app.js**\n```js\nconst a = 1;\n```\n### README.md\n```md\n# t\n```\nhttps://a.com/b.js\n```js\nno\n```\n예시입니다\n```js\nno\n```'),
    [{name:'src/app.js', content:'const a = 1;\n'}, {name:'README.md', content:'# t\n'}]);
  assert.equal(nameFromLine('파일: tools/run.py'), 'tools/run.py');
  // A model closing a delete block on its own line must not swallow the next block (seen with a real model).
  assert.deepEqual(fileProposals('```delete path=notes.txt``\n\n```md path=README.md\n# 소개\n```'),
    [{name:'notes.txt', content:null}, {name:'README.md', content:'# 소개\n'}]);
  assert.deepEqual(mentionedPaths('src/app.js의 버그 고치고 README.md도 수정해줘. https://example.com/a.js, www.naver.com 제외'), ['src/app.js','README.md']);
});

test('the work folder takes new, changed and removed files and refuses stale or escaping writes', async t => {
  const root = await mkdtemp(join(tmpdir(),'snc-work-files-'));
  const store = await mkdtemp(join(tmpdir(),'snc-work-store-'));
  t.after(()=>Promise.all([rm(root,{recursive:true,force:true}),rm(store,{recursive:true,force:true})]));
  const files = createFileChanges(store, async()=>root, {account:()=>'account'});
  await files('choose',{});
  const fresh = await files('read',{name:'src/new.js'});
  assert.equal(fresh.exists,false);
  assert.equal((await files('write',{name:'src/new.js',content:'a\n',expected:fresh.hash})).kind,'create');
  assert.equal(await readFile(join(root,'src/new.js'),'utf8'),'a\n');
  const current = await files('read',{name:'src/new.js'});
  await assert.rejects(files('write',{name:'src/new.js',content:'b\n',expected:fresh.hash}),/바뀌었습니다/u);
  assert.equal((await files('write',{name:'src/new.js',content:'b\n',expected:current.hash})).kind,'replace');
  await assert.rejects(files('write',{name:'../escape.js',content:'x'}),/상대 경로/u);
  await mkdir(join(store,'outside'));
  await symlink(join(store,'outside'),join(root,'linked'));
  await assert.rejects(files('write',{name:'linked/x.js',content:'x'}),/링크/u);
  const before = await files('read',{name:'src/new.js'});
  assert.equal((await files('write',{name:'src/new.js',content:null,expected:before.hash})).kind,'remove');
  assert.equal((await files('read',{name:'src/new.js'})).exists,false);
});

test('each session keeps its own work folder, listed for the session list', async t => {
  const first = await mkdtemp(join(tmpdir(),'snc-folder-a-'));
  const second = await mkdtemp(join(tmpdir(),'snc-folder-b-'));
  const store = await mkdtemp(join(tmpdir(),'snc-folder-store-'));
  t.after(()=>Promise.all([first,second,store].map(item=>rm(item,{recursive:true,force:true}))));
  let pick = first;
  const files = createFileChanges(store, async()=>pick, {account:()=>'account'});
  assert.equal((await files('choose',{id:'session-a'})).folder, first);
  pick = second;
  assert.equal((await files('choose',{id:'session-b'})).folder, second);
  const {folders} = await files('folders',{ids:['session-a','session-b','session-c']});
  assert.deepEqual(folders, {'session-a':first,'session-b':second});
  await files('write',{id:'session-a',name:'a.txt',content:'A\n'});
  assert.equal(await readFile(join(first,'a.txt'),'utf8'),'A\n');
});
