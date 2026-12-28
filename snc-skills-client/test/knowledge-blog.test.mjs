import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createFakeKnowledgeBlog} from '../scripts/fake-knowledge-blog.mjs';
import {compare, configured, createBlogStore, defaultLayout, postBody, readPost, validSettings} from '../knowledge-blog.mjs';
import {mergeTasks, readTask, taskMarker} from '../task-board.mjs';
import {createKnowledgeBlogService} from '../knowledge-blog-service.mjs';
import {createLessons} from '../lessons.mjs';

test('marker: a post carries its document id, time and content hash; an edit on the blog is noticed', () => {
  const doc = {id: 'wiki/a', title: 'A', content: '본문\n둘째 줄', updated: '2026-12-01T00:00:00.000Z'};
  const body = postBody(doc);
  assert.match(body, /\[SNC id=wiki\/a updated=2026-12-01T00:00:00.000Z hash=[0-9a-f]{16}\]$/u);
  const same = readPost({url: 'u', title: 'A', body, date: '2026-12-20T00:00:00Z'});
  assert.equal(same.id, 'wiki/a');
  assert.equal(same.content, doc.content);
  assert.equal(same.updated, doc.updated, 'unchanged post: the time of the marker');
  const edited = readPost({url: 'u', title: 'A', body: body.replace('둘째 줄', '고친 줄'), date: '2026-12-20T00:00:00Z'});
  assert.equal(edited.editedOnBlog, true);
  assert.equal(edited.updated, '2026-12-20T00:00:00.000Z', 'edited on the blog: the post date');
  assert.equal(readPost({url: 'u', title: 'x', body: '그냥 글'}).id, null);
});

test('compare: only in the app → upload, only on the blog → download, both changed → the later one', () => {
  const local = [
    {id: 'a', content: '같음', updated: '2026-01-01'},
    {id: 'b', content: '앱만', updated: '2026-01-01'},
    {id: 'c', content: '앱이 최신', updated: '2026-03-01'},
    {id: 'd', content: '블로그가 최신(앱)', updated: '2026-01-01'},
  ];
  const remote = [
    {id: 'a', url: '1', content: '같음', updated: '2025-01-01'},
    {id: 'c', url: '3', content: '예전', updated: '2026-02-01'},
    {id: 'd', url: '4', content: '블로그가 최신', updated: '2026-02-01'},
    {id: 'e', url: '5', content: '블로그만', updated: '2026-02-01'},
  ];
  const plan = compare(local, remote);
  assert.deepEqual(plan.same.map(doc => doc.id), ['a']);
  assert.deepEqual(plan.upload.map(doc => doc.id), ['b']);
  assert.deepEqual(plan.toBlog.map(doc => [doc.id, doc.url]), [['c', '3']]);
  assert.deepEqual(plan.toApp.map(doc => doc.id), ['d']);
  assert.deepEqual(plan.download.map(doc => doc.id), ['e']);
});

test('settings: board addresses, one company account for every blog', () => {
  const settings = validSettings({urls: {common: 'http://blog/common/', personal: 'http://blog/personal'},
    login: {account: 'E1234', sealed: 'S'}});
  assert.equal(settings.urls.common, 'http://blog/common');
  assert.deepEqual(settings.login, {account: 'E1234', sealed: 'S'});
  assert.equal(settings.urls.personal, 'http://blog/personal');
  assert.throws(() => validSettings({urls: {common: 'file:///x'}}), /지식 지도 블로그 주소/u);
  // Earlier settings kept an account per task board: it becomes the one account. Which screens may open.
  const task = validSettings({urls: {task: 'http://t/task', 'task-end': 'http://t/end'}, logins: {task: {account: 'E1', sealed: 'S'}, 'task-end': {account: ''}}});
  assert.deepEqual(task.login, {account: 'E1', sealed: 'S'});
  assert.equal(validSettings({sso: {url: 'http://sso'}}).sso, undefined, 'the SSO address is not asked for any more');
  assert.deepEqual(configured(task), {knowledge: false, task: true});
  assert.deepEqual(configured(settings), {knowledge: false, task: false});
  // Earlier settings kept the knowledge blog's layout at the top level.
  assert.equal(validSettings({layout: defaultLayout, layoutBy: 'codex'}).layouts.knowledge.by, 'codex');
});

test('task marker: the same task on task and task-end; finished wins, asked-for ones show until posted', () => {
  const marker = taskMarker({id: 'task-1', kind: '개발', by: 'E1', at: '2026-12-22T01:00:00.000Z'});
  assert.equal(marker, '[SNC task=task-1 kind=개발 by=E1 at=2026-12-22T01:00:00.000Z]');
  const open = readTask({url: 'u1', title: '[개발] 로그인', content: '본문\n\n' + marker}, 'task');
  assert.deepEqual([open.id, open.kind, open.by, open.body], ['task-1', '개발', 'E1', '본문']);
  const ended = readTask({url: 'u2', title: '[완료] [개발] 로그인', content: '본문\n## 완료 처리\n' + taskMarker({id: 'task-1', kind: '개발', by: 'E1', at: 'x', done: 'y', doneBy: 'E2'})}, 'task-end');
  assert.equal(ended.title, '[개발] 로그인');
  assert.equal(ended.doneBy, 'E2');
  assert.equal(readTask({content: '그냥 글'}, 'task'), null);
  const merged = mergeTasks({open: [open], ended: [ended], pending: [{id: 'task-2', kind: '테스트', at: 'z', title: '새 요청'}]});
  assert.deepEqual(merged.map(task => [task.id, task.status]), [['task-2', 'posting'], ['task-1', 'done']]);
});

// A reader that logs in to the stand-in SSO and reads the blog's HTML pages (the app reads them in the work browser).
function httpReader(fake) {
  let cookie = '';
  const signed = [], menus = [];
  const get = async url => {
    const response = await fetch(url, {headers: {cookie}, redirect: 'manual'});
    if (response.status === 302) throw Object.assign(new Error('login'), {code: 'LOGIN'});
    return response.text();
  };
  const text = html => html.replace(/<[^>]+>/gu, '').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"').replace(/&#39;/gu, "'").replace(/&amp;/gu, '&');
  const one = async url => {
    const post = await get(url);
    const title = /<h1 class="post-title">([\s\S]*?)<\/h1>/u.exec(post);
    if (!title) return null;
    return readPost({url, title: text(title[1]), body: text(/<div class="post-body">([\s\S]*?)<\/div>/u.exec(post)[1]), date: /<time class="post-date">([^<]+)</u.exec(post)[1]});
  };
  const hidden = new Set(); // addresses the list does not show (a list the read way misses in part)
  async function listed(board, start, hide = hidden) {
    const out = [];
    let next = start;
    while (next) {
      const html = await get(next);
      for (const [, href] of html.matchAll(/class="post-link" href="([^"]+)"/gu))
        if (!hide.has(new URL(href, board).href)) out.push(await one(new URL(href, board).href));
      const more = /class="next" href="([^"]+)"/u.exec(html);
      next = more ? new URL(more[1].replaceAll('&amp;', '&'), board).href : null;
    }
    return out;
  }
  return {
    hidden, searched: [],
    posts: board => listed(board, board),
    // The board's search (by title), and one post at its address.
    async search(board, layout, query) { this.searched.push(query); return listed(board, board + '?q=' + encodeURIComponent(query), new Set()); },
    read: url => one(url),
    // The company login (SSO) with the account and password from 설정.
    // The link of the menu named `name` on the page at `url`.
    async menuLink({url, name}) {
      menus.push(name);
      const html = await get(url);
      const found = [...html.matchAll(new RegExp('<a [^>]*href="([^"]+)"[^>]*>([^<]*)</a>', 'gu'))].find(([, , text]) => text.trim() === name);
      return found ? new URL(found[1], url).href : null;
    },
    async signIn({account, password}) {
      signed.push({account, password});
      const response = await fetch(fake.ssoUrl() + '/login', {method: 'POST', redirect: 'manual',
        headers: {'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({username: account, password})});
      cookie = response.headers.get('set-cookie').split(';')[0];
    },
    signed, menus,
    cookie: () => cookie,
  };
}
// The same reader that also does the learned ways (blog-recipes.mjs) over the blog's own forms, as the work browser
// does on its pages. fail: {write|remove|message: message} makes that step fail (the pages changed).
function learnedReader(fake, fail = {}) {
  const reader = httpReader(fake);
  const done = [];
  const post = (url, fields) => fetch(url, {method: 'POST', redirect: 'manual',
    headers: {cookie: reader.cookie(), 'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(fields)});
  return Object.assign(reader, {
    done, fail,
    async write({boardUrl, postUrl, recipe, title, body}) {
      if (fail.write) throw new Error(fail.write);
      assert(recipe.write.title && recipe.write.submit, 'a learned way');
      const response = await post(postUrl ? postUrl + '/edit' : boardUrl + '/write', {title, body});
      done.push(['write', title]);
      return {url: new URL(response.headers.get('location'), boardUrl).href, shown: true};
    },
    async remove({postUrl, expect = null}) {
      if (fail.remove) throw new Error(fail.remove);
      if (expect && !(await (await fetch(postUrl, {headers: {cookie: reader.cookie()}})).text()).replace(/\s+/gu, '').includes(expect.replace(/\s+/gu, ''))) throw new Error('not that post');
      await post(postUrl + '/delete', {});
      done.push(['remove', postUrl]);
      return {removed: true};
    },
    async message({url, to, text}) {
      if (fail.message) throw new Error(fail.message);
      await post(url, {to, text});
      done.push(['message', to]);
      return {sent: true, to};
    },
  });
}
// What Codex does on the blog's pages: write (or edit) each prepared post exactly as its file says.
async function postAs(fake, cookie, boardAddress, folder, only = Infinity) {
  const list = JSON.parse(await readFile(path.join(folder, 'list.json'), 'utf8'));
  for (const item of list.slice(0, only)) {
    const [title, ...rest] = (await readFile(path.join(folder, item.file), 'utf8')).replace(/\n$/u, '').split('\n');
    const target = item.url ? item.url + '/edit' : boardAddress + '/write';
    const response = await fetch(target, {method: 'POST', redirect: 'manual', headers: {cookie, 'content-type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({title, body: rest.join('\n')})});
    assert.equal(response.status, 302, target);
  }
  return list.length;
}

test('sync with the knowledge blog: compare, take what is new, prepare the rest for Codex, then nothing left', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'snc-blog-'));
  const fake = createFakeKnowledgeBlog({perPage: 3});
  await fake.ready;
  t.after(async () => { await fake.close(); await rm(temp, {recursive: true, force: true}); });
  // The app's verified knowledge: two Wiki pages and a skill.
  const knowledge = path.join(temp, 'knowledge');
  await mkdir(path.join(knowledge, 'wiki', 'dev'), {recursive: true});
  await mkdir(path.join(knowledge, 'skills', 'snc-x'), {recursive: true});
  await writeFile(path.join(knowledge, 'wiki', 'dev', 'a.md'), '---\nid: snc-a\ntitle: 가 문서\nupdated: 2026-11-01\nvisibility: public\n---\n\n# 가\n본문 가\n');
  await writeFile(path.join(knowledge, 'wiki', 'dev', 'b.md'), '---\nid: snc-b\ntitle: 나 문서\nupdated: 2026-11-02\nvisibility: public\n---\n\n# 나\n본문 나\n');
  await writeFile(path.join(knowledge, 'wiki', 'dev', 'p.md'), '---\nid: snc-private\ntitle: 비공개\nvisibility: private\n---\n비공개\n');
  await writeFile(path.join(knowledge, 'skills', 'snc-x', 'SKILL.md'), '---\nname: snc-x\ndescription: 스킬\n---\n\n스킬 본문\n');
  const lessons = createLessons({directory: path.join(temp, 'lessons'), account: () => 'E1001'});
  await lessons.add({text: '테스트는 npm test로 돌린다.', by: 'user'});
  const store = createBlogStore(temp);
  const reader = httpReader(fake);
  const indexed = [];
  const service = createKnowledgeBlogService({file: path.join(temp, 'blog.json'), store, knowledgeRoot: knowledge, lessons: () => lessons,
    projects: async () => [{id: 'shop', name: '쇼핑몰', brief: '# 리소스 지도 요약\n- POST /api/orders — 사용: orders', at: '2026-12-01T00:00:00.000Z'}],
    reader, search: {indexBlog: docs => indexed.push(...docs)}});
  const blog = fake.blogUrl();
  const urls = {common: blog + '/common', personal: blog + '/personal', resources: blog + '/resources'};
  await service.save({urls});

  // No account yet: the personal board waits for its 사번, and nothing logs in.
  await assert.rejects(service.start('personal', 'compare').then(() => service.wait()), /계정 ID\(사번\)/u);
  await assert.rejects(service.check(), /계정 ID와 패스워드/u);
  // The one company account: the app logs in where a blog sends it to the SSO (the ID is the 사번).
  const saved = await service.save({urls, login: {account: 'E1001', password: 'pw-k'}});
  assert.equal(saved.account, 'E1001');
  assert.deepEqual(saved.settings.login, {account: 'E1001', hasPassword: true});
  assert.equal((await service.check()).signedIn, 'common');
  assert.deepEqual(reader.signed.at(-1), {account: 'E1001', password: 'pw-k'});

  // Someone wrote a page on the blog directly (no marker: not a synced document, left alone) and one with a marker.
  fake.write('common', {title: '메모', body: '그냥 메모'});
  fake.write('common', {title: '블로그에만', body: postBody({id: 'wiki/blog-only', content: '# 블로그 문서\n블로그에서 쓴 공통 지식', updated: '2026-12-10T00:00:00.000Z'})});

  // The blog's format is unknown: nothing is read until Codex has learned it (layout.json in its work folder).
  await service.start('common', 'compare');
  await assert.rejects(service.wait(), /규격을 아직 모릅니다/u);
  assert.equal((await service.state()).job.code, 'LAYOUT');
  await service.start('common', 'learn');
  const learn = (await service.wait()).learn;
  assert.match(learn.request, /layout\.json/u);
  assert.match(learn.request, /글을 쓰거나 고치지 않는다/u);
  await writeFile(path.join(learn.folder, 'layout.json'), JSON.stringify({...defaultLayout, checked: {listItems: 2, firstTitle: '블로그에만'}}));
  const learned = await service.state();
  assert.equal(learned.layoutReady.knowledge, true);
  assert.equal(learned.layoutReady.task, false, 'each blog has its own layout');
  assert.equal(learned.settings.layouts.knowledge.by, 'codex');
  assert.equal(learned.settings.layouts.knowledge.layout.postBody, defaultLayout.postBody);

  // 공통: initial setup — the app's 3 public pages go up (by Codex), the blog-only page comes down.
  await service.start('common', 'sync');
  const first = await service.wait();
  // (The counts are as things are after the run: the page taken from the blog is now the same; before: as compared.)
  assert.deepEqual(first.before, {same: 0, upload: 3, download: 1, toBlog: 0, toApp: 0, copies: 0, held: 0});
  assert.deepEqual(first.counts, {same: 1, upload: 3, download: 0, toBlog: 0, toApp: 0, copies: 0, held: 0});
  // (What was compared: the app's 3 documents, the 2 posts read — one with the app's marker, one without.)
  assert.deepEqual(first.read, {local: 3, listed: 2, marked: 1, unmarked: 1, unread: 0, search: false});
  assert.equal(first.taken, 1);
  assert.deepEqual(indexed.map(doc => doc.id), ['wiki/blog-only'], 'the page from the blog is searchable');
  assert.match(first.upload.request, /지식 블로그의 지식 지도 게시판/u);
  assert.match(first.upload.request, /\[SNC id=/u);
  assert.equal((await readdir(first.upload.folder)).filter(name => name.endsWith('.txt')).length, 3);
  assert.equal(await postAs(fake, reader.cookie(), blog + '/common', first.upload.folder), 3);
  await service.start('common', 'compare');
  const second = await service.wait();
  assert.deepEqual(second.counts, {same: 4, upload: 0, download: 0, toBlog: 0, toApp: 0, copies: 0, held: 0}, 'after Codex posted: all the same (5 posts over 2 pages)');

  // Edited on the blog later: the blog's is newer → the app takes it.
  const posted = [...fake.boards.get('common')].find(post => post.title === '가 문서');
  posted.body = posted.body.replace('본문 가', '본문 가 (블로그에서 고침)');
  posted.updatedAt = '2026-12-20T00:00:00.000Z';
  await service.start('common', 'pull');
  const pulled = await service.wait();
  assert.deepEqual([pulled.before.toApp, pulled.taken, pulled.counts.toApp, pulled.counts.same], [1, 1, 0, 4], 'taken: the counts are as things are after it');
  assert.match((await store.list('common')).find(doc => doc.id === 'wiki/snc-a').content, /블로그에서 고침/u);

  // 개별: the person's own board is the blog's menu named by the 사번 (계정 ID), found on the 개별 지식 지도 page;
  // the lesson goes there, and a lesson written there comes back with its id kept.
  await service.start('personal', 'sync');
  const mine = await service.wait();
  assert.equal(mine.url, blog + '/personal/E1001');
  assert.deepEqual(reader.menus, ['E1001']);
  assert.equal(mine.counts.upload, 1);
  await postAs(fake, reader.cookie(), blog + '/personal/E1001', mine.upload.folder);
  fake.write('personal/E1001', {title: '학습', body: postBody({id: 'lesson/1b2c3d4e-0000-4000-8000-000000000001', content: '배포 전 회귀 시험을 돌린다.', updated: '2026-12-21T00:00:00.000Z'})});
  await service.start('personal', 'sync');
  const took = await service.wait();
  assert.deepEqual(took.before, {same: 1, upload: 0, download: 1, toBlog: 0, toApp: 0, copies: 0, held: 0});
  assert.deepEqual([took.taken, took.counts], [1, {same: 2, upload: 0, download: 0, toBlog: 0, toApp: 0, copies: 0, held: 0}]);
  const list = await lessons.list();
  assert(list.some(lesson => lesson.id === '1b2c3d4e-0000-4000-8000-000000000001' && /회귀 시험/u.test(lesson.text)));
  await service.start('personal', 'compare');
  assert.equal((await service.wait()).counts.same, 2, 'the lesson taken from the blog matches next time');

  // 리소스: the project's resource map with its connection points.
  await service.start('resources', 'sync');
  const resources = await service.wait();
  assert.equal(resources.counts.upload, 1);
  assert.match(await readFile(path.join(resources.upload.folder, '001.txt'), 'utf8'), /^리소스 지도 · 쇼핑몰\n# 리소스 지도 요약[\s\S]*사용: orders/u);

  // One job at a time.
  await service.start('common', 'compare');
  await assert.rejects(service.start('resources', 'compare'), /진행 중/u);
  await service.wait();
});

test('대시보드: a request written up and posted by Codex, read from the task board, finished to task-end', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'snc-task-'));
  const fake = createFakeKnowledgeBlog();
  await fake.ready;
  t.after(async () => { await fake.close(); await rm(temp, {recursive: true, force: true}); });
  const store = createBlogStore(temp);
  const reader = httpReader(fake);
  const file = path.join(temp, 'blog.json');
  const service = createKnowledgeBlogService({file, store, knowledgeRoot: temp, lessons: () => null, projects: async () => [], reader,
    seal: text => 'S:' + Buffer.from(text).toString('base64'), unseal: text => Buffer.from(text.slice(2), 'base64').toString(),
    now: () => new Date('2026-12-22T03:00:00.000Z')});
  const blog = fake.blogUrl();
  assert.equal((await service.state()).configured.task, false, 'locked until the addresses are set');
  await assert.rejects(service.requestTask({kind: '개발', text: 'x'}), /주소를 먼저 등록/u);
  let state = await service.save({urls: {task: blog + '/task', 'task-end': blog + '/task-end'}, login: {account: 'E2001', password: 'pw-1'}});
  assert.deepEqual(state.settings.login, {account: 'E2001', hasPassword: true}, 'the screen never gets the password');
  assert.deepEqual(state.configured, {knowledge: false, task: true});
  assert(!(await readFile(file, 'utf8')).includes('pw-1'), 'kept sealed');
  state = await service.save({urls: {task: blog + '/task', 'task-end': blog + '/task-end'}, login: {account: 'E2001', password: ''}});
  assert.equal(state.settings.login.hasPassword, true, 'left empty: the kept password stays');
  state = await service.save({urls: {task: blog + '/task', 'task-end': blog + '/task-end'}, login: {account: 'E2002', password: ''}});
  assert.equal(state.settings.login.hasPassword, false, 'another account: the kept password is not used for it');
  state = await service.save({urls: {task: blog + '/task', 'task-end': blog + '/task-end'}, messenger: blog + '/messenger/', login: {account: 'E2001', password: 'pw-1'}});
  assert.equal(state.settings.messenger, blog + '/messenger');
  assert.throws(() => validSettings({messenger: 'ftp://x'}), /메신저 주소/u);

  // The task blog's format: Codex learns it (logged in with the account first).
  await service.start('task', 'list');
  await assert.rejects(service.wait(), /task 블로그 화면 규격을 아직 모릅니다/u);
  await service.start('task', 'learn');
  const learn = (await service.wait()).learn;
  assert.match(learn.request, /task 블로그 화면 규격/u);
  assert.deepEqual(reader.signed.at(-1), {account: 'E2001', password: 'pw-1'});
  await writeFile(path.join(learn.folder, 'layout.json'), JSON.stringify(defaultLayout));
  assert.equal((await service.state()).layoutReady.task, true);

  // 요청: Codex gets the request with the marker; the screen shows it at once as being posted.
  await assert.rejects(service.requestTask({kind: '배포', text: 'x'}), /요청 종류/u);
  await assert.rejects(service.requestTask({kind: '개발', text: 'x'}), /담당자/u);
  const asked = await service.requestTask({kind: '개발', to: 'E3003', text: '주문 화면에 취소 버튼 추가\n고객이 결제 전 주문을 취소할 수 있어야 함'});
  // The 담당자 hears of it on the messenger, with the posted task's address.
  assert.match(asked.request, /담당자 E3003에게 메신저로 알려줘/u);
  assert.match(asked.request, new RegExp(`메신저\\(${blog}/messenger\\)를 열고 담당자 E3003에게 개인 DM\\(1:1 대화\\)으로`, 'u'));
  assert.match(asked.request, /사번이 정확히 같은 사람만[\s\S]*단체방·채널에는 보내지 않는다/u);
  assert.match(asked.request, /\[task 등록\] 개발 요청이 올라왔습니다: <올린 글 제목> · 요청자 E2001 · <올린 글 주소>/u);
  assert.match(asked.request, /개발 요청을 task 문서로 정리해 task 블로그/u);
  assert.match(asked.request, /## 완료 조건/u);
  const marker = /\[SNC task=[^\]]+\]/u.exec(asked.request)[0];
  assert.match(marker, /kind=개발 by=E2001 to=E3003 at=2026-12-22T03:00:00.000Z/u);
  assert.match(await readFile(path.join(temp, 'knowledge-blog', 'task', 'requests', asked.task.id, 'request.txt'), 'utf8'), /취소 버튼/u);
  assert.deepEqual(asked.last.task.tasks.map(task => task.status), ['posting']);

  // What Codex does: the document on the task board.
  const write = (board, title, body) => fetch(`${blog}/${board}/write`, {method: 'POST', redirect: 'manual',
    headers: {cookie: reader.cookie(), 'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({title, body})});
  assert.equal((await write('task', '[개발] 주문 취소 버튼', '## 요청 내용\n주문 취소\n\n' + marker)).status, 302);
  await service.start('task', 'list');
  let listed = await service.wait();
  assert.deepEqual(listed.tasks.map(task => [task.id, task.status, task.title]), [[asked.task.id, 'open', '[개발] 주문 취소 버튼']]);
  assert.deepEqual([listed.counts.open, listed.counts.posting, listed.counts['개발']], [1, 0, 1]);

  // 완료 처리: Codex moves it to task-end with what was done.
  assert.equal(listed.tasks[0].to, 'E3003');
  const finish = await service.completeTask({id: asked.task.id, note: '취소 API와 버튼 구현, E2E 통과', notify: 'E4004'});
  // The 개발 완료 보고 goes to the 사번 given (else the requester), with the task-end post's address.
  assert.match(finish.request, /E4004에게 메신저로 개발 완료 보고/u);
  assert.match(finish.request, /\[개발 완료\] \[개발\] 주문 취소 버튼 · 완료 E2001 · <task-end에 올린 글 주소>/u);
  assert.match(finish.request, /task-end 게시판/u);
  assert.match(finish.request, /E2E 통과/u);
  assert.match(finish.request, /삭제/u);
  const doneMarker = /\[SNC task=[^\]]+done=[^\]]+\]/u.exec(finish.request)[0];
  assert.equal(finish.last.task.tasks[0].status, 'completing');
  assert.equal((await write('task-end', '[완료] [개발] 주문 취소 버튼', '## 요청 내용\n주문 취소\n## 완료 처리\n구현\n\n' + doneMarker)).status, 302);
  const original = fake.boards.get('task')[0];
  assert.equal((await fetch(`${blog}/task/post/${original.id}/delete`, {method: 'POST', redirect: 'manual', headers: {cookie: reader.cookie()}})).status, 302);
  await service.start('task', 'list');
  listed = await service.wait();
  assert.deepEqual(listed.tasks.map(task => [task.status, task.title, task.doneBy]), [['done', '[개발] 주문 취소 버튼', 'E2001']]);
  assert.deepEqual([listed.counts.open, listed.counts.done], [0, 1]);
  assert.deepEqual(JSON.parse(await readFile(path.join(temp, 'knowledge-blog', 'task', 'pending.json'), 'utf8')), []);

  // A company SSO the app cannot log in to never holds a request up: Codex gets it, told the user logs in in the
  // browser it works in (명령 프롬프트 › 브라우저 작업 화면).
  const signIn = reader.signIn;
  reader.signIn = async () => { throw new Error('SSO 화면을 채우지 못함'); };
  const blocked = await service.requestTask({kind: '테스트', to: '김담당', text: '로그인 안 되는 회사에서의 요청'});
  assert.match(blocked.request, /이름이면 메신저에서 검색해 사번을 확인한다/u);
  assert.equal(blocked.loginError, 'SSO 화면을 채우지 못함');
  assert.match(blocked.request, /자동 로그인이 되지 않았습니다[\s\S]*브라우저 작업 화면에서 회사 계정으로 로그인[\s\S]*테스트 요청을 task 문서로/u);
  await service.start('task', 'learn');
  const learnt = await service.wait();
  assert.equal(learnt.loginError, 'SSO 화면을 채우지 못함');
  assert.match(learnt.learn.request, /브라우저 작업 화면에서 회사 계정으로 로그인/u);
  reader.signIn = signIn;
});

test('학습한 조작 방법: Codex learns the blog write page and the messenger once; the app does it by itself after', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'snc-recipe-'));
  const fake = createFakeKnowledgeBlog();
  await fake.ready;
  t.after(async () => { await fake.close(); await rm(temp, {recursive: true, force: true}); });
  const knowledge = path.join(temp, 'knowledge');
  await mkdir(path.join(knowledge, 'wiki', 'dev'), {recursive: true});
  await writeFile(path.join(knowledge, 'wiki', 'dev', 'a.md'), '---\nid: snc-a\ntitle: 가 문서\nupdated: 2026-11-01\nvisibility: public\n---\n\n# 가\n본문 가\n');
  const store = createBlogStore(temp);
  const reader = learnedReader(fake);
  const service = createKnowledgeBlogService({file: path.join(temp, 'blog.json'), store, knowledgeRoot: knowledge, lessons: () => null, projects: async () => [], reader,
    now: () => new Date('2026-12-22T05:00:00.000Z')});
  const blog = fake.blogUrl();
  const recipeFolder = path.join(temp, 'knowledge-blog', 'recipes');
  await service.save({urls: {common: blog + '/common', personal: blog + '/personal', resources: blog + '/resources', task: blog + '/task', 'task-end': blog + '/task-end'},
    messenger: blog + '/messenger', login: {account: 'E5001', password: 'pw'}, layouts: {knowledge: {layout: defaultLayout}}});
  assert.deepEqual((await service.state()).recipes, {knowledge: null, task: null, messenger: null});

  // 지식 블로그: nothing learned, so Codex posts and is asked to save how; once saved, the app posts by itself.
  await service.start('common', 'prepare');
  let prepared = await service.wait();
  assert.equal(prepared.upload.count, 1);
  assert(prepared.upload.request.includes(`${path.join(recipeFolder, 'knowledge.json')} 에 JSON으로 저장`), prepared.upload.request);
  await writeFile(path.join(recipeFolder, 'knowledge.json'), JSON.stringify({write: {open: '', button: 'a.write', title: 'input[name=title]', body: 'textarea[name=body]', frame: '', submit: 'button[type=submit]'}}));
  await service.start('common', 'prepare');
  prepared = await service.wait();
  assert.deepEqual([prepared.posted, prepared.upload.count], [1, 0], 'posted by the app, nothing for Codex');
  assert.equal(fake.boards.get('common').length, 1);

  // 대시보드: Codex writes the request up and posts it; it learns the task blog and the messenger on the way.
  await service.start('task', 'learn');
  await writeFile(path.join((await service.wait()).learn.folder, 'layout.json'), JSON.stringify(defaultLayout));
  const asked = await service.requestTask({kind: '개발', to: 'E5002', text: '검색 화면 정렬 추가'});
  assert(asked.request.includes(`${path.join(recipeFolder, 'task.json')} 에 JSON으로 저장`));
  assert.match(asked.request, /\[메신저 개인 DM 보내기\] 아직 학습한 조작 방법이 없다/u);
  const write = (board, title, body) => fetch(`${blog}/${board}/write`, {method: 'POST', redirect: 'manual',
    headers: {cookie: reader.cookie(), 'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({title, body})});
  await write('task', '[개발] 검색 화면 정렬', '## 요청 내용\n정렬 추가\n\n' + /\[SNC task=[^\]]+\]/u.exec(asked.request)[0]);
  await writeFile(path.join(recipeFolder, 'task.json'), JSON.stringify({write: {button: 'a.write', title: 'input[name=title]', body: 'textarea[name=body]', submit: 'button[type=submit]'},
    delete: {button: '.post-delete', confirm: ''}}));
  await writeFile(path.join(recipeFolder, 'messenger.json'), JSON.stringify({search: '.find-box', searchButton: '.find-button', result: '.person', who: '.chat-with', input: '.message', send: '.send-button'}));
  const kept = (await service.state()).recipes;
  assert(kept.task && kept.messenger && kept.knowledge);
  // A request is still written up by Codex (an AI's writing), now told the learned ways to use as they are.
  const second = await service.requestTask({kind: '테스트', to: 'E5003', text: '정렬 회귀 테스트'});
  assert.match(second.request, /\[task 블로그 글쓰기·삭제\] 학습한 조작 방법이 있다\. 화면을 다시 살피지 말고/u);
  assert.match(second.request, /\[메신저 개인 DM 보내기\] 학습한 조작 방법이 있다/u);

  // 완료 처리: the app does all of it itself — task-end, the original deleted, the 개발 완료 보고 on the messenger.
  await service.start('task', 'list');
  await service.wait();
  const started = await service.completeTask({id: asked.task.id, note: '정렬 추가 완료'});
  assert.equal(started.request, undefined, 'no Codex');
  assert.equal(started.job.action, 'complete');
  const finished = await service.wait();
  assert.deepEqual(finished.steps, ['task-end에 올림', 'task 원래 글 삭제', '메신저로 E5001에게 보고']);
  const ended = fake.boards.get('task-end')[0];
  assert.equal(ended.title, '[완료] [개발] 검색 화면 정렬');
  assert.match(ended.body, /정렬 추가\n\n## 완료 처리\n- 완료한 사람: E5001\n[\s\S]*- 완료 내용: 정렬 추가 완료\n\n\[SNC task=\S+ kind=개발 by=E5001 to=E5002 at=\S+ done=\S+ doneBy=E5001\]$/u);
  assert.equal(fake.boards.get('task').length, 0, 'the original deleted');
  assert.equal(finished.endUrl, `${blog}/task-end/post/${ended.id}`);
  assert.deepEqual(fake.messages.map(item => [item.to, item.text]), [['E5001', `[개발 완료] [개발] 검색 화면 정렬 · 완료 E5001 · ${finished.endUrl}`]]);
  await service.start('task', 'list');
  assert.deepEqual((await service.wait()).tasks.filter(task => task.status === 'done').map(task => task.title), ['[개발] 검색 화면 정렬']);

  // A learned way that stopped working: what is left goes to Codex, which fixes the way.
  await write('task', '[테스트] 정렬 회귀', '## 요청 내용\n회귀\n\n' + /\[SNC task=[^\]]+\]/u.exec(second.request)[0]);
  await service.start('task', 'list');
  await service.wait();
  reader.fail.message = '보내기 단추(.send-button)를 찾지 못했습니다.';
  await service.completeTask({id: second.task.id, note: '회귀 통과', notify: 'E5009'});
  await assert.rejects(service.wait(), /메신저 E5009에게 테스트 완료 보고 중/u);
  const left = (await service.state()).last.complete;
  assert.deepEqual(left.steps, ['task-end에 올림', 'task 원래 글 삭제']);
  assert.match(left.request, /이미 끝난 단계: task-end에 올림, task 원래 글 삭제\. 끝난 단계는 다시 하지 않고 나머지만 한다/u);
  assert.match(left.request, /앱이 이 방법으로 하다가 실패했다: 메신저 E5009에게 테스트 완료 보고 중: 보내기 단추/u);
  assert.match(left.request, /E5009에게 메신저로 테스트 완료 보고/u);

  // 설정 › 잊기: the way is learned again by Codex the next time.
  assert.equal((await service.forget('messenger')).recipes.messenger, null);
});

test('학습한 조작 방법: only complete ways are kept', async () => {
  const {validRecipe, recipeLines} = await import('../blog-recipes.mjs');
  assert.equal(validRecipe('task', {write: {title: 't', body: 'b', submit: 's'}}), null, 'no way to reach the write page');
  assert.deepEqual(validRecipe('task', {write: {open: '{board}/write', title: 't', body: 'b', submit: 's', extra: 'x'}, delete: {confirm: 'c'}}),
    {write: {open: '{board}/write', title: 't', body: 'b', submit: 's'}});
  assert.equal(validRecipe('messenger', {search: 's', result: 'r'}), null);
  // A way that does not say where the chat's person shows is learned again: the app could not check whom it writes to.
  assert.equal(validRecipe('messenger', {search: 's', result: 'r', input: 'i'}), null);
  assert(validRecipe('messenger', {search: 's', result: 'r', who: 'w', input: 'i'}));
  assert.match(recipeLines('messenger', {recipe: null, file: '/x/messenger.json'}).join('\n'), /아직 학습한 조작 방법이 없다[\s\S]*\/x\/messenger\.json 에 JSON으로 저장/u);
});

test('알아서 익히고 이어서: the layout learned → the app syncs; many posts → Codex posts the first, the app the rest', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'snc-auto-'));
  const fake = createFakeKnowledgeBlog();
  await fake.ready;
  t.after(async () => { await fake.close(); await rm(temp, {recursive: true, force: true}); });
  const knowledge = path.join(temp, 'knowledge');
  await mkdir(path.join(knowledge, 'wiki', 'dev'), {recursive: true});
  for (const name of ['a', 'b', 'c'])
    await writeFile(path.join(knowledge, 'wiki', 'dev', name + '.md'), `---\nid: snc-${name}\ntitle: ${name} 문서\nupdated: 2026-11-01\nvisibility: public\n---\n\n# ${name}\n본문 ${name}\n`);
  const store = createBlogStore(temp);
  const reader = learnedReader(fake);
  const service = createKnowledgeBlogService({file: path.join(temp, 'blog.json'), store, knowledgeRoot: knowledge, lessons: () => null, projects: async () => [], reader,
    recipeWatch: 30});
  const blog = fake.blogUrl();
  await service.save({urls: {common: blog + '/common', personal: blog + '/personal', resources: blog + '/resources'}, login: {account: 'E6001', password: 'pw'}});
  const until = async (check, what) => {
    for (const end = Date.now() + 5000; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 20))) { const state = await service.state(); if (await check(state)) return state; }
    throw new Error('기다림: ' + what);
  };

  // The pages unknown: Codex is asked to learn them; once layout.json is there, the app syncs by itself.
  await service.start('common', 'learn');
  const learn = (await service.wait()).learn;
  assert.equal((await service.state()).learning.knowledge, 'common');
  await writeFile(path.join(learn.folder, 'layout.json'), JSON.stringify(defaultLayout));
  const synced = await until(state => !state.job?.running && state.last.common?.counts, 'sync after learning');
  assert.deepEqual(synced.learning, {});
  // Three posts the blog lacks, no way to write learned yet: Codex posts the first and saves the way.
  const upload = synced.last.common.upload;
  assert.equal(upload.count, 3);
  assert.equal(upload.learnFirst, true);
  assert.match(upload.request, /올릴 글 3개 중 첫 글 1개만 올리고, 그 조작 방법을 저장해줘\. 나머지 2개는 앱이/u);
  assert.deepEqual(synced.waitingRecipe, {board: 'common', count: 3});
  // What Codex does: the first post, then the way it used.
  await postAs(fake, reader.cookie(), blog + '/common', upload.folder, 1);
  await writeFile(path.join(temp, 'knowledge-blog', 'recipes', 'knowledge.json'), JSON.stringify({write: {button: 'a.write', title: 'input[name=title]', body: 'textarea[name=body]', submit: 'button[type=submit]'}}));
  // The app posts the other two by itself.
  const rest = await until(state => !state.job?.running && state.last.common?.posted === 2, 'the rest posted by the app');
  assert.equal(rest.waitingRecipe, null);
  assert.equal(rest.last.common.upload.count, 0);
  assert.equal(fake.boards.get('common').length, 3);
});

test('알아서 이어서: a wait for Codex ends when that blog address changes in 설정', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'snc-auto2-'));
  const fake = createFakeKnowledgeBlog();
  await fake.ready;
  t.after(async () => { await fake.close(); await rm(temp, {recursive: true, force: true}); });
  const service = createKnowledgeBlogService({file: path.join(temp, 'blog.json'), store: createBlogStore(temp), knowledgeRoot: temp, lessons: () => null,
    projects: async () => [], reader: learnedReader(fake), recipeWatch: 60000});
  const blog = fake.blogUrl();
  const urls = {common: blog + '/common', personal: blog + '/personal', resources: blog + '/resources'};
  await service.save({urls, login: {account: 'E7001', password: 'pw'}});
  await service.start('common', 'learn');
  await service.wait();
  assert.equal((await service.state()).learning.knowledge, 'common');
  assert.equal((await service.save({urls, login: {account: 'E7001', password: ''}})).learning.knowledge, 'common', 'same addresses: still waiting');
  assert.deepEqual((await service.save({urls: {...urls, common: blog + '/other'}, login: {account: 'E7001', password: ''}})).learning, {});
});

// The company blog's editor shows the posted text as HTML: what the app reads back differs in spaces, line breaks,
// non-breaking spaces and markdown signs. That is still the same post; a real edit on the blog, or in the app, is not.
test('compare: a post the blog only shows differently is the same; real edits go the right way', async () => {
  const {looseText} = await import('../knowledge-blog.mjs');
  const doc = {id: 'wiki/a', title: 'A', content: '# 제목\n\n- 항목 **굵게**\n- [링크](http://x/y)\n\n1. 첫 단계\n2. 둘째 단계\n\n```js\nconst a_b = 1;\n```', updated: '2026-12-01T00:00:00.000Z'};
  const marker = postBody(doc).slice(postBody(doc).lastIndexOf('[SNC id='));
  const shown = '제목\n\n항목 굵게\n 링크\n\n첫 단계\n둘째 단계\n\nconst a_b = 1;\n\n\n' + marker.replace(/ /gu, ' ');
  const post = readPost({url: 'u', title: 'A', body: shown, date: '2026-12-02T00:00:00Z'});
  assert.equal(post.id, 'wiki/a');
  assert.equal(looseText(post.content), looseText(doc.content));
  assert.deepEqual(compare([doc], [post]).same.map(item => item.id), ['wiki/a']);
  // Edited on the blog (the app's content is as posted): the blog's text comes to the app.
  const edited = readPost({url: 'u', title: 'A', body: shown.replace('항목 굵게', '고친 항목'), date: '2026-12-05T00:00:00Z'});
  const fromBlog = compare([doc], [edited]);
  assert.deepEqual(fromBlog.toApp.map(item => [item.id, item.updated]), [['wiki/a', '2026-12-05T00:00:00.000Z']]);
  // Changed in the app after it was posted (the post is older than the change): the app's text goes to the blog.
  const changed = {...doc, content: doc.content + '\n새 줄', updated: '2026-12-10T00:00:00.000Z'};
  assert.deepEqual(compare([changed], [post]).toBlog.map(item => [item.id, item.url]), [['wiki/a', 'u']]);
  // …also when the post was only posted later than the document's own time says (a date-only time, a change that
  // did not move it): what the blog holds is the app's older content, not a later version.
  assert.deepEqual(compare([{...changed, updated: doc.updated}], [{...post, blogDate: '2026-12-20T00:00:00.000Z'}]).toBlog.map(item => item.id), ['wiki/a']);
  assert.deepEqual(compare([changed], [{...post, blogDate: '2026-12-20T00:00:00.000Z'}], {posted: {'wiki/a': post.markerHash}}).toBlog.map(item => item.id), ['wiki/a']);
  // …unless the post's text was changed on the blog too (not as the app last saw it there) and later than the app's.
  const {textPrint, wordsOnly, sameText, postKeys} = await import('../knowledge-blog.mjs');
  const seen = {'wiki/a': textPrint(post.content)};
  assert.deepEqual(compare([changed], [{...edited, blogDate: '2026-12-20T00:00:00.000Z'}], {seen}).toApp.map(item => item.id), ['wiki/a']);
  assert.deepEqual(compare([changed], [{...post, blogDate: '2026-12-20T00:00:00.000Z'}], {seen}).toBlog.map(item => item.id), ['wiki/a']);
  // A later version on the blog (posted from elsewhere: its marker's time is after the app's document): taken.
  const newer = readPost({url: 'u', title: 'A', body: postBody({...doc, content: doc.content + '\n다른 PC에서 더한 줄', updated: '2026-12-15T00:00:00.000Z'}), date: '2026-12-15T01:00:00Z'});
  assert.deepEqual(compare([changed], [newer]).toApp.map(item => item.id), ['wiki/a']);
  // A blog that joins the lines (list numbers left mid-line) or draws the list itself shows the same text.
  const joined = readPost({url: 'u', title: 'A', body: '제목 항목 굵게 링크 1. 첫 단계 2. 둘째 단계 const a_b = 1; ' + marker, date: '2026-12-02T00:00:00Z'});
  assert.notEqual(looseText(joined.content), looseText(doc.content));
  assert.equal(wordsOnly(joined.content), wordsOnly(doc.content));
  assert.deepEqual(compare([doc], [joined]).same.map(item => item.id), ['wiki/a']);
  assert.equal(sameText('포트 8080', '포트 8081'), false, 'a number changed is a change');
  // A lesson posted from another PC with its 대상 line, taken here without it: the same lesson (not sent back and forth).
  const {lessonText} = await import('../knowledge-blog.mjs');
  const lesson = {id: 'lesson/x', title: '학습 · 배포 전', content: '배포 전 회귀 시험을 돌린다.', updated: '2026-12-21T00:00:00.000Z'};
  const there = readPost({url: 'p', title: lesson.title, body: postBody({...lesson, content: lesson.content + '\n\n대상: 결제 업무'}), date: '2026-12-21T01:00:00Z'});
  assert.deepEqual(compare([lesson], [there]).same, []);
  assert.deepEqual(compare([lesson], [there], {text: lessonText}).same.map(item => item.id), ['lesson/x']);
  // One post, whatever address shows it: told apart by what differs from post to post (its number), not by the page
  // it was listed on or the words searched.
  const keyOf = postKeys(['http://b/view?no=1&page=1', 'http://b/view?no=2&page=1', 'http://b/view?no=3&page=2', 'http://b/view?no=4&page=2']);
  assert.equal(keyOf('http://b/view?no=1&page=1'), keyOf('http://b/view?no=1&keyword=a'));
  assert.notEqual(keyOf('http://b/view?no=1&page=1'), keyOf('http://b/view?no=2&page=1'));
  const byPath = postKeys(['http://b/post/1', 'http://b/post/2']);
  assert.deepEqual([byPath('http://b/post/1?from=search') === byPath('http://b/post/1'), byPath('http://b/post/1') === byPath('http://b/post/2')], [true, false]);
  const {copiesOf} = await import('../knowledge-blog.mjs');
  const alias = [{id: 'wiki/a', url: 'http://b/view?no=1&page=1', updated: 'x'}, {id: 'wiki/a', url: 'http://b/view?no=1&keyword=a', updated: 'x'}, {id: 'wiki/a', url: 'http://b/view?no=4&page=2', updated: 'x'}];
  assert.deepEqual(copiesOf(alias, {}, keyOf).copies.map(copy => copy.url), ['http://b/view?no=4&page=2'], 'the same post at another address is not a copy of itself');
});

// The same post put on the blog more than once (12-24): one stays, the copies are deleted; a post the list misses is
// found at the address written down when it was posted, or in the board's search, and is not posted again.
test('copies: one post of each document stays — the one changed last, then the known address, then the first posted', async () => {
  const {copiesOf} = await import('../knowledge-blog.mjs');
  const post = (url, updated, blogDate, id = 'wiki/a') => ({id, url, updated, blogDate, title: id});
  const older = post('u1', '2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z');
  const first = post('u2', '2026-12-05T00:00:00.000Z', '2026-12-06T00:00:00.000Z');
  const second = post('u3', '2026-12-05T00:00:00.000Z', '2026-12-07T00:00:00.000Z');
  const other = post('u4', '2026-12-05T00:00:00.000Z', '2026-12-07T00:00:00.000Z', 'wiki/b');
  const plain = copiesOf([older, second, first, other]);
  assert.deepEqual(plain.keep.map(item => item.url), ['u2', 'u4']);
  assert.deepEqual(plain.copies.map(item => [item.url, item.keep]), [['u3', 'u2'], ['u1', 'u2']]);
  // The address the app wrote down wins among equals.
  assert.deepEqual(copiesOf([older, second, first], {'wiki/a': 'u3'}).keep.map(item => item.url), ['u3']);
  // A post with no address (opened by clicking) is never a copy to delete; one address read twice is one post.
  assert.deepEqual(copiesOf([first, {...older, url: null}, {...first}]).copies, []);
});

test('no post twice: found at its written-down address or in the search; copies deleted the learned way', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'snc-copies-'));
  const fake = createFakeKnowledgeBlog();
  await fake.ready;
  t.after(async () => { await fake.close(); await rm(temp, {recursive: true, force: true}); });
  const knowledge = path.join(temp, 'knowledge');
  await mkdir(path.join(knowledge, 'wiki'), {recursive: true});
  for (const name of ['a', 'b', 'c', 'd'])
    await writeFile(path.join(knowledge, 'wiki', name + '.md'), `---\nid: snc-${name}\ntitle: ${name} 문서\nupdated: 2026-11-01\nvisibility: public\n---\n\n# ${name}\n본문 ${name}\n`);
  const store = createBlogStore(temp);
  const reader = learnedReader(fake);
  const service = createKnowledgeBlogService({file: path.join(temp, 'blog.json'), store, knowledgeRoot: knowledge, lessons: () => null, projects: async () => [], reader});
  const blog = fake.blogUrl();
  await service.save({urls: {common: blog + '/common', personal: blog + '/personal', resources: blog + '/resources'}, login: {account: 'E8001', password: 'pw'},
    layouts: {knowledge: {layout: {...defaultLayout, searchUrl: '{board}?q={query}'}}}});
  const docs = Object.fromEntries((await (await import('../knowledge-blog.mjs')).commonDocuments(knowledge, store)).map(doc => [doc.id.slice('wiki/snc-'.length), doc]));
  const put = (name, day) => fake.write('common', {title: docs[name].title, body: postBody(docs[name]), author: 'E8001', updatedAt: `2026-12-0${day}T00:00:00.000Z`});
  // a: posted three times. b: posted, the list misses it, Codex wrote its address down. c: posted, the list misses
  // it, no address — the search finds it. d: not on the blog.
  const a1 = put('a', 1), a2 = put('a', 2), a3 = put('a', 3), b = put('b', 4), c = put('c', 5);
  reader.hidden.add(`${blog}/common/post/${b.id}`).add(`${blog}/common/post/${c.id}`);
  await mkdir(path.join(store.root, 'outbox', 'common'), {recursive: true});
  await writeFile(path.join(store.root, 'outbox', 'common', 'posted.json'), JSON.stringify([{id: 'wiki/snc-b', url: `${blog}/common/post/${b.id}`}]));

  // Compare only: counted, nothing deleted or posted.
  await service.start('common', 'compare');
  const compared = await service.wait();
  assert.deepEqual(compared.counts, {same: 3, upload: 1, download: 0, toBlog: 0, toApp: 0, copies: 2, held: 0});
  assert.deepEqual(compared.found, {byAddress: 1, bySearch: 1});
  assert.deepEqual(reader.searched, ['c 문서', 'd 문서']);
  assert.equal(fake.boards.get('common').length, 5);

  // 블로그에 올리기, the ways learned: the two later copies of a deleted (the first posted stays), d posted once.
  const way = {button: 'a.write', title: 'input[name=title]', body: 'textarea[name=body]', submit: 'button[type=submit]'};
  await mkdir(path.join(store.root, 'recipes'), {recursive: true});
  await writeFile(path.join(store.root, 'recipes', 'knowledge.json'), JSON.stringify({write: way, delete: {button: '.post-delete'}}));
  await service.start('common', 'prepare');
  const prepared = await service.wait();
  assert.equal(prepared.removed, 2);
  assert.equal(prepared.posted, 1);
  assert.deepEqual(reader.done.filter(([kind]) => kind === 'remove').map(([, url]) => url).sort(), [`${blog}/common/post/${a2.id}`, `${blog}/common/post/${a3.id}`]);
  const left = fake.boards.get('common');
  assert.deepEqual(left.filter(post => post.title === 'a 문서').map(post => post.id), [a1.id]);
  assert.equal(left.filter(post => post.title === 'd 문서').length, 1);
  const addresses = JSON.parse(await readFile(path.join(store.root, 'posted.json'), 'utf8'))[`common ${blog}/common`];
  assert.equal(addresses['wiki/snc-a'], `${blog}/common/post/${a1.id}`);
  assert.equal(addresses['wiki/snc-d'], `${blog}/common/post/${left.find(post => post.title === 'd 문서').id}`);

  // Again: nothing missing, nothing twice — d is not posted a second time even when the list misses it now.
  reader.hidden.add(addresses['wiki/snc-d']);
  await service.start('common', 'prepare');
  const again = await service.wait();
  assert.deepEqual(again.counts, {same: 4, upload: 0, download: 0, toBlog: 0, toApp: 0, copies: 0, held: 0});
  assert.equal(again.upload.count, 0);
  assert.equal(fake.boards.get('common').length, 4);
});

test('no post twice: copies the app cannot delete go to Codex, who checks each [SNC id=…] and saves the way', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'snc-copies-codex-'));
  const fake = createFakeKnowledgeBlog();
  await fake.ready;
  t.after(async () => { await fake.close(); await rm(temp, {recursive: true, force: true}); });
  const knowledge = path.join(temp, 'knowledge');
  await mkdir(path.join(knowledge, 'wiki'), {recursive: true});
  await writeFile(path.join(knowledge, 'wiki', 'a.md'), '---\nid: snc-a\ntitle: a 문서\nupdated: 2026-11-01\nvisibility: public\n---\n\n# a\n');
  await writeFile(path.join(knowledge, 'wiki', 'e.md'), '---\nid: snc-e\ntitle: e 문서\nupdated: 2026-11-01\nvisibility: public\n---\n\n# e\n');
  const store = createBlogStore(temp);
  const reader = httpReader(fake);
  const service = createKnowledgeBlogService({file: path.join(temp, 'blog.json'), store, knowledgeRoot: knowledge, lessons: () => null, projects: async () => [], reader});
  const blog = fake.blogUrl();
  await service.save({urls: {common: blog + '/common', personal: blog + '/personal', resources: blog + '/resources'}, login: {account: 'E8002', password: 'pw'},
    layouts: {knowledge: {layout: defaultLayout}}});
  const [doc] = (await (await import('../knowledge-blog.mjs')).commonDocuments(knowledge, store)).filter(item => item.id === 'wiki/snc-a');
  fake.write('common', {title: doc.title, body: postBody(doc), updatedAt: '2026-12-01T00:00:00.000Z'});
  const copy = fake.write('common', {title: doc.title, body: postBody(doc), updatedAt: '2026-12-02T00:00:00.000Z'});
  await service.start('common', 'prepare');
  const result = await service.wait();
  assert.equal(result.copies.count, 1);
  assert.equal(result.copies.inUpload, true);
  // One request for the board: the copies first, then the post the blog lacks — looked for first, its address written down.
  assert.match(result.upload.request, /같은 글이 두 번 이상 올라가 있다\. 글마다 1개만 남기고 아래 중복 글 1개를 삭제해줘/u);
  assert(result.upload.request.includes(`id=wiki/snc-a · a 문서 · 지울 글 ${blog}/common/post/${copy.id} · 남길 글 ${blog}/common/post/${copy.id - 1}`));
  assert.match(result.upload.request, /"delete"에 저장한다/u);
  assert.match(result.upload.request, /먼저 게시판 검색으로 그 제목을 찾아[\s\S]*같은 글을 두 번 올리지 않는다[\s\S]*posted\.json/u);
  assert.equal(fake.boards.get('common').length, 2);
});

// The counts (12-28): a post that looks like it is there is never posted again, the same post at another address is
// not a copy, and the numbers say what was compared and how things are after the run.
test('counts: a post that may be there is held back, the same post at two addresses is one, the numbers are as things are after the run', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'snc-counts-'));
  const fake = createFakeKnowledgeBlog();
  await fake.ready;
  t.after(async () => { await fake.close(); await rm(temp, {recursive: true, force: true}); });
  const knowledge = path.join(temp, 'knowledge');
  await mkdir(path.join(knowledge, 'wiki'), {recursive: true});
  for (const name of ['a', 'b', 'c', 'd', 'e'])
    await writeFile(path.join(knowledge, 'wiki', name + '.md'), `---\nid: snc-${name}\ntitle: ${name} 문서 제목\nupdated: 2026-11-01\nvisibility: public\n---\n\n# ${name}\n본문 ${name}\n`);
  const store = createBlogStore(temp);
  const reader = learnedReader(fake);
  const service = createKnowledgeBlogService({file: path.join(temp, 'blog.json'), store, knowledgeRoot: knowledge, lessons: () => null, projects: async () => [], reader});
  const blog = fake.blogUrl();
  await service.save({urls: {common: blog + '/common', personal: blog + '/personal', resources: blog + '/resources'}, login: {account: 'E8003', password: 'pw'},
    layouts: {knowledge: {layout: {...defaultLayout, searchUrl: '{board}?q={query}'}}}});
  const docs = Object.fromEntries((await (await import('../knowledge-blog.mjs')).commonDocuments(knowledge, store)).map(doc => [doc.id.slice('wiki/snc-'.length), doc]));
  const put = (name, body = postBody(docs[name])) => fake.write('common', {title: docs[name].title, body, author: 'E8003', updatedAt: '2026-12-01T00:00:00.000Z'});
  // a: posted. b: posted, but the blog shows its body cut short (no marker line). c: posted, its address written down,
  // and neither the list nor that address can be read now (a slow page). d, e: not on the blog. One post is someone else's.
  const a = put('a'), b = put('b', '본문 b …'), c = put('c');
  fake.write('common', {title: '공지', body: '다른 사람의 글', author: 'E0001', updatedAt: '2026-12-01T00:00:00.000Z'});
  const address = id => `${blog}/common/post/${id}`;
  reader.hidden.add(address(c.id));
  await mkdir(path.join(store.root, 'outbox', 'common'), {recursive: true});
  await writeFile(path.join(store.root, 'outbox', 'common', 'posted.json'), JSON.stringify([{id: 'wiki/snc-c', url: address(c.id)}]));
  // (The page at c's address does not show; the board's search is down too: nothing says the post is gone.)
  const read = reader.read, search = reader.search;
  reader.read = async url => url === address(c.id) ? null : read(url);
  reader.search = async () => { throw new Error('search down'); };
  // The list also shows a again at an address that differs only in the page it was listed on.
  const posts = reader.posts;
  reader.posts = async (...input) => { const list = await posts(...input); return Object.assign([...list, {...list.find(post => post.id === 'wiki/snc-a'), url: address(a.id) + '?page=2'}], {pages: 1}); };

  const way = {button: 'a.write', title: 'input[name=title]', body: 'textarea[name=body]', submit: 'button[type=submit]'};
  await mkdir(path.join(store.root, 'recipes'), {recursive: true});
  await writeFile(path.join(store.root, 'recipes', 'knowledge.json'), JSON.stringify({write: way, delete: {button: '.post-delete'}}));
  await service.start('common', 'prepare');
  const done = await service.wait();
  // As compared: a the same (once: its other address is the same post), b and c held back, d and e missing.
  assert.deepEqual(done.before, {same: 1, upload: 2, download: 0, toBlog: 0, toApp: 0, copies: 0, held: 2});
  assert.deepEqual(done.titles.held.map(line => line.split(' — ')[0]).sort(), ['b 문서 제목', 'c 문서 제목']);
  assert.match(done.titles.held.join('\n'), /목록에 제목이 같은 글[\s\S]*|기록한 주소의 글을 읽지 못함/u);
  // What was compared: 5 documents, the 4 posts read (a at its two addresses, b cut short, someone else's; c not shown).
  assert.deepEqual(done.read, {local: 5, listed: 4, marked: 2, unmarked: 2, unread: 0, pages: 1, search: true});
  // After the run: d and e posted (the same now), nothing deleted, b and c not posted again.
  assert.deepEqual([done.posted, done.removed ?? 0, done.counts], [2, 0, {same: 3, upload: 0, download: 0, toBlog: 0, toApp: 0, copies: 0, held: 2}]);
  const titles = fake.boards.get('common').map(post => post.title).sort();
  assert.deepEqual(titles, ['a 문서 제목', 'b 문서 제목', 'c 문서 제목', 'd 문서 제목', 'e 문서 제목', '공지']);
  assert.equal(reader.done.filter(([kind]) => kind === 'remove').length, 0);
  // c's address is kept (it could not be read, which does not say it is gone).
  assert.equal(JSON.parse(await readFile(path.join(store.root, 'posted.json'), 'utf8'))[`common ${blog}/common`]['wiki/snc-c'], address(c.id));

  // The search works again and finds no post titled c at all, and its address shows another post now: c is gone, and posted.
  reader.posts = posts; reader.search = search;
  fake.boards.get('common').splice(fake.boards.get('common').findIndex(post => post.id === c.id), 1);
  reader.hidden.clear();
  reader.read = async url => url === address(c.id) ? null : read(url);
  await service.start('common', 'prepare');
  const next = await service.wait();
  assert.deepEqual([next.before.upload, next.before.held, next.posted, next.counts], [1, 1, 1, {same: 4, upload: 0, download: 0, toBlog: 0, toApp: 0, copies: 0, held: 1}]);
  assert.equal(fake.boards.get('common').filter(post => post.title === 'c 문서 제목').length, 1);
});

