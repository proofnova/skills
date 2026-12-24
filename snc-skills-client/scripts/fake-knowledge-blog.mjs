#!/usr/bin/env node
// A stand-in for the company knowledge blog and its SSO, for development and the app regression test (the real ones
// are reachable only from the company network). Like the real blog it has no API: pages only (list, post, write,
// edit), behind an SSO login. The SSO is another host (port) and gives the account id (사번) at /api/me.
//
//   node scripts/fake-knowledge-blog.mjs [--sso-port=9361] [--blog-port=9362]
//   → SSO http://localhost:9361  (any id and a non-empty password log in; tests may give the accounts and passwords)
//   → blog boards http://localhost:9362/common  /personal (사번 메뉴 → /personal/<사번>)  /resources
//   → task boards http://localhost:9362/task  /task-end  (대시보드; a post can be deleted there)
//   → messenger   http://localhost:9362/messenger  (find a 사번, send a message)
//
// Both run on localhost: a browser sends a host's cookies to every port of it, as a company SSO cookie on the shared
// domain reaches the blog.
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const escape = value => String(value).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const page = (title, body) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${escape(title)}</title>
<style>body{font:15px sans-serif;max-width:900px;margin:24px auto}.post-body{white-space:pre-wrap;border:1px solid #ccc;padding:12px}
textarea{width:100%;height:320px}input[name=title]{width:100%}</style></head><body>${body}</body></html>`;
const readBody = request => new Promise((resolve, reject) => {
  let data = '';
  request.setEncoding('utf8');
  request.on('data', chunk => { data += chunk; if (data.length > 8 * 1024 * 1024) request.destroy(); });
  request.on('end', () => resolve(data));
  request.on('error', reject);
});
const form = text => Object.fromEntries(new URLSearchParams(text));
// A post's text as an editor's HTML (see rich).
function richBody(body) {
  const lines = String(body).replace(/\r\n/gu, '\n').split('\n');
  const out = [];
  let code = false;
  for (const [index, line] of lines.entries()) {
    if (/^```/u.test(line)) { out.push(code ? '</pre>' : '<pre>'); code = !code; continue; }
    if (code) { out.push(escape(line) + '\n'); continue; }
    const inline = text => escape(text).replace(/\*\*([^*]+)\*\*/gu, '<b>$1</b>').replace(/`([^`]+)`/gu, '<code>$1</code>').replace(/\[([^\]]+)\]\(([^)]+)\)/gu, '<a href="$2">$1</a>');
    if (!line.trim()) continue;
    if (index === lines.length - 1) { out.push(`<p>${escape(line).replace(/ /gu, '&nbsp;')}</p>`); continue; }
    const heading = /^(#{1,6})\s+(.*)$/u.exec(line);
    if (heading) { out.push(`<h${heading[1].length + 1}>${inline(heading[2])}</h${heading[1].length + 1}>`); continue; }
    const item = /^\s*(?:[-*+]|\d+\.)\s+(.*)$/u.exec(line);
    if (item) { out.push(`<ul><li>${inline(item[1])}</li></ul>`); continue; }
    out.push(`<p>${inline(line)}&nbsp;</p>`);
  }
  return out.join('');
}
const cookieOf = request => Object.fromEntries((request.headers.cookie || '').split(';').map(part => part.trim().split('=')).filter(pair => pair[0]));

// accounts: {id: password} that alone may log in (else any id with a non-empty password). A failed login shows the
// login page again with an error, as a company SSO does.
// pageDelay: every blog page answers this many ms late (a slow company blog behind its SSO).
// rich: posts are shown the way a company blog's editor shows them — as HTML: headings, list items, bold and code
// without their markdown signs, paragraphs instead of blank lines, non-breaking spaces in the last line.
// custom: the boards are built like many company blogs — the list inside an iframe, each post opened by the page's
// script (javascript: links with onclick="parent.goView('N')"), the next page by a script button, and the post's
// title, body and date inside an iframe of the post page. Plain links (.post a.post-link) are not there.
// Both builds have a search by title: ?q= on the board (a form), or in the custom list frame a box and a script button.
export function createFakeKnowledgeBlog({ssoPort = 0, blogPort = 0, perPage = 20, accounts = null, pageDelay = 0, rich = false, custom = false} = {}) {
  const sessions = new Map(); // token -> employee id
  const messages = []; // sent on the messenger: {from, to, text, at}
  const logins = []; // who logged in, in order (tests: the app's own login to the task blog)
  const boards = new Map(); // board path -> [{id, title, body, author, updatedAt}]
  const hidden = new Set(); // post ids the list leaves out (a list that misses some posts); the search still finds them
  let nextId = 1;
  const board = name => { if (!boards.has(name)) boards.set(name, []); return boards.get(name); };
  const who = request => sessions.get(cookieOf(request).snc_sso);

  const loginPage = (next, error = '') => page('SSO 로그인', `<h1>사내 SSO</h1>${error ? `<p id="error">${escape(error)}</p>` : ''}<form method="post" action="/login">
        <input type="hidden" name="next" value="${escape(next)}">
        <label>아이디(사번) <input id="username" name="username"></label> <label>비밀번호 <input id="password" name="password" type="password"></label>
        <button id="login" type="submit">로그인</button></form>`);
  const failures = [];
  const sso = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (request.method === 'GET' && url.pathname === '/') {
      response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
      return response.end(loginPage(url.searchParams.get('next') || ''));
    }
    if (request.method === 'POST' && url.pathname === '/login') {
      const {username = '', password = '', next = ''} = form(await readBody(request));
      if (!/^[A-Za-z0-9_-]{2,20}$/.test(username) || !password || (accounts && accounts[username] !== password)) {
        failures.push(username);
        response.writeHead(401, {'content-type': 'text/html; charset=utf-8'});
        return response.end(loginPage(next, '아이디와 비밀번호를 확인하세요.'));
      }
      const token = randomUUID();
      sessions.set(token, username);
      logins.push(username);
      response.writeHead(302, {'set-cookie': `snc_sso=${token}; Path=/; HttpOnly; SameSite=Lax`, location: next || '/done'});
      return response.end();
    }
    if (url.pathname === '/done') {
      response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
      return response.end(page('완료', '<p id="done">로그인되었습니다.</p>'));
    }
    if (url.pathname === '/api/me') {
      const id = who(request);
      response.writeHead(id ? 200 : 401, {'content-type': 'application/json'});
      return response.end(JSON.stringify(id ? {employeeId: id, name: '직원 ' + id} : {error: 'login'}));
    }
    response.writeHead(404); response.end();
  });

  const blog = http.createServer(async (request, response) => {
    if (pageDelay && request.method === 'GET') await new Promise(resolve => setTimeout(resolve, pageDelay));
    const url = new URL(request.url, 'http://localhost');
    const user = who(request);
    if (!user) {
      response.writeHead(302, {location: `${ssoUrl()}/?next=${encodeURIComponent(blogUrl() + url.pathname + url.search)}`});
      return response.end();
    }
    // The company messenger (behind the same SSO): a person found by 사번, a message sent to them. Messages are kept.
    if (url.pathname.replace(/\/$/u, '') === '/messenger') {
      if (request.method === 'POST') {
        const {to = '', text = ''} = form(await readBody(request));
        if (to.trim() && text.trim()) messages.push({from: user, to: to.trim(), text, at: new Date().toISOString()});
        response.writeHead(302, {location: '/messenger?to=' + encodeURIComponent(to.trim())});
        return response.end();
      }
      // Search (q): the people whose 사번 or name has it (a 사번-looking word is a person; "김담당" is two people).
      // Chat (to): the messages sent to that person and a box to send another.
      const q = (url.searchParams.get('q') ?? '').trim(), to = url.searchParams.get('to') ?? '';
      const people = !q ? [] : q === '김담당' ? [['K1001', '김담당'], ['K1002', '김담당']] : /^[A-Za-z0-9_-]{2,20}$/.test(q) ? [[q, '직원 ' + q]] : [];
      response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
      return response.end(page('메신저', `<h1>메신저</h1><form method="get" class="find"><input name="q" class="find-box" placeholder="사번·이름 검색" value="${escape(q)}"><button type="submit" class="find-button">찾기</button></form>
        <ul class="people">${people.map(([id, name]) => `<li><a class="person" href="/messenger?to=${encodeURIComponent(id)}">${escape(name)} (${escape(id)})</a></li>`).join('')}</ul>
        ${to ? `<h2 class="chat-with">${escape(to)}</h2><ul class="chat">${messages.filter(item => item.to === to).map(item => `<li>${escape(item.from)}: ${escape(item.text)}</li>`).join('')}</ul>
        <form method="post" class="send"><input type="hidden" name="to" value="${escape(to)}"><textarea name="text" class="message"></textarea><button type="submit" class="send-button">보내기</button></form>` : ''}`));
    }
    // The personal boards' page: a menu per 사번 (the boards that exist, and the one of whoever is logged in).
    if (url.pathname.replace(/\/$/u, '') === '/personal') {
      const ids = [...new Set([user, ...[...boards.keys()].filter(name => name.startsWith('personal/')).map(name => name.slice('personal/'.length))])].sort();
      response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
      return response.end(page('개별 지식 지도', `<h1>개별 지식 지도</h1><nav class="menu"><ul>${ids.map(id =>
        `<li><a class="menu-item" href="/personal/${encodeURIComponent(id)}">${escape(id)}</a></li>`).join('')}</ul></nav>`));
    }
    // The custom build (see custom): the board page is a frame around its list; posts open by script.
    const built = custom && url.pathname.match(/^\/(common|resources|personal\/[A-Za-z0-9_-]+)(?:\/(list|view|view-body))?\/?$/);
    if (built && request.method === 'GET') {
      const [, name, part] = built;
      const posts = board(name);
      const send = body => { response.writeHead(200, {'content-type': 'text/html; charset=utf-8'}); response.end(body); };
      const seq = Number(url.searchParams.get('seq'));
      if (!part) return send(page(name, `<h1>${escape(name)}</h1><script>function goView(id){location.href='/${name}/view?seq='+id;}</script>
        <iframe id="list-frame" src="/${name}/list?page=1" style="width:100%;height:600px"></iframe>`));
      if (part === 'list') {
        const pageNo = Math.max(1, Number(url.searchParams.get('page')) || 1);
        // The search (by title) in the list's own frame: a box and a script button.
        const q = (url.searchParams.get('q') ?? '').trim();
        const matching = q ? posts.filter(post => post.title.includes(q)) : posts.filter(post => !hidden.has(post.id));
        const shown = [...matching].sort((a, b) => b.id - a.id).slice((pageNo - 1) * perPage, pageNo * perPage);
        const more = matching.length > pageNo * perPage;
        return send(`<!doctype html><html><body><div class="search"><input id="kw" value="${escape(q)}"><a class="btn-search" href="#" onclick="location.replace('/${name}/list?page=1&q='+encodeURIComponent(document.getElementById('kw').value));return false;">검색</a></div>
          <table class="board">${shown.map(post =>
          `<tr class="row"><td class="no">${post.id}</td><td class="subj"><a href="javascript:void(0)" onclick="parent.goView('${post.id}');return false;">${escape(post.title)}</a></td><td>${post.updatedAt.slice(0, 10)}</td></tr>`).join('')}</table>
          ${more ? `<a class="pg-next" href="#" onclick="location.replace('/${name}/list?page=${pageNo + 1}&q=${encodeURIComponent(q)}');return false;">다음</a>` : ''}</body></html>`);
      }
      const post = posts.find(item => item.id === seq);
      if (!post) return send(page('없음', '<p>없는 글입니다.</p>'));
      if (part === 'view') return send(page(post.title, `<div class="top">게시판 ${escape(name)}</div><iframe id="body-frame" src="/${name}/view-body?seq=${post.id}" style="width:100%;height:600px"></iframe>
        <form method="post" action="/${name}/post/${post.id}/delete" onsubmit="return confirm('삭제할까요?')"><button class="btn-del" type="submit">삭제</button></form>`));
      return send(`<!doctype html><html><body><h2 class="view-title">${escape(post.title)}</h2><span class="date">${post.updatedAt}</span>
        <div class="content">${rich ? richBody(post.body) : `<pre>${escape(post.body)}</pre>`}</div></body></html>`);
    }
    const match = url.pathname.match(/^\/(common|resources|task-end|task|personal\/[A-Za-z0-9_-]+)(?:\/(write|post\/(\d+)(\/edit|\/delete)?))?\/?$/);
    if (!match) { response.writeHead(404); return response.end('없는 게시판'); }
    const [, name, action, postId, change] = match;
    const edit = change === '/edit';
    const posts = board(name);
    const canWrite = !name.startsWith('personal/') || name === 'personal/' + user;
    const html = (status, title, body) => { response.writeHead(status, {'content-type': 'text/html; charset=utf-8'}); response.end(page(title, body)); };
    const editor = (post, target) => `<h1>${post ? '글 수정' : '글쓰기'}</h1><form method="post" action="${target}">
      <input name="title" value="${escape(post?.title || '')}"><textarea name="body">${escape(post?.body || '')}</textarea>
      <button type="submit">등록</button></form>`;
    if (!action) {
      const pageNo = Math.max(1, Number(url.searchParams.get('page')) || 1);
      // The search (by title): ?q=, a box on the board's page.
      const q = (url.searchParams.get('q') ?? '').trim();
      const matching = q ? posts.filter(post => post.title.includes(q)) : posts.filter(post => !hidden.has(post.id));
      const shown = [...matching].sort((a, b) => b.id - a.id).slice((pageNo - 1) * perPage, pageNo * perPage);
      const more = matching.length > pageNo * perPage;
      return html(200, name, `<h1>${escape(name)}</h1><form class="search" method="get"><input name="q" class="search-box" value="${escape(q)}"><button class="search-button" type="submit">검색</button></form>
        ${canWrite ? `<a class="write" href="/${name}/write">글쓰기</a>` : ''}<ul class="post-list">${shown.map(post =>
        `<li class="post"><a class="post-link" href="/${name}/post/${post.id}"><span class="post-title">${escape(post.title)}</span></a>
        <span class="post-date">${post.updatedAt}</span></li>`).join('')}</ul>${more ? `<a class="next" href="/${name}?page=${pageNo + 1}${q ? '&amp;q=' + encodeURIComponent(q) : ''}">다음</a>` : ''}`);
    }
    if (action === 'write') {
      if (!canWrite) return html(403, '권한 없음', '<p>다른 사람의 게시판입니다.</p>');
      if (request.method === 'GET') return html(200, '글쓰기', editor(null, `/${name}/write`));
      const {title = '', body = ''} = form(await readBody(request));
      if (!title.trim()) return html(400, '실패', '<p>제목을 쓰세요.</p>');
      const post = {id: nextId++, title: title.trim(), body, author: user, updatedAt: new Date().toISOString()};
      posts.push(post);
      response.writeHead(302, {location: `/${name}/post/${post.id}`});
      return response.end();
    }
    const post = posts.find(item => item.id === Number(postId));
    if (!post) return html(404, '없음', '<p>없는 글입니다.</p>');
    if (change === '/delete') {
      if (!canWrite || request.method !== 'POST') return html(403, '권한 없음', '<p>삭제할 수 없습니다.</p>');
      posts.splice(posts.indexOf(post), 1);
      response.writeHead(302, {location: `/${name}`});
      return response.end();
    }
    if (edit) {
      if (!canWrite) return html(403, '권한 없음', '<p>다른 사람의 게시판입니다.</p>');
      if (request.method === 'GET') return html(200, '글 수정', editor(post, `/${name}/post/${post.id}/edit`));
      const {title = '', body = ''} = form(await readBody(request));
      Object.assign(post, {title: title.trim() || post.title, body, updatedAt: new Date().toISOString()});
      response.writeHead(302, {location: `/${name}/post/${post.id}`});
      return response.end();
    }
    return html(200, post.title, `<h1 class="post-title">${escape(post.title)}</h1><p class="post-meta">${escape(post.author)} · <time class="post-date">${post.updatedAt}</time></p>
      ${rich ? `<div class="post-body" style="white-space:normal">${richBody(post.body)}</div>` : `<div class="post-body">${escape(post.body)}</div>`}${canWrite ? `<a class="post-edit" href="/${name}/post/${post.id}/edit">수정</a>
      <form method="post" action="/${name}/post/${post.id}/delete"><button class="post-delete" type="submit">삭제</button></form>` : ''}`);
  });

  // Kept once known: a browser's late request after close() still gets an answer instead of crashing the test.
  let ssoPortNow = 0, blogPortNow = 0;
  const ssoUrl = () => `http://localhost:${ssoPortNow ||= sso.address()?.port ?? 0}`;
  const blogUrl = () => `http://localhost:${blogPortNow ||= blog.address()?.port ?? 0}`;
  const ready = Promise.all([new Promise(r => sso.listen(ssoPort, '127.0.0.1', r)), new Promise(r => blog.listen(blogPort, '127.0.0.1', r))]).then(() => { ssoUrl(); blogUrl(); });
  return {
    ready, ssoUrl, blogUrl, boards, logins, failures, messages, hidden,
    // For tests: what a person writes on the blog directly.
    write(name, {title, body, author = 'someone', updatedAt = new Date().toISOString()}) {
      const post = {id: nextId++, title, body, author, updatedAt};
      board(name).push(post);
      return post;
    },
    // Connections a browser keeps open (keep-alive) are cut, or closing would wait for them.
    close: () => Promise.all([sso, blog].map(server => new Promise(r => { server.close(r); server.closeAllConnections(); }))),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = name => Number(process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1]) || undefined;
  const fake = createFakeKnowledgeBlog({ssoPort: arg('sso-port') ?? 9361, blogPort: arg('blog-port') ?? 9362});
  await fake.ready;
  console.log(`SSO   ${fake.ssoUrl()}   (계정 확인 ${fake.ssoUrl()}/api/me)`);
  console.log(`블로그 ${fake.blogUrl()}/common  ${fake.blogUrl()}/personal (사번 메뉴)  ${fake.blogUrl()}/resources`);
  console.log(`task  ${fake.blogUrl()}/task  ${fake.blogUrl()}/task-end`);
}
