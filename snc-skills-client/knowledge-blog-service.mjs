// 지식 블로그 동기화 (knowledge-blog.mjs) and the task blog of 대시보드 (task-board.mjs) as the app runs them: the settings
// of both (설정 › 블로그 연결), the one company account the app logs in with (its ID is the 사번), and one job at a time per press —
// compare, take what is new on the blog, prepare what the blog lacks for Codex to post, read the task boards.
import {mkdir, readFile, rename, stat, unlink, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {allBoards, boardNames, canSearch, commonDocuments, compare, configured, contentHash, copiesOf, copiesRequest, layoutKeys, layoutReady, learnRequest, lessonFromPost, lessonText, looseText, personalDocuments, planCounts,
  postBody, postKeys, resourceDocuments, siteNames, siteOf, sites, taskBoards, textPrint, uploadRequest, validSettings} from './knowledge-blog.mjs';
import {completeRequest, endPost, mergeTasks, newTaskId, readTask, taskCounts, taskKinds, taskMarker, taskRequest} from './task-board.mjs';
import {createRecipes, recipeLines} from './blog-recipes.mjs';

const actions = {knowledge: ['compare', 'pull', 'prepare', 'sync', 'learn'], task: ['list', 'learn']};

// reader: blog-reader.mjs (or a stand-in in tests). projects(): [{id, name, brief, at}] of analysed resource maps.
// seal / unseal: the account's password at rest (safeStorage in the app).
// recipeWatch: how often (ms) a way Codex is saving is looked for, so the app goes on with the posts left.
// readerFor(endpoint): a reader on another work browser (a board's own browser), for its login.
export function createKnowledgeBlogService({file, store, knowledgeRoot, lessons, projects, reader, readerFor = null, search, now = () => new Date(), recipeWatch = 5000,
  seal = text => 'local:' + text, unseal = text => String(text).replace(/^local:/u, '')}) {
  let settings = null, job = null;
  const learnBoards = {};
  // How Codex worked the blog's write page and the messenger, kept so the app does it by itself next time.
  const recipes = createRecipes(store.root);
  const full = async () => ({...view(), recipes: await recipes.all()});
  // What the app waits for from Codex, then goes on by itself, whichever screen is open (given up after 3 hours):
  //   recipe          — the way to write (Codex posted the first post): the app posts the rest of that board
  //   layout-<site>   — the blog's page layout (Codex learned it): the app reads the board (sync, or the task list)
  const watchers = {};
  function watchFor(key, info, ready, then) {
    clearInterval(watchers[key]?.timer);
    const since = Date.now();
    const timer = setInterval(async () => {
      const mine = () => watchers[key]?.timer === timer;
      if (Date.now() - since > 3 * 3600 * 1000) { clearInterval(timer); if (mine()) delete watchers[key]; return; }
      if (job?.running || !await ready(since).catch(() => false)) return;
      clearInterval(timer);
      if (mine()) delete watchers[key];
      await then().catch(() => {});
    }, recipeWatch);
    timer.unref?.();
    watchers[key] = {...info, timer};
  }
  const savedSince = async (target, since) => ((await stat(target).catch(() => null))?.mtimeMs ?? 0) >= since - 2000;
  const watchRecipe = (board, count) => watchFor('recipe', {board, count},
    async since => await savedSince(recipes.fileOf('knowledge'), since) && Boolean(await recipes.get('knowledge')),
    () => service.start(board, 'prepare'));
  const watchLayout = (site, board) => watchFor('layout-' + site, {board},
    // Taken by whoever looks first (this, or the screen reading the state): learned by Codex since asked.
    async since => await adoptLearned(site) || (settings.layouts[site].by === 'codex' && Date.parse(settings.layouts[site].at) >= since - 2000),
    () => service.start(site === 'task' ? 'task' : board, site === 'task' ? 'list' : 'sync'));
  const recipeNote = async (kind, failed = '') => { await recipes.ready(); return recipeLines(kind, {recipe: await recipes.get(kind), file: recipes.fileOf(kind), failed}); };
  const seen = {}; // posts found on each board before: none found later means the pages changed
  // Per board and its address, kept: whether the app has put posts there (asked Codex to, or posted itself) and the most of its posts
  // (with the [SNC id=…] marker) it has found there. Reading none of them after that means the app does not read this
  // blog the way it is built: Codex learns the blog's own read way (조회 방법) again, told why (relearn).
  const readStateFile = () => path.join(store.root, 'read-state.json');
  const readState = async () => { try { return JSON.parse(await readFile(readStateFile(), 'utf8')); } catch { return {}; } };
  const noteRead = async (board, change) => { const all = await readState(); all[board] = {...all[board], ...change(all[board] ?? {})}; await writeJson(readStateFile(), all); };
  // The address of each post of the app on a board (posted by the app, by Codex — its posted.json — or found there),
  // per board and its address: {id: url}. A post the list does not show is looked for at its address before it
  // counts as missing, so it is not posted a second time.
  const addressFile = () => path.join(store.root, 'posted.json');
  const addressesOf = async key => { try { return JSON.parse(await readFile(addressFile(), 'utf8'))[key] ?? {}; } catch { return {}; } };
  async function noteAddresses(key, change) {
    let all = {};
    try { all = JSON.parse(await readFile(addressFile(), 'utf8')); } catch {}
    all[key] = change({...all[key]});
    await writeJson(addressFile(), all);
  }
  // What Codex wrote down as it posted (posted.json in the upload folder), taken once.
  async function adoptPosted(board, key) {
    const file = path.join(store.root, 'outbox', board, 'posted.json');
    let list;
    try { list = JSON.parse(await readFile(file, 'utf8')); } catch { return; }
    await rename(file, file.replace(/\.json$/u, '.used.json')).catch(() => {});
    const good = (Array.isArray(list) ? list : []).filter(item => typeof item?.id === 'string' && /^https?:\/\//u.test(String(item?.url ?? '')));
    if (good.length) await noteAddresses(key, before => Object.assign(before, Object.fromEntries(good.map(item => [item.id, item.url]))));
  }
  const relearn = {};
  const last = {};
  async function load() {
    if (settings) return settings;
    try { settings = validSettings(JSON.parse(await readFile(file, 'utf8'))); }
    catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; settings = validSettings({}); }
    return settings;
  }
  async function writeJson(target, value) {
    await mkdir(path.dirname(target), {recursive: true, mode: 0o700});
    const temporary = target + '.' + randomUUID() + '.tmp';
    try { await writeFile(temporary, JSON.stringify(value), {mode: 0o600}); await rename(temporary, target); }
    finally { await unlink(temporary).catch(() => {}); }
  }
  // The layout Codex learned on a blog (layout.json in its work folder), taken once it is there.
  const learnFolder = site => path.join(store.root, 'learn', site);
  async function adoptLearned(site) {
    const learned = path.join(learnFolder(site), 'layout.json');
    const info = await stat(learned).catch(() => null);
    if (!info) return false;
    let value;
    try { value = JSON.parse(await readFile(learned, 'utf8')); } catch { return false; }
    const layout = Object.fromEntries(layoutKeys.map(key => [key, String(value?.[key] ?? '').trim()]).filter(([, text]) => text));
    await rename(learned, path.join(learnFolder(site), 'layout.used.json')).catch(() => {});
    if (!layoutReady(layout)) return false;
    settings = validSettings({...settings, layouts: {...settings.layouts,
      [site]: {layout, by: 'codex', at: info.mtime.toISOString(), checked: Number(value?.checked?.listItems) || 0, board: learnBoards[site]}}});
    await writeJson(file, settings);
    return true;
  }
  const adoptAll = async () => { for (const site of Object.keys(sites)) await adoptLearned(site); };
  // The screen never gets a password back: only whether one is kept.
  const shown = () => settings && {...settings, login: {account: settings.login.account ?? '', hasPassword: Boolean(settings.login.sealed)}};
  // The 계정 ID is the 사번 of the personal board.
  const account = () => settings?.login.account || null;
  const view = () => ({settings: shown(), account: account(), configured: configured(settings),
    layoutReady: Object.fromEntries(Object.keys(sites).map(site => [site, layoutReady(settings?.layouts[site]?.layout)])),
    job: job && {board: job.board, action: job.action, step: job.step, done: job.done, total: job.total, error: job.error ?? null, code: job.code ?? null, running: job.running},
    last, waitingRecipe: watchers.recipe ? {board: watchers.recipe.board, count: watchers.recipe.count} : null,
    learning: Object.fromEntries(Object.keys(sites).filter(site => watchers['layout-' + site]).map(site => [site, watchers['layout-' + site].board])), ready: Object.fromEntries(allBoards.map(board => [board, Boolean(settings?.urls[board]) && (board !== 'personal' || Boolean(account()))]))});

  // Every blog (지식 블로그 and task 블로그) sends a browser that is not logged in to the company SSO: the app opens the
  // board in the work browser and, when the SSO login page shows, types the account and password from 설정 there.
  // The work browser keeps the session for reading and for Codex; Codex never gets the password.
  async function signIn(board) {
    const login = settings.login;
    const url = board === 'messenger' ? settings.messenger : settings.urls[board];
    if (!login.sealed || !url || !reader.signIn) return false;
    await reader.signIn({url, account: login.account, password: unseal(login.sealed)});
    return true;
  }
  // Before handing Codex a request the login is tried, but never holds it up: a failed or slow login (a company SSO
  // the app cannot fill in, 15 s at most) still hands the request over. 명령 프롬프트 then shows the blog in its 브라우저
  // 작업 화면, where the user can log in, and Codex is told so.
  async function trySignIn(board) {
    let timer;
    try {
      await Promise.race([signIn(board), new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('로그인이 15초 안에 끝나지 않았습니다.')), 15000); })]);
      return null;
    } catch (error) { return error.message; }
    finally { clearTimeout(timer); }
  }
  const loginNote = failed => failed ? [
    `참고: 앱의 자동 로그인이 되지 않았습니다(${failed}).`,
    '블로그에 로그인 화면이 보이면 비밀번호는 입력하지 말고, 사용자에게 "명령 프롬프트 아래 브라우저 작업 화면에서 회사 계정으로 로그인한 뒤 계속이라고 답해 주세요"라고 알리고 멈춘다.',
    '',
  ].join('\n') : '';
  const requester = () => account() ?? '';

  async function localDocs(board) {
    if (board === 'common') return commonDocuments(knowledgeRoot, store);
    if (board === 'personal') return personalDocuments(lessons());
    return resourceDocuments(await projects(), store);
  }
  // Every post of a board with the site's layout; none found where there were some: the blog's pages changed.
  // The task blog counts both of its boards together (the task board empties as requests are finished).
  async function readBoard(board, url) {
    const read = await reader.posts(url, settings.layouts[siteOf(board)].layout, (done, total) => { job.done = done; job.total = total; });
    if (siteOf(board) === 'knowledge') noticeChange(board, read.length);
    return read;
  }
  function noticeChange(key, found) {
    const site = siteOf(key), layout = settings.layouts[site];
    const before = seen[key] ?? (layout.by === 'codex' && (layout.board === key || site === 'task') ? layout.checked ?? 0 : 0);
    if (found) seen[key] = found;
    if (!found && before > 0)
      throw Object.assign(new Error(`${siteNames[site]} 화면이 바뀐 것 같습니다(글을 찾지 못함). Codex가 블로그 화면을 다시 익혀야 합니다.`), {code: 'LAYOUT'});
  }
  async function needLayout(site) {
    await adoptLearned(site);
    if (!layoutReady(settings.layouts[site].layout))
      throw Object.assign(new Error(`${siteNames[site]} 화면 규격을 아직 모릅니다. "블로그 화면 익히기 (Codex)"로 Codex가 먼저 익혀야 합니다.`), {code: 'LAYOUT'});
  }
  // The personal board is not an address of its own: the blog shows a menu named by each 사번 (the 계정 ID), found on
  // the page at the 개별 지식 지도 address. Found once per address and account while the app runs.
  const menus = {};
  async function personalUrl() {
    const base = settings.urls.personal, name = account();
    const key = base + '\n' + name;
    if (menus[key]) return menus[key];
    job.step = `메뉴에서 사번 ${name} 찾는 중`;
    const found = await reader.menuLink({url: base, name});
    if (!found) throw Object.assign(new Error(`개별 지식 지도: ${base} 화면에서 사번 ${name} 메뉴를 찾지 못했습니다. 블로그에 그 메뉴가 있는지, 설정의 계정 ID가 맞는지 확인하세요.`), {code: 'MENU'});
    return (menus[key] = found);
  }
  async function run(board, action) {
    const site = siteOf(board);
    if (!settings.urls[board]) throw new Error(`${boardNames[board]} 블로그 주소를 먼저 저장하세요.`);
    if (board === 'personal' && !account()) throw new Error('설정 › 블로그 연결에 계정 ID(사번)를 먼저 저장하세요.');
    job.step = `${boardNames[board]} 로그인`;
    if (action === 'learn') {
      // Codex learns the pages even when the app could not log in or find the 사번 menu: it works in the browser
      // the user sees, and the user can log in there.
      const failed = await trySignIn(board);
      const url = board === 'personal' && !failed ? await personalUrl().catch(() => settings.urls[board]) : settings.urls[board];
      await mkdir(learnFolder(site), {recursive: true, mode: 0o700});
      learnBoards[site] = board;
      const reason = relearn[site] ?? '';
      delete relearn[site];
      const result = {at: now().toISOString(), url, ...(failed ? {loginError: failed} : {}),
        learn: {folder: learnFolder(site), request: loginNote(failed) + learnRequest({url, folder: learnFolder(site), site, reason})}};
      // (The counts of the last compare stay with their own time: learning the pages compared nothing.)
      last[board] = {...last[board], ...result, ...(last[board]?.counts ? {compared: last[board].compared ?? last[board].at} : {})};
      watchLayout(site, board);
      return result;
    }
    await signIn(board);
    const url = board === 'personal' ? await personalUrl() : settings.urls[board];
    await needLayout(site);
    if (site === 'task') return listTasks();
    job.step = '블로그 글 읽는 중';
    const read = await readBoard(board, url);
    const layout = settings.layouts[site].layout, key = board + ' ' + url;
    const remote = read.filter(post => post.id);
    // Posts read without the app's marker line: other people's — or the app's own whose marker did not show (a body
    // cut short, a page that did not finish loading).
    const unmarked = read.filter(post => !post.id);
    const local = await localDocs(board);
    await adoptPosted(board, key);
    const addresses = await addressesOf(key);
    // What this app last put on the blog for each document (the content's hash): tells "the app's changed since"
    // from "the blog has a later version" when the two differ.
    const hashes = await addressesOf(key + ' #hash');
    // Each post's text as the blog showed it when it was last the same as the app's: a post changed on the blog since
    // is told from one the blog only shows its own way.
    const prints = await addressesOf(key + ' #seen');
    // One post is one post whatever address shows it (the list's, the search's, the one written down).
    const keyOf = postKeys(read.map(post => post.url));
    const there = () => new Set(remote.map(post => post.id));
    // A post that carries this document's title (a board may add a little around it).
    const titled = (post, doc) => { const title = looseText(post?.title), mine = looseText(doc.title); return mine.length >= 2 && (title === mine || (mine.length >= 6 && title.includes(mine))); };
    // The app's documents the list did not show: looked for at the address written down when each was posted, then
    // in the board's search (its title) — posting one again would put it on the blog twice. One that may well be
    // there but could not be made sure of (unsure: id → why) is not posted again either.
    const gone = [], unsure = new Map();
    let byAddress = 0, bySearch = 0;
    const atAddress = reader.read ? local.filter(doc => addresses[doc.id] && !there().has(doc.id)) : [];
    for (const [index, doc] of atAddress.entries()) {
      job.step = '기록한 주소로 글 확인 중'; job.done = index; job.total = atAddress.length;
      let post = null;
      try { post = await reader.read(addresses[doc.id], layout); } catch {}
      if (post?.id === doc.id) { remote.push(post); byAddress++; }
      // Another document's post is there now, or a page with neither this document's marker nor its title: the
      // address is no longer its post's.
      else if (post?.id || (post && !titled(post, doc) && !looseText(post.content).includes(looseText(doc.title)))) gone.push(doc.id);
      else unsure.set(doc.id, post ? '기록한 주소의 글에 제목은 있는데 앱 표식([SNC id=…] 줄)을 읽지 못함' : '기록한 주소의 글을 읽지 못함');
    }
    const searching = canSearch(layout) && Boolean(reader.search);
    const unseen = searching ? local.filter(doc => !there().has(doc.id)) : [];
    for (const [index, doc] of unseen.entries()) {
      job.step = '게시판 검색으로 확인 중'; job.done = index; job.total = unseen.length;
      let found = null;
      try { found = await reader.search(url, layout, doc.title); } catch {}
      // (Only this document's posts are taken from the results: every one of them — more than one are copies.)
      const mine = (found ?? []).filter(post => post.id === doc.id);
      for (const post of mine) if (!remote.some(known => known.url && post.url && keyOf(known.url) === keyOf(post.url))) remote.push(post);
      if (mine.length) { bySearch++; unsure.delete(doc.id); continue; }
      // The search shows a post with this title whose marker could not be read: it is there, as far as can be told.
      if ((found ?? []).some(post => !post.id && titled(post, doc))) unsure.set(doc.id, '검색에 제목이 같은 글이 있는데 앱 표식([SNC id=…] 줄)을 읽지 못함');
      // The board's own search finds no such post: the one that could not be read at its address is not there.
      else if (found && unsure.get(doc.id) === '기록한 주소의 글을 읽지 못함') { unsure.delete(doc.id); gone.push(doc.id); }
    }
    // The list itself shows a post with the document's title, its marker unread: not posted again.
    for (const doc of local) if (!there().has(doc.id) && !unsure.has(doc.id) && unmarked.some(post => titled(post, doc)))
      unsure.set(doc.id, '목록에 제목이 같은 글이 있는데 앱 표식([SNC id=…] 줄)을 읽지 못함');
    job.step = '앱과 비교하는 중';
    // None of the app's own posts found where it put some: this blog is not read the way it is built.
    const known = (await readState())[key] ?? {};
    // (Asked Codex to post and nothing read: perhaps not posted yet — unless the page is built of iframes or script
    // links the read way missed.)
    // (An iframe the read way already reads in, holding no posts: an empty board.)
    const unreadable = !read.length && ((read.look?.frames > 0 && !layout.frame) || read.look?.missingFrame || read.look?.scriptLinks >= 3);
    if (!remote.length && local.length && (known.found > 0 || known.posted > 0 || (known.asked && read.length > 0) || unreadable)) {
      const reason = `앱이 이 게시판(${url})에 글을 올렸는데, 지금 조회 방법으로는 ${read.length ? `글 ${read.length}개를 읽었지만 앱이 올린 글([SNC id=… 줄)을 하나도` : '글을 하나도'} 찾지 못했습니다` +
        `${known.found ? ` (전에는 ${known.found}개 찾음)` : ''}. 이 블로그에 맞는 조회 방법으로 다시 익혀 주세요.`;
      relearn[site] = reason;
      throw Object.assign(new Error(`${boardNames[board]}: 블로그에서 앱이 올린 글을 찾지 못했습니다(읽은 글 ${read.length}개). 이 블로그의 조회 방법을 Codex가 다시 익힌 뒤 이어서 비교합니다.`), {code: 'LAYOUT'});
    }
    if (remote.length) await noteRead(key, before => ({found: Math.max(before.found ?? 0, remote.length)}));
    // The same document posted more than once: one post stays (its address written down), the others are copies.
    const {keep, copies} = copiesOf(remote, addresses, keyOf);
    await noteAddresses(key, before => {
      for (const id of gone) delete before[id];
      for (const post of keep) if (post.url) before[post.id] = post.url;
      return before;
    });
    const plan = compare(local, keep, {posted: hashes, seen: prints, ...(board === 'personal' ? {text: lessonText} : {})});
    // Not on the blog as far as its marker goes, but a post that looks like it is there: held back, not posted again.
    const held = plan.upload.filter(doc => unsure.has(doc.id));
    plan.upload = plan.upload.filter(doc => !unsure.has(doc.id));
    // What the blog holds of the app's content as it is now: remembered as posted (also what Codex or another run put there).
    const matching = plan.same.map(doc => [doc.id, keep.find(post => post.id === doc.id)?.markerHash]).filter(([id, hash]) => hash && hash === contentHash(local.find(doc => doc.id === id).content) && hashes[id] !== hash);
    if (matching.length) await noteAddresses(key + ' #hash', before => Object.assign(before, Object.fromEntries(matching)));
    const shown = plan.same.map(doc => [doc.id, textPrint(keep.find(post => post.id === doc.id)?.content ?? '')]).filter(([id, print]) => prints[id] !== print);
    if (shown.length) await noteAddresses(key + ' #seen', before => Object.assign(before, Object.fromEntries(shown)));
    const at = now().toISOString();
    const result = {at, compared: at, url, counts: {...planCounts(plan), copies: copies.length, held: held.length}, found: {byAddress, bySearch},
      // What was compared: the app's documents, and the posts read from the blog (with the app's marker, without it,
      // and those whose text did not show) — so the numbers can be checked against the blog's own.
      read: {local: local.length, listed: read.length, marked: read.length - unmarked.length, unmarked: unmarked.filter(post => post.content).length, unread: unmarked.filter(post => !post.content).length,
        ...(Number.isInteger(read.pages) ? {pages: read.pages} : {}), ...(read.capped ? {capped: true} : {}), search: searching},
      titles: {upload: plan.upload.slice(0, 50).map(doc => doc.title), download: plan.download.slice(0, 50).map(doc => doc.title),
        toBlog: plan.toBlog.slice(0, 50).map(doc => doc.title), toApp: plan.toApp.slice(0, 50).map(doc => doc.title), copies: copies.slice(0, 50).map(copy => copy.title),
        held: held.slice(0, 50).map(doc => `${doc.title} — ${unsure.get(doc.id)}`)}};
    // The counts are kept as things are after this run's own work (what it took, posted and deleted); before: as compared.
    const before = {...result.counts};
    // Copies deleted when the app writes to the blog (not on a compare): the learned way, after checking each
    // address still shows that document's [SNC id=…]; what it could not delete goes to Codex.
    let copiesLeft = [], copiesFailed = '';
    if (copies.length && (action === 'prepare' || action === 'sync')) {
      const way = reader.remove ? await recipes.get('knowledge') : null;
      copiesLeft = way?.delete ? [] : copies;
      if (way?.delete) for (const [index, copy] of copies.entries()) {
        job.step = '학습한 방법으로 중복 글 삭제 중'; job.done = index; job.total = copies.length;
        try { await reader.remove({postUrl: copy.url, recipe: way, expect: `[SNC id=${copy.id} updated=`}); }
        catch (error) { copiesLeft.push(copy); copiesFailed = `"${copy.title}" 삭제: ${error.message}`; }
      }
      result.removed = copies.length - copiesLeft.length;
      result.counts.copies -= result.removed;
      if (copiesLeft.length) result.copies = {count: copiesLeft.length, text: copiesRequest({board, url, copies: copiesLeft}),
        request: [copiesRequest({board, url, copies: copiesLeft}), ...await recipeNote('knowledge', copiesFailed)].join('\n')};
    }
    if (action === 'pull' || action === 'sync') {
      job.step = '블로그에서 받는 중';
      // (개별 지식 지도 takes lessons only: another kind of post there stays "블로그에만 있음".)
      const takes = post => board !== 'personal' || post.id.startsWith('lesson/');
      for (const post of [...plan.download, ...plan.toApp]) {
        if (!takes(post)) continue;
        if (board === 'personal') await lessons().put(lessonFromPost(post));
        else await store.put(board, post);
      }
      const took = {download: plan.download.filter(takes).length, toApp: plan.toApp.filter(takes).length};
      result.taken = took.download + took.toApp;
      result.counts.download -= took.download; result.counts.toApp -= took.toApp; result.counts.same += result.taken;
      if (board === 'common') search?.indexBlog(await store.list('common'));
    }
    if (action === 'prepare' || action === 'sync') {
      const docs = [...plan.upload, ...plan.toBlog];
      // The way Codex learned to write here: the app posts by itself; what it could not post goes to Codex.
      const recipe = docs.length && reader.write ? await recipes.get('knowledge') : null;
      let rest = docs, failed = '';
      if (recipe) {
        for (const [index, doc] of docs.entries()) {
          job.step = '학습한 방법으로 블로그에 올리는 중'; job.done = index; job.total = docs.length;
          const body = postBody(doc);
          let written;
          try { written = await reader.write({boardUrl: url, postUrl: doc.url ?? null, recipe, title: doc.title, body, marker: body.slice(body.lastIndexOf('[SNC id='))}); }
          catch (error) { failed = `"${doc.title}" ${error.message}`; rest = docs.slice(index); break; }
          rest = docs.slice(index + 1);
          // Its address written down (found in the board's search when the page after posting did not show it).
          let address = doc.url ?? written?.url ?? null;
          if (!address && canSearch(layout) && reader.search) address = (await reader.search(url, layout, doc.title).catch(() => [])).find(post => post.id === doc.id)?.url ?? null;
          if (address) await noteAddresses(key, before => ({...before, [doc.id]: address}));
          await noteAddresses(key + ' #hash', before => ({...before, [doc.id]: contentHash(doc.content)}));
        }
        result.posted = docs.length - rest.length;
        // (Posted in order: the ones the blog lacked first, then the ones the app had newer.)
        const fresh = Math.min(result.posted, plan.upload.length);
        result.counts.upload -= fresh; result.counts.toBlog -= result.posted - fresh; result.counts.same += result.posted;
        if (result.posted) await noteRead(key, before => ({asked: true, posted: (before.posted ?? 0) + result.posted}));
        if (failed) result.recipeError = failed;
      }
      if (rest.length) {
        job.step = '올릴 글 준비 중';
        const box = await store.outbox(board, rest);
        // Many posts: Codex posts only the first one and saves (or fixes) the way; the app then posts the rest by
        // itself as soon as the way is saved (watchRecipe), instead of Codex working through hundreds of posts.
        const learnFirst = rest.length > 1 && Boolean(reader.write);
        // (Copies the app could not delete go in the same request: one Codex session for the board.)
        const request = [...(result.copies ? [result.copies.text, ''] : []), uploadRequest({board, url, folder: box.folder, list: box.list, learnFirst}),
          ...await recipeNote('knowledge', failed || copiesFailed)].join('\n');
        if (result.copies) result.copies.inUpload = true;
        result.upload = {count: rest.length, folder: box.folder, request, ...(learnFirst ? {learnFirst: true} : {})};
        await noteRead(key, () => ({asked: true}));
        if (learnFirst) watchRecipe(board, rest.length);
      } else result.upload = {count: 0};
    }
    if (Object.keys(before).some(name => before[name] !== result.counts[name])) result.before = before;
    last[board] = result;
    return result;
  }

  // ── 대시보드: the task boards ──
  const pendingFile = () => path.join(store.root, 'task', 'pending.json');
  async function pending() {
    try { return JSON.parse(await readFile(pendingFile(), 'utf8')); } catch { return []; }
  }
  async function listTasks() {
    const read = {};
    for (const board of taskBoards) {
      job.step = `${boardNames[board]} 로그인`;
      await signIn(board);
      job.step = `${boardNames[board]} 글 읽는 중`;
      read[board] = (await readBoard(board, settings.urls[board])).map(post => readTask(post, board)).filter(Boolean);
    }
    noticeChange('task', read.task.length + read['task-end'].length);
    // What this PC asked for: kept until the blog shows it (posted, or on task-end once finished).
    const known = new Set([...read.task, ...read['task-end']].map(task => task.id));
    const ended = new Set(read['task-end'].map(task => task.id));
    const mine = (await pending()).filter(item => item.completing ? !ended.has(item.id) : !known.has(item.id));
    await writeJson(pendingFile(), mine);
    const tasks = mergeTasks({open: read.task, ended: read['task-end'], pending: mine});
    const result = {at: now().toISOString(), url: settings.urls.task, tasks, counts: taskCounts(tasks)};
    last.task = result;
    return result;
  }
  async function remember(item) {
    const list = (await pending()).filter(entry => entry.id !== item.id);
    list.push(item);
    await writeJson(pendingFile(), list);
  }
  const showPending = async () => {
    // Shown at once (before the next read of the blog): what was asked for here, merged into the last list.
    const list = await pending();
    const before = (last.task?.tasks ?? []).filter(task => task.status !== 'posting');
    const tasks = mergeTasks({open: before.filter(task => task.board === 'task' && task.status !== 'done'), ended: before.filter(task => task.status === 'done'), pending: list});
    last.task = {...last.task, at: last.task?.at ?? null, tasks, counts: taskCounts(tasks)};
  };

  const service = {
    async state() { await load(); await adoptAll(); return full(); },
    // 설정: a kept way forgotten (Codex learns it again the next time).
    async forget(kind) {
      await load();
      if (!['knowledge', 'task', 'messenger'].includes(kind)) throw new Error('잊을 조작 방법을 확인하세요.');
      await unlink(recipes.fileOf(kind)).catch(() => {});
      return full();
    },
    // From 설정: a password typed again replaces the kept one; left empty, the kept one stays (same account).
    async save(input = {}) {
      await load();
      const name = String(input.login?.account ?? '').trim();
      const password = String(input.login?.password ?? '');
      const kept = settings.login.account === name ? settings.login.sealed : undefined;
      const login = name ? {account: name, sealed: password ? seal(password) : kept} : {};
      // Layouts Codex learned stay as they were unless they are typed differently on the screen.
      const layouts = {};
      for (const site of Object.keys(sites)) {
        const typed = input.layouts?.[site]?.layout;
        const current = settings.layouts[site];
        const same = !typed || layoutKeys.every(key => String(typed[key] ?? '').trim() === (current.layout[key] ?? ''));
        layouts[site] = same ? current : {layout: typed};
      }
      const before = settings.urls, accountBefore = settings.login.account ?? '';
      settings = validSettings({urls: input.urls, messenger: input.messenger, login, layouts});
      // What was last read belongs to the blog (and, for 개별 지식 지도, the 사번) it was read from.
      for (const board of allBoards) if (before[board] !== settings.urls[board] || (board === 'personal' && accountBefore !== (settings.login.account ?? ''))) delete last[board];
      // A wait for Codex belongs to the blog it was asked about: another address there ends it.
      for (const [key, watcher] of Object.entries(watchers)) {
        const boards = key === 'recipe' ? [watcher.board] : sites[key.slice('layout-'.length)] ?? [];
        if (boards.some(board => before[board] !== settings.urls[board])) { clearInterval(watcher.timer); delete watchers[key]; }
      }
      await writeJson(file, settings);
      return full();
    },
    // A board's own work browser (명령 프롬프트, one per board): logged in with the company account like the app's,
    // when the page it opens is on one of the blogs or the messenger in 설정.
    async signInBrowser({endpoint, url}) {
      await load();
      if (!settings.login.sealed || !readerFor) return false;
      const host = (() => { try { return new URL(url).host; } catch { return null; } })();
      const known = [...Object.values(settings.urls), settings.messenger].filter(Boolean).some(address => { try { return new URL(address.replaceAll('{사번}', 'x')).host === host; } catch { return false; } });
      if (!known) return false;
      await readerFor(endpoint).signIn({url, account: settings.login.account, password: unseal(settings.login.sealed)});
      return true;
    },
    // 설정 › 로그인 확인: the app logs in to the first blog that has an address, as it does before every job.
    async check() {
      await load();
      if (!settings.login.account || !settings.login.sealed) throw new Error('계정 ID와 패스워드를 먼저 저장하세요.');
      const board = allBoards.find(name => settings.urls[name]);
      if (!board) throw new Error('블로그 주소를 먼저 저장하세요.');
      await signIn(board);
      return {...await full(), signedIn: board};
    },
    // Knowledge boards: compare (only), pull (take from the blog), prepare (files and the request for Codex), sync (all).
    // Task board: list (read task and task-end). Both: learn (Codex learns the blog's pages).
    async start(board, action) {
      await load();
      if (!allBoards.includes(board) || !actions[siteOf(board)].includes(action) || (siteOf(board) === 'task' && action === 'list' && board !== 'task'))
        throw new Error('블로그 작업을 확인하세요.');
      if (job?.running) throw new Error(`${boardNames[job.board]} 작업이 진행 중입니다. 끝난 뒤 다시 누르세요.`);
      job = {board, action, step: '시작', done: 0, total: 0, running: true};
      const current = job;
      current.promise = run(board, action).then(result => { current.result = result; return result; },
        error => { current.error = error.message; current.code = error.code ?? null; throw error; })
        .finally(() => { current.running = false; });
      current.promise.catch(() => {});
      return view();
    },
    // 대시보드 › 요청: Codex writes the request up as a task document and posts it on the task board.
    async requestTask(input = {}) {
      await load();
      if (!configured(settings).task) throw new Error('설정에서 task·task-end 블로그 주소를 먼저 등록하세요.');
      const kind = taskKinds.includes(input.kind) ? input.kind : null;
      const text = String(input.text ?? '').replace(/\r\n/gu, '\n').trim();
      if (!kind) throw new Error('요청 종류(개발·테스트)를 고르세요.');
      if (!text) throw new Error('요청 내용을 쓰세요.');
      if (text.length > 20000) throw new Error('요청 내용이 너무 깁니다(20000자까지).');
      // The 담당자 (사번, or a name Codex looks up in the messenger) is told on the messenger once the task is posted.
      const to = String(input.to ?? '').trim().slice(0, 60);
      if (!to) throw new Error('담당자(사번 또는 이름)를 쓰세요.');
      const failed = await trySignIn('task') ?? (settings.messenger ? await trySignIn('messenger') : null);
      const at = now().toISOString();
      const task = {id: newTaskId(now()), kind, by: requester(), to, at, title: `[${kind}] ${text.split('\n')[0].slice(0, 60)}`};
      const folder = path.join(store.root, 'task', 'requests', task.id);
      await mkdir(folder, {recursive: true, mode: 0o700});
      await writeFile(path.join(folder, 'request.txt'), text + '\n', {mode: 0o600});
      await remember(task);
      await showPending();
      const ways = [...await recipeNote('task'), ...(settings.messenger ? await recipeNote('messenger') : [])];
      return {...view(), task, ...(failed ? {loginError: failed} : {}),
        request: [loginNote(failed) + taskRequest({task, url: settings.urls.task, messenger: settings.messenger, folder, marker: taskMarker(task)}), ...ways].join('\n')};
    },
    // 대시보드 › 완료 처리: Codex moves the task to task-end with what was done.
    async completeTask(input = {}) {
      await load();
      const task = last.task?.tasks?.find(item => item.id === input.id);
      if (!task || !['open', 'completing'].includes(task.status) || !task.url) throw new Error('task 게시판에서 그 요청을 찾지 못했습니다. 새로고침한 뒤 다시 누르세요.');
      const note = String(input.note ?? '').replace(/\r\n/gu, '\n').trim().slice(0, 4000);
      // Who hears of it on the messenger: the 사번 given, else the requester.
      const notify = String(input.notify ?? '').trim().slice(0, 60) || task.by;
      const failed = await trySignIn('task') ?? await trySignIn('task-end') ?? (settings.messenger ? await trySignIn('messenger') : null);
      if (job?.running) throw new Error(`${boardNames[job.board]} 작업이 진행 중입니다. 끝난 뒤 다시 누르세요.`);
      const done = now().toISOString(), by = requester();
      const marker = taskMarker({...task, done, doneBy: by});
      await remember({id: task.id, kind: task.kind, by: task.by, to: task.to, at: task.at, title: task.title, url: task.url, board: 'task', completing: done});
      task.status = 'completing'; task.completing = done;
      last.task.counts = taskCounts(last.task.tasks);
      const codex = async (extra = []) => [loginNote(failed) + completeRequest({task, url: settings.urls.task, endUrl: settings.urls['task-end'],
        messenger: settings.messenger, notify, note, by, marker}), ...extra].join('\n');
      // The ways Codex learned (task blog write and delete, messenger): the app does it all by itself, at once.
      const taskWay = reader.write ? await recipes.get('task') : null;
      const messengerWay = settings.messenger ? await recipes.get('messenger') : null;
      if (failed || !taskWay?.delete || (settings.messenger && !messengerWay))
        return {...view(), ...(failed ? {loginError: failed} : {}),
          request: await codex([...await recipeNote('task'), ...(settings.messenger ? await recipeNote('messenger') : [])])};
      const report = task.kind === '테스트' ? '테스트 완료' : '개발 완료';
      job = {board: 'task', action: 'complete', step: '시작', done: 0, total: 0, running: true};
      const current = job, steps = [];
      current.promise = (async () => {
        try {
          current.step = '학습한 방법으로 task-end에 올리는 중';
          const written = await reader.write({boardUrl: settings.urls['task-end'], recipe: taskWay, ...endPost({task, by, done, note, marker}), marker});
          steps.push('task-end에 올림');
          let endUrl = written.url;
          if (!endUrl) {
            current.step = 'task-end에서 올린 글 찾는 중';
            endUrl = (await reader.posts(settings.urls['task-end'], settings.layouts.task.layout)).find(post => String(post.content ?? '').includes(marker))?.url ?? null;
            if (!endUrl) throw new Error('올린 글을 task-end 게시판에서 찾지 못했습니다.');
          }
          current.step = '학습한 방법으로 task 원래 글 삭제 중';
          await reader.remove({postUrl: task.url, recipe: taskWay});
          steps.push('task 원래 글 삭제');
          if (settings.messenger) {
            current.step = `학습한 방법으로 메신저 ${notify}에게 ${report} 보고 중`;
            await reader.message({url: settings.messenger, recipe: messengerWay, to: notify, text: `[${report}] ${task.title} · 완료 ${by} · ${endUrl}`});
            steps.push(`메신저로 ${notify}에게 보고`);
          }
          return (last.complete = {id: task.id, title: task.title, endUrl, steps, at: now().toISOString()});
        } catch (error) {
          // What is left goes to Codex, with what failed, to do and to fix the kept way.
          const where = current.step.replace('학습한 방법으로 ', '');
          const kind = where.startsWith('메신저') ? 'messenger' : 'task';
          const reason = `${where}: ${error.message}`;
          const request = [`앱이 학습한 방법으로 완료 처리를 하다가 멈췄다(${reason}). 이미 끝난 단계: ${steps.join(', ') || '없음'}. 끝난 단계는 다시 하지 않고 나머지만 한다.`,
            await codex(await recipeNote(kind, reason))].join('\n');
          last.complete = {id: task.id, title: task.title, steps, error: reason, request, at: now().toISOString()};
          throw Object.assign(new Error(`학습한 방법으로 완료 처리를 하다가 멈췄습니다(${reason}). 나머지는 Codex가 합니다.`), {code: 'RECIPE'});
        }
      })().then(result => { current.result = result; return result; }, error => { current.error = error.message; current.code = error.code ?? null; throw error; })
        .finally(() => { current.running = false; });
      current.promise.catch(() => {});
      return view();
    },
    // For callers that wait for the job (tests, the start of the app).
    wait: () => job?.promise ?? Promise.resolve(null),
  };
  return service;
}
