// 지식 블로그 동기화: the knowledge maps kept on the company knowledge blog.
//   공통 지식 지도 (common)  — verified sources only: the public Wiki and the skills the app ships with.
//   개별 지식 지도 (personal) — one person's own records, under the blog's menu named by their 사번: their lessons (학습).
//   리소스 지도 (resources)   — each analysed project's resource map with its connection points.
// The blog has no API. The app reads it through the work browser (the blog's pages, logged in with SSO there) to
// compare, and takes what is new on the blog; what the blog lacks is written there by Codex (the LLM working the
// blog's own write page in the work browser), from files the app prepares. Each post carries one marker line:
//   [SNC id=<doc id> updated=<ISO time> hash=<16 hex>]
// so the same document is matched on both sides; when both changed, the one changed last wins.
import {createHash} from 'node:crypto';
import {mkdir, readFile, readdir, rename, rm, stat, unlink, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

export const boards = ['common', 'personal', 'resources'];
// The task blog (대시보드): requests for development or testing (task) and the finished ones (task-end).
export const taskBoards = ['task', 'task-end'];
export const allBoards = [...boards, ...taskBoards];
export const sites = {knowledge: boards, task: taskBoards};
export const siteOf = board => taskBoards.includes(board) ? 'task' : 'knowledge';
export const siteNames = {knowledge: '지식 블로그', task: 'task 블로그'};
export const boardNames = {common: '지식 지도', personal: '개별 지식 지도', resources: '리소스 지도', task: 'task', 'task-end': 'task-end'};
// (Any space between the parts: a blog's editor may show them as non-breaking spaces.)
const markerPattern = /\[SNC\s+id=([^\s\]]+)\s+updated=([^\s\]]+)\s+hash=([0-9a-f]{16})\]/u;
const digest = text => createHash('sha256').update(String(text).replace(/\r\n/gu, '\n').trim()).digest('hex').slice(0, 16);
// The hash a post's marker carries: of the app's content as it was posted.
export const contentHash = digest;
const isoOf = value => { const time = new Date(value).getTime(); return Number.isFinite(time) ? new Date(time).toISOString() : null; };

// ── The blog page's layout: how the app finds posts on the list, a post's title and body (CSS selectors). The
// company blog's format is not known in advance: Codex learns it on the blog's own pages (learnRequest) and the app
// adopts what it wrote after checking it; it can also be typed in 지식 블로그 설정. This one fits the stand-in blog
// (scripts/fake-knowledge-blog.mjs).
// The read way of the blog (조회 방법) besides the selectors, for blogs whose pages are not plain links:
//   frame     — the iframe that holds the list (empty: the page itself)
//   listUrl   — list pages by address, {page} the page number ({board}: the board's address), instead of "next"
//   idFrom    — the attribute of a list post (or its link) that holds its number (e.g. onclick, href, data-seq)
//   idPattern — a regular expression whose first group is that number (e.g. goView\('(\d+)'\))
//   postUrl   — a post's address made from that number, {id}
//   postFrame — the iframe that holds the post's title, body and date (empty: the page itself)
// The board's search (검색), to find a post by its title before posting it and to find copies of it:
//   searchUrl    — the search results' address, {query} the words searched ({board}: the board's address)
//   searchInput  — else the search box on the board's page (in frame when the list is in an iframe), and
//   searchButton — its search button (empty: Enter). The results are read like the list (item, link, next).
export const layoutKeys = ['item', 'link', 'title', 'next', 'postTitle', 'postBody', 'postDate', 'frame', 'listUrl', 'idFrom', 'idPattern', 'postUrl', 'postFrame',
  'searchUrl', 'searchInput', 'searchButton'];
export const canSearch = layout => Boolean(layout?.searchUrl || layout?.searchInput);
export const requiredLayout = ['item', 'link', 'postBody'];
export const layoutReady = layout => requiredLayout.every(key => typeof layout?.[key] === 'string' && layout[key].trim());
export const defaultLayout = {
  item: '.post', link: 'a.post-link', title: '.post-title', next: 'a.next',
  postTitle: 'h1.post-title', postBody: '.post-body', postDate: '.post-date',
};

// ── Marker and body ──
export function postBody(doc) {
  return `${doc.content.replace(/\r\n/gu, '\n').trim()}\n\n[SNC id=${doc.id} updated=${doc.updated} hash=${digest(doc.content)}]`;
}
// A post read from the blog: its document id and content, and when it changed. A post edited on the blog keeps the
// old marker but its content no longer has the marker's hash: then it counts as changed at the post's own date.
export function readPost({url, title, body, date}) {
  const text = String(body ?? '').replace(/\r\n/gu, '\n');
  const found = markerPattern.exec(text);
  if (!found) return {url, title, id: null, content: text.trim(), updated: isoOf(date), foreign: true};
  const content = text.slice(0, found.index).trim();
  const editedOnBlog = digest(content) !== found[3];
  // markerHash: the app's content when it was posted; blogDate: the post's own date on the blog (compare uses both).
  return {url, title, id: found[1], content, hash: digest(content), editedOnBlog, markerHash: found[3], markerUpdated: found[2], blogDate: isoOf(date),
    updated: editedOnBlog ? (isoOf(date) ?? new Date().toISOString()) : found[2]};
}
// The text as a blog shows it, for comparing: the company blog's editor turns the posted text into HTML, so what
// the app reads back (innerText) differs in spaces, line breaks, non-breaking spaces and markdown signs (# * _ \` >
// - | code fences, list numbers and link syntax) though nothing was changed. Those are left out on both sides before comparing.
export function looseText(text) {
  return String(text ?? '').normalize('NFC')
    .replace(/```[^\n]*/gu, '')
    // List numbers and bullets at a line's start: a blog shows them as list markers, which its text leaves out.
    .replace(/^[ \t\u00a0]*(?:\d{1,3}[.)]|[-*+•])[ \t\u00a0]+/gmu, '')
    .replace(/!?\[([^\]]*)\]\([^)\s]*\)/gu, '$1')
    .replace(/[\s\u00a0\u2007\u202f\u200b\u200c\u200d\u2060\ufeff]+/gu, '')
    .replace(/[#*_`>~|•·▪◦\-=]+/gu, '');
}
// Looser still, for a blog that joins lines or shows a list its own way: list numbers and bullets anywhere (a blog
// that joins the lines leaves them mid-line, one that draws the list leaves them out), then letters and digits only.
// What the words and numbers say is all that is compared.
export function wordsOnly(text) {
  return String(text ?? '').normalize('NFC')
    .replace(/```[^\n]*/gu, ' ')
    .replace(/!?\[([^\]]*)\]\([^)\s]*\)/gu, '$1')
    .replace(/(^|[\s\u00a0])(?:\d{1,3}[.)]|[-*+•])(?=[\s\u00a0]|$)/gu, '$1')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}
// What a text says, as one short mark (kept to tell later whether a blog's post was changed there).
export const textPrint = text => digest(wordsOnly(text));
// The same text, also as a blog shows it.
export const sameText = (a, b) => digest(a) === digest(b) || looseText(a) === looseText(b) || wordsOnly(a) === wordsOnly(b);

// ── One post, whatever address shows it ──
// A board gives the same post more than one address (the list's link carries the page it was on, the search's the
// words searched: view?no=12&page=3 and view?no=12&keyword=…). Two addresses are one post when they agree in what
// tells the board's posts apart: learned from the posts read — the parts of the address (its path, each query
// parameter) that differ from post to post. → key(url): the same key, the same post.
export function postKeys(urls) {
  const parsed = [...new Set(urls.filter(Boolean))].map(url => { try { return new URL(url); } catch { return null; } }).filter(Boolean);
  // (Three in four of the addresses differ in it: a post's number does in all, the page it was listed on in few.)
  const varies = values => parsed.length >= 2 && new Set(values).size >= Math.max(2, Math.ceil(parsed.length * 0.75));
  const byPath = varies(parsed.map(url => url.origin + url.pathname));
  const names = new Set(parsed.flatMap(url => [...url.searchParams.keys()]));
  const telling = [...names].filter(name => varies(parsed.map(url => url.searchParams.get(name) ?? ''))).sort();
  return url => {
    if (!url) return null;
    let at;
    try { at = new URL(url); } catch { return String(url); }
    // Nothing tells them apart yet (one post read, or addresses that differ only after #): the whole address.
    if (!byPath && !telling.length) return at.href;
    return at.origin + at.pathname + '?' + telling.map(name => name + '=' + (at.searchParams.get(name) ?? '')).join('&');
  };
}


// ── Compare: what to send to the blog, what to take from it ──
// local and remote: [{id, title, content, updated}]; remote items also have url.
// posted: {id: hash} — the content hash this app last put on the blog for each document (its own record).
// seen: {id: textPrint} — the post's text as the blog showed it when it was last the same as the app's.
// text(content): the part of a content that counts when asking "the same?" (a lesson without its 대상/폴더 line).
export function compare(local, remote, {posted = {}, seen = {}, text = content => content} = {}) {
  const byId = new Map(remote.filter(item => item.id).map(item => [item.id, item]));
  const plan = {same: [], upload: [], download: [], toBlog: [], toApp: []};
  for (const doc of local) {
    const post = byId.get(doc.id);
    byId.delete(doc.id);
    if (!post) { plan.upload.push(doc); continue; }
    // The same text, also when the blog shows it with other spaces, line breaks, list numbers or markdown signs.
    if (sameText(text(post.content), text(doc.content))) { plan.same.push(doc); continue; }
    if (post.markerHash) {
      // The post was made from the app's content as it is now: the text was changed on the blog → take it.
      if (post.markerHash === digest(doc.content)) { plan.toApp.push({...post, local: doc, updated: post.blogDate ?? post.updated ?? new Date().toISOString()}); continue; }
      // The app's content is not what was posted. The blog still holds what this app put there, or a version of the
      // document no later than the app's (the marker's own time, the document's — not the day it was posted): the
      // app's changed since → send it. Only a later version on the blog (posted from elsewhere) is taken.
      if (posted[doc.id] === post.markerHash || !(isoOf(post.markerUpdated) > (isoOf(doc.updated) ?? ''))) {
        // …unless the post's text was changed on the blog as well (not as it was when last the same as the app's) and
        // later than the app's change: both changed, the later one wins.
        if (seen[doc.id] && seen[doc.id] !== textPrint(post.content) && post.blogDate && post.blogDate > (isoOf(doc.updated) ?? '')) plan.toApp.push({...post, local: doc, updated: post.blogDate});
        else plan.toBlog.push({...doc, url: post.url});
      } else plan.toApp.push({...post, local: doc, updated: post.blogDate ?? post.markerUpdated});
      continue;
    }
    // Both have it and it differs: the one changed last.
    if ((post.updated ?? '') > (doc.updated ?? '')) plan.toApp.push({...post, local: doc});
    else plan.toBlog.push({...doc, url: post.url});
  }
  plan.download = [...byId.values()];
  return plan;
}
export const planCounts = plan => Object.fromEntries(Object.entries(plan).map(([key, list]) => [key, list.length]));

// ── Copies: the same document (the same [SNC id=…]) posted more than once ──
// remote: the posts read (with id); kept: {id: url} of the post the app knows it put there (its posted address).
// One post of each document stays: the one changed last (its marker's time, or the blog's date if edited there),
// then the one at the known address, then the first posted (earliest date). The others are copies to delete —
// only those with an address (a post opened by clicking cannot be deleted by the app).
// keyOf(url): what tells one post from another whatever address shows it (postKeys) — the same post reached by two
// addresses is one post, never a copy of itself.
export function copiesOf(remote, kept = {}, keyOf = url => url) {
  const groups = new Map();
  for (const post of remote) if (post.id) { if (!groups.has(post.id)) groups.set(post.id, []); groups.get(post.id).push(post); }
  const keep = [], copies = [];
  for (const [id, posts] of groups) {
    const mine = kept[id] ? keyOf(kept[id]) : null;
    const known = post => Number(Boolean(post.url && mine && keyOf(post.url) === mine));
    const order = [...posts].sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? '') || known(b) - known(a)
      || (a.blogDate ?? '').localeCompare(b.blogDate ?? '') || Number(Boolean(b.url)) - Number(Boolean(a.url)));
    keep.push(order[0]);
    const seen = new Set([order[0].url ? keyOf(order[0].url) : null]);
    for (const post of order.slice(1)) {
      // (Only a post with an address can be deleted; two reads of one post are one post.)
      if (!post.url || seen.has(keyOf(post.url))) continue;
      seen.add(keyOf(post.url));
      copies.push({...post, keep: order[0].url ?? null});
    }
  }
  return {keep, copies};
}

// ── Local documents of each map ──
function frontmatter(text) {
  const found = /^---\n([\s\S]*?)\n---\n?/u.exec(text.replace(/\r\n/gu, '\n'));
  const fields = {};
  if (found) for (const line of found[1].split('\n')) { const m = /^([\w-]+):\s*(.*)$/u.exec(line); if (m) fields[m[1]] = m[2].trim(); }
  return fields;
}
async function filesIn(directory, name) {
  const out = [];
  for (const entry of await readdir(directory, {withFileTypes: true}).catch(() => [])) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) out.push(...await filesIn(file, name));
    else if (name(entry.name)) out.push(file);
  }
  return out.sort();
}
const safeName = id => id.replace(/[^\p{L}\p{N}_.-]+/gu, '_').slice(0, 160);

// The store of what came from the blog (and the files Codex posts from), in the app's data bank.
export function createBlogStore(directory) {
  const root = path.join(directory, 'knowledge-blog');
  const docFile = (board, id) => path.join(root, board, safeName(id) + '.json');
  async function save(file, value) {
    await mkdir(path.dirname(file), {recursive: true, mode: 0o700});
    const temporary = file + '.' + randomUUID() + '.tmp';
    try { await writeFile(temporary, JSON.stringify(value), {mode: 0o600}); await rename(temporary, file); }
    finally { await unlink(temporary).catch(() => {}); }
  }
  return {
    root,
    async put(board, doc) { await save(docFile(board, doc.id), {id: doc.id, title: doc.title, content: doc.content, updated: doc.updated, url: doc.url ?? null}); },
    async list(board) {
      const out = [];
      for (const file of await filesIn(path.join(root, board), name => name.endsWith('.json')))
        out.push(JSON.parse(await readFile(file, 'utf8')));
      return out;
    },
    // The files Codex posts from: one per document, title on the first line, then the exact body (marker included).
    async outbox(board, docs) {
      const folder = path.join(root, 'outbox', board);
      await rm(folder, {recursive: true, force: true});
      await mkdir(folder, {recursive: true, mode: 0o700});
      const list = [];
      for (const [index, doc] of docs.entries()) {
        const name = String(index + 1).padStart(3, '0') + '.txt';
        await writeFile(path.join(folder, name), `${doc.title}\n${postBody(doc)}\n`, {mode: 0o600});
        list.push({file: name, id: doc.id, title: doc.title, url: doc.url ?? null});
      }
      await writeFile(path.join(folder, 'list.json'), JSON.stringify(list, null, 1), {mode: 0o600});
      return {folder, list};
    },
  };
}

// 공통: the public Wiki pages and skills bundled with the app, each changed when its "updated" says (else the file
// time); a newer copy taken from the blog replaces it, and pages only the blog has are added.
export async function commonDocuments(knowledgeRoot, store) {
  const docs = new Map();
  for (const file of await filesIn(path.join(knowledgeRoot, 'wiki'), name => name.endsWith('.md'))) {
    const text = await readFile(file, 'utf8');
    const meta = frontmatter(text);
    if (meta.visibility && meta.visibility !== 'public') continue;
    const id = 'wiki/' + (meta.id || path.basename(file, '.md'));
    docs.set(id, {id, title: meta.title || meta.id || path.basename(file, '.md'), content: text.trim(),
      updated: isoOf(meta.updated) ?? (await stat(file)).mtime.toISOString(), origin: 'app'});
  }
  for (const file of await filesIn(path.join(knowledgeRoot, 'skills'), name => name === 'SKILL.md')) {
    const text = await readFile(file, 'utf8');
    const meta = frontmatter(text);
    const id = 'skill/' + (meta.name || path.basename(path.dirname(file)));
    docs.set(id, {id, title: '스킬 · ' + (meta.name || path.basename(path.dirname(file))), content: text.trim(),
      updated: isoOf(meta.updated) ?? (await stat(file)).mtime.toISOString(), origin: 'app'});
  }
  for (const copy of await store.list('common')) {
    const own = docs.get(copy.id);
    if (!own || copy.updated > own.updated) docs.set(copy.id, {...copy, origin: 'blog'});
  }
  return [...docs.values()];
}

// 개별: one lesson per post, on the person's own board (their 사번).
export async function personalDocuments(lessons) {
  return (await lessons.list()).map(lesson => ({id: 'lesson/' + lesson.id, title: '학습 · ' + lesson.text.slice(0, 40),
    content: lesson.text + (lesson.scope ? `\n\n대상: ${lesson.scope.name}` : lesson.folder ? `\n\n폴더: ${lesson.folder}` : ''),
    updated: new Date(lesson.updated ?? lesson.created).toISOString(), lesson}));
}
// A lesson's own text in its post (the 대상 or 폴더 line under it says where it was learned: another PC taking the
// lesson does not keep that line, and the two are still the same lesson).
export const lessonText = content => String(content ?? '').split('\n\n대상: ')[0].split('\n\n폴더: ')[0].trim();
export function lessonFromPost(post) {
  return {id: post.id.slice('lesson/'.length), text: lessonText(post.content), updated: new Date(post.updated).getTime()};
}

// 리소스: one post per analysed project — its resource map summary with the connection points.
export async function resourceDocuments(projects, store) {
  const docs = new Map();
  for (const project of projects) {
    if (!project.brief) continue;
    docs.set('resource/' + project.id, {id: 'resource/' + project.id, title: '리소스 지도 · ' + project.name, content: project.brief, updated: project.at});
  }
  for (const copy of await store.list('resources')) {
    const own = docs.get(copy.id);
    if (!own || copy.updated > own.updated) docs.set(copy.id, {...copy, origin: 'blog'});
  }
  return [...docs.values()];
}

// ── Settings, managed in one place (설정 › 블로그 연결): the three knowledge boards, the two task boards, and one
// company account (계정 ID and password) the app logs in with when a blog sends it to the SSO login page. The 계정 ID is
// also the 사번: the personal board is the blog's menu of that name. Each blog (site) has its own page layout. The password arrives here already
// sealed by the app (safeStorage) and never goes back to the screen.
const urlOk = value => { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href.replace(/\/$/u, '') : null; } catch { return null; } };
function validLayout(input = {}, siteBoards) {
  const out = {layout: {}};
  for (const key of layoutKeys) {
    const value = String(input.layout?.[key] ?? '').trim();
    if (value) out.layout[key] = value.slice(0, 200);
  }
  if (input.by === 'codex' && layoutReady(out.layout)) out.by = 'codex', out.at = isoOf(input.at) ?? new Date().toISOString();
  else if (layoutReady(out.layout)) out.by = 'user';
  if (out.by === 'codex' && Number(input.checked) > 0) out.checked = Math.floor(Number(input.checked));
  if (out.by === 'codex' && siteBoards.includes(input.board)) out.board = input.board;
  return out;
}
export function validSettings(input = {}) {
  const out = {urls: {}, messenger: '', login: {}, layouts: {}};
  for (const board of allBoards) {
    const value = String(input.urls?.[board] ?? '').trim();
    if (value) {
      if (!urlOk(value)) throw new Error(`${boardNames[board]} 블로그 주소를 확인하세요 (http·https).`);
      out.urls[board] = value.replace(/\/$/u, '');
    }
  }
  // The company messenger (behind the same SSO): Codex tells the 담당자 and the requester there about a task.
  const messenger = String(input.messenger ?? '').trim();
  if (messenger) { if (!urlOk(messenger)) throw new Error('메신저 주소를 확인하세요 (http·https).'); out.messenger = messenger.replace(/\/$/u, ''); }
  // Earlier settings kept an account per task board: the task board's becomes the one account.
  const login = input.login ?? input.logins?.task ?? input.logins?.['task-end'];
  const name = String(login?.account ?? '').trim().slice(0, 120);
  if (name) {
    out.login.account = name;
    if (typeof login.sealed === 'string' && login.sealed) out.login.sealed = login.sealed;
  }
  for (const [site, siteBoards] of Object.entries(sites)) {
    // Earlier settings kept the knowledge blog's layout at the top level.
    const earlier = site === 'knowledge' && input.layout && !input.layouts?.knowledge
      ? {layout: input.layout, by: input.layoutBy, at: input.layoutAt, checked: input.layoutChecked, board: input.layoutBoard} : null;
    out.layouts[site] = validLayout(input.layouts?.[site] ?? earlier ?? {}, siteBoards);
  }
  return out;
}
// What a screen needs: every board of a site has its address (지식 뱅크 and 대시보드 stay locked until then).
export const configured = settings => Object.fromEntries(Object.entries(sites).map(([site, siteBoards]) => [site, siteBoards.every(board => Boolean(settings?.urls?.[board]))]));

// ── The upload request Codex gets ──
// learnFirst: Codex posts only the first one and saves the way it did it; the app posts the rest by itself with it.
// Posted twice is what must not happen: a post without an address is looked for on the board first (its title in the
// board's search, the [SNC id=…] line in what is found), and every post's address is written down (posted.json), so
// the app checks it at that address the next time and never posts it again.
const checkFirst = '먼저 게시판 검색으로 그 제목을 찾아, 본문 끝에 같은 [SNC id=…] 줄이 있는 글이 이미 있는지 확인한다(검색이 없으면 목록에서 찾는다). 있으면 새로 쓰지 않고 그 글을 수정 화면으로 연다(같은 글을 두 번 올리지 않는다).';
const record = 'posted.json(작업 폴더)에 [{"id": "list.json의 id", "url": "그 글의 주소"}, …] 형식으로 글마다 주소를 남긴다(이미 있던 글을 고쳤으면 그 글의 주소). 앱은 다음 비교 때 이 주소로 글을 확인한다.';
export function uploadRequest({board, url, folder, list, learnFirst = false}) {
  const name = boardNames[board];
  if (learnFirst) return [
    `지식 블로그의 ${name} 게시판(${url})에 올릴 글 ${list.length}개 중 첫 글 1개만 올리고, 그 조작 방법을 저장해줘. 나머지 ${list.length - 1}개는 앱이 저장된 방법으로 이어서 올린다. 작업 폴더: ${folder}`,
    '',
    `작업 폴더의 list.json에 올릴 글 목록이 있고, 글마다 파일이 하나씩 있다(첫 줄이 제목, 둘째 줄부터 끝까지가 본문).`,
    '순서:',
    `1. browser_open으로 ${url} 을 열어 게시판을 확인한다. 로그인 화면이 나오면 멈추고 "블로그 로그인이 필요합니다"라고 알린다(비밀번호는 입력하지 않는다).`,
    '2. list.json의 첫 글 하나만: url이 있으면 그 글을 열어 수정 화면으로 간다. url이 없으면 ' + checkFirst + ' 그런 글이 없을 때만 글쓰기 화면으로 간다. 제목 칸에 제목, 본문 칸에 본문 전체를 그대로 넣는다(맨 끝 [SNC id=… updated=… hash=…] 줄까지 한 글자도 바꾸지 않는다). 등록(저장)을 누른다.',
    '3. 등록 뒤 글 화면에 제목과 [SNC id=…] 줄이 보이는지 browser_read로 확인하고, ' + record,
    '4. 아래 [지식 블로그 글쓰기·수정] 안내대로 조작 방법(선택자)을 저장하고 멈춘다. 나머지 글은 올리지 않는다(앱이 올린다).',
    '   화면이 앱이 따라 할 수 없는 구조여서(다른 사이트의 iframe 편집기, 선택자로 잡히지 않는 칸 등) 방법을 저장할 수 없으면, 그 이유를 알리고 나머지 글도 직접 올린다.',
    '5. 올린 글, 저장한 방법, 실패한 것이 있으면 이유를 짧게 보고한다.',
    '파일을 고치거나 새로 만들지 않는다(조작 방법 파일은 예외). 다른 게시판이나 다른 글은 건드리지 않는다.',
  ].join('\n');
  return [
    `지식 블로그의 ${name} 게시판(${url})에 글 ${list.length}개를 올려줘. 작업 폴더: ${folder}`,
    '',
    `작업 폴더의 list.json에 올릴 글 목록이 있고, 글마다 파일이 하나씩 있다(첫 줄이 제목, 둘째 줄부터 끝까지가 본문).`,
    '순서:',
    `1. browser_open으로 ${url} 을 열어 게시판을 확인한다. 로그인 화면이 나오면 멈추고 "블로그 로그인이 필요합니다"라고 알린다(비밀번호는 입력하지 않는다).`,
    '2. 글마다: list.json의 url이 있으면 그 글을 열어 수정 화면으로 간다. url이 없으면 ' + checkFirst + ' 그런 글이 없을 때만 글쓰기 화면으로 간다. 제목 칸에 제목, 본문 칸에 본문 전체를 그대로 넣는다(맨 끝 [SNC id=… updated=… hash=…] 줄까지 한 글자도 바꾸지 않는다). 등록(저장)을 누른다.',
    '3. 등록 뒤 글 화면에 제목과 [SNC id=…] 줄이 보이는지 browser_read로 확인하고, ' + record,
    '4. 다 올리면 올린 개수, 실패한 글과 이유를 짧게 보고한다.',
    '파일을 고치거나 새로 만들지 않는다. 다른 게시판이나 다른 글은 건드리지 않는다.',
  ].join('\n');
}

// ── The request Codex gets to learn the blog's format (the app does not know it). It writes layout.json in the work
// folder; the app checks it on the board and keeps it (knowledge-blog-service.mjs).
// reason: why it is learned again (e.g. the app found none of the posts it put there): told to Codex.
export function learnRequest({url, folder, site = 'knowledge', reason = ''}) {
  return [
    `${siteNames[site]} 화면 규격을 익혀줘(이 블로그의 조회 방법). 게시판: ${url} · 작업 폴더: ${folder}`,
    ...(reason ? ['', `다시 익히는 이유: ${reason}`] : []),
    '',
    '앱이 이 블로그의 글 목록과 글 본문을 스스로 읽을 수 있도록, 이 블로그에 맞는 조회 방법(CSS 선택자와 주소 규칙)을 알아내 작업 폴더의 layout.json에 저장한다. 글을 쓰거나 고치지 않는다.',
    '순서:',
    `1. browser_open으로 ${url} 을 연다. 로그인 화면이 나오면 멈추고 "블로그 로그인이 필요합니다"라고 알린다(비밀번호는 입력하지 않는다).`,
    '2. 목록 화면과 글 하나의 화면 HTML을 본다. 작업 브라우저에 연결한 Playwright로 본다(e2e_test, 또는 run_command로 SNC_BROWSER_CDP 주소에 connectOverCDP 해서 page.content(), iframe이면 frame.content()). 작업 브라우저의 로그인 상태를 그대로 쓴다.',
    '3. 아래 항목을 정한다. 이 블로그가 쓰는 방식 그대로 정한다(사내 블로그는 목록·본문이 iframe 안이거나, 글 링크가 javascript:goView(\'123\') 같은 스크립트이거나, 다음 페이지가 스크립트 단추인 경우가 많다).',
    '   item: 목록에서 글 하나를 감싸는 요소 · link: 그 안의 글 링크(또는 누르는 요소) · title: 그 안의 제목 · next: 다음 페이지 링크나 단추(없으면 빈 문자열)',
    '   frame: 목록이 iframe 안이면 그 iframe 선택자 · listUrl: 페이지를 주소로 넘기면 그 주소 규칙({page}는 페이지 번호, 아니면 빈 문자열)',
    '   글 링크가 실제 주소가 아니면: idFrom(글 번호가 든 속성, 예: onclick, href, data-seq) · idPattern(그 값에서 글 번호를 첫 번째 괄호로 잡는 정규식, 예: goView\\(\'(\\d+)\'\\)) · postUrl(글 번호로 글 화면을 여는 주소, {id}가 글 번호)',
    '   postTitle: 글 화면의 제목 · postBody: 글 화면의 본문 · postDate: 글 화면의 작성·수정 날짜(없으면 빈 문자열) · postFrame: 글 화면의 제목·본문이 iframe 안이면 그 iframe 선택자',
    '   게시판 검색(앱이 글을 올리기 전에 이미 있는지, 같은 글이 두 번 올라갔는지 찾는 데 쓴다): searchUrl(검색 결과를 주소로 열 수 있으면 그 주소 규칙, {query}가 검색어) · 아니면 searchInput(게시판 화면의 검색 칸, 목록이 iframe 안이면 그 안의 칸)과 searchButton(검색 단추, Enter로 찾으면 빈 문자열). 검색 결과는 목록과 같은 item·link로 읽힌다(다르면 알린다).',
    '4. 정한 방법으로 실제로 확인한다: 목록에서 글이 여러 개 잡히는지, 다음 페이지로 넘어가는지, 글 화면을 주소로 열었을 때 제목·본문·날짜가 잡히는지, 글 하나의 제목으로 검색하면 그 글이 결과에 나오는지. 앱이 올린 글(본문 끝에 [SNC id=… updated=… hash=…] 줄이 있는 글)이 있으면 그 글을 찾아 본문에서 그 줄까지 읽히는지 꼭 확인한다.',
    `5. layout.json에 {"item": "...", "link": "...", "title": "...", "next": "...", "frame": "...", "listUrl": "...", "idFrom": "...", "idPattern": "...", "postUrl": "...", "postTitle": "...", "postBody": "...", "postDate": "...", "postFrame": "...", "searchUrl": "...", "searchInput": "...", "searchButton": "...", "checked": {"listItems": 목록에서 잡힌 글 수, "firstTitle": "첫 글 제목", "markers": 본문에서 [SNC id= 줄을 읽은 글 수}} 형식으로 저장한다(쓰지 않는 항목은 빈 문자열).`,
    '6. 정한 조회 방법과 확인 결과를 짧게 보고한다.',
  ].join('\n');
}

// ── The request Codex gets to delete the copies (the app has no way to delete learned yet, or it failed) ──
// copies: [{id, title, url, keep}] — each a post to delete, keep the address of the one that stays.
export function copiesRequest({board, url, copies}) {
  return [
    `지식 블로그의 ${boardNames[board]} 게시판(${url})에 같은 글이 두 번 이상 올라가 있다. 글마다 1개만 남기고 아래 중복 글 ${copies.length}개를 삭제해줘.`,
    '순서:',
    '1. 글마다 그 주소를 열어, 본문 끝 [SNC id=…] 줄의 id가 아래 id와 같은지 확인한다. 다르거나 그 줄이 없으면 지우지 않고 알린다(앱이 올린 글이 아니다).',
    '2. 같으면 삭제 단추로 삭제한다. "남길 글" 주소의 글은 절대 지우지 않는다.',
    '3. 삭제에 쓴 방법(글 화면의 삭제 단추, 확인 창의 확인 단추)을 아래 [지식 블로그 글쓰기·수정·삭제] 조작 방법 파일의 "delete"에 저장한다(다음부터 앱이 바로 지운다). 파일의 다른 항목은 그대로 둔다.',
    '4. 다 지우면 지운 개수와 지우지 못한 글·이유를 짧게 보고한다.',
    ...copies.map(copy => `- id=${copy.id} · ${copy.title} · 지울 글 ${copy.url}${copy.keep ? ` · 남길 글 ${copy.keep}` : ''}`),
  ].join('\n');
}
