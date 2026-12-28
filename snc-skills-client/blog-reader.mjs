// Reads the knowledge blog and the task blog in the SNC work browser (the user's browser profile, logged in with the
// company SSO there, or into the task blog with the account from 설정): the posts of a board and the account id (사번)
// from the SSO host, and the learned ways (blog-recipes.mjs) of writing, deleting and messaging. Otherwise what goes onto a blog is written by Codex on the blog's own pages
// (knowledge-blog.mjs uploadRequest, task-board.mjs). Plain CDP over the browser's
// WebSocket (the app's main process has no Playwright).
import {readPost} from './knowledge-blog.mjs';

export class LoginNeeded extends Error {
  constructor(url) { super('블로그 로그인이 필요합니다. 설정 › 블로그 연결에 계정 ID·패스워드를 저장한 뒤 다시 누르세요.'); this.code = 'LOGIN'; this.url = url; }
}

async function connect(endpoint) {
  const version = await fetch(endpoint.replace(/\/$/u, '') + '/json/version', {signal: AbortSignal.timeout(5000)}).then(response => response.json());
  const socket = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, {once: true});
    socket.addEventListener('error', () => reject(new Error('작업 브라우저에 연결하지 못했습니다.')), {once: true});
  });
  let next = 0;
  const pending = new Map(), listeners = new Set();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const {resolve, reject} = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
    } else for (const listener of listeners) listener(message);
  });
  socket.addEventListener('close', () => { for (const {reject} of pending.values()) reject(new Error('작업 브라우저 연결이 끊겼습니다.')); pending.clear(); });
  return {
    send(method, params = {}, sessionId) {
      const id = ++next;
      socket.send(JSON.stringify({id, method, params, ...(sessionId ? {sessionId} : {})}));
      return new Promise((resolve, reject) => pending.set(id, {resolve, reject}));
    },
    once(method, sessionId, timeout) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { listeners.delete(listener); reject(new Error('블로그 화면이 열리지 않았습니다(시간 초과).')); }, timeout);
        const listener = message => {
          if (message.method === method && message.sessionId === sessionId) { clearTimeout(timer); listeners.delete(listener); resolve(message.params); }
        };
        listeners.add(listener);
      });
    },
    close() { try { socket.close(); } catch {} },
  };
}

async function newPage(browser, {background = true, timeout}) {
  const {targetId} = await browser.send('Target.createTarget', {url: 'about:blank', background});
  const {sessionId} = await browser.send('Target.attachToTarget', {targetId, flatten: true});
  await browser.send('Page.enable', {}, sessionId);
  const evaluate = async (fn, arg) => {
    const result = await browser.send('Runtime.evaluate', {expression: `(${fn})(${JSON.stringify(arg ?? null)})`, awaitPromise: true, returnByValue: true}, sessionId);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? '블로그 화면을 읽지 못했습니다.');
    return result.result?.value;
  };
  return {
    async goto(url) {
      const loaded = browser.once('Page.loadEventFired', sessionId, timeout);
      const result = await browser.send('Page.navigate', {url}, sessionId);
      if (result.errorText) { loaded.catch(() => {}); throw new Error(`블로그 주소를 열지 못했습니다: ${result.errorText}`); }
      await loaded;
    },
    evaluate,
    // A real key press in the focused field (Enter sends a login form whose button is not a plain submit button).
    async press(key) {
      const codes = {Enter: 13};
      const event = {key, code: key, windowsVirtualKeyCode: codes[key], nativeVirtualKeyCode: codes[key]};
      await browser.send('Input.dispatchKeyEvent', {type: 'keyDown', ...event, ...(key === 'Enter' ? {text: String.fromCharCode(13)} : {})}, sessionId);
      await browser.send('Input.dispatchKeyEvent', {type: 'keyUp', ...event}, sessionId);
    },
    // Text typed into the focused field as a person would (editors that ignore a set value take it).
    insertText: text => browser.send('Input.insertText', {text}, sessionId),
    sessionId,
    url: () => evaluate(() => location.href),
    close: () => browser.send('Target.closeTarget', {targetId}).catch(() => {}),
  };
}

// The element of a learned selector, in the page or in the iframe (same site) the recipe names.
const findIn = `(frame, selector) => { const doc = frame ? document.querySelector(frame)?.contentDocument : document; return doc?.querySelector(selector) ?? null; }`;
async function waitFor(page, frame, selector, name) {
  for (const end = Date.now() + 15000; Date.now() < end;) {
    const there = await page.evaluate(new Function('arg', `const find = ${findIn}; const element = find(arg.frame, arg.selector); return Boolean(element && element.getClientRects().length > 0);`), {frame: frame ?? '', selector}).catch(() => false);
    if (there) return;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw new Error(`${name}(${selector})을(를) 찾지 못했습니다.`);
}
async function click(page, frame, selector) {
  const done = await page.evaluate(new Function('arg', `const find = ${findIn}; const element = find(arg.frame, arg.selector); if (!element) return false; setTimeout(() => element.click(), 30); return true;`), {frame: frame ?? '', selector});
  if (!done) throw new Error(`단추(${selector})를 찾지 못했습니다.`);
  await new Promise(resolve => setTimeout(resolve, 120));
}
// A field filled with the text: an input or textarea typed into (all of it replaced); an editing area (contenteditable,
// or an editor's iframe body) given the text line by line.
async function fill(page, frame, selector, value) {
  const kind = await page.evaluate(new Function('arg', `const find = ${findIn}; const element = find(arg.frame, arg.selector);
    if (!element) return null;
    if (element instanceof element.ownerDocument.defaultView.HTMLInputElement || element instanceof element.ownerDocument.defaultView.HTMLTextAreaElement) {
      element.focus(); element.select(); return 'field';
    }
    const escape = line => line.replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[c]));
    element.focus();
    element.innerHTML = arg.value.split(String.fromCharCode(10)).map(line => '<div>' + (escape(line) || '<br>') + '</div>').join('');
    element.dispatchEvent(new Event('input', {bubbles: true}));
    return 'area';`), {frame: frame ?? '', selector, value});
  if (!kind) throw new Error(`입력 칸(${selector})을 찾지 못했습니다.`);
  if (kind === 'field') {
    await page.insertText(value);
    // Some fields drop typed text (a script resets them): the value is then set directly.
    await page.evaluate(new Function('arg', `const find = ${findIn}; const element = find(arg.frame, arg.selector);
      if (element.value !== arg.value) {
        const proto = Object.getPrototypeOf(element);
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, arg.value);
        element.dispatchEvent(new Event('input', {bubbles: true})); element.dispatchEvent(new Event('change', {bubbles: true}));
      }`), {frame: frame ?? '', selector, value});
  }
}

// Whether a text names this person: the 사번 (or name) as a word of its own, so K100 is not found in K1001.
export function saysPerson(text, who) {
  const word = String(who ?? '').trim().replace(/\s+/gu, ' ');
  if (!word) return false;
  const letter = /^[\x20-\x7e]+$/u.test(word) ? '[A-Za-z0-9]' : '[\\p{L}\\p{N}]';
  return new RegExp(`(?<!${letter}|${letter}[-_])${word.replace(/[\\^$.*+?()[\]{}|/-]/gu, '\\$&')}(?!${letter}|[-_]${letter})`, 'iu').test(String(text ?? ''));
}
// A room of several people ("개발팀 12명", "K1001 외 3명"), not one person.
export const isRoom = (text, who) => /\d+\s*명|단체|그룹\s*(?:채팅|대화)/u.test(String(text ?? '').replaceAll(String(who), ''));

// endpoint(): the CDP address of a running work browser (desktop.mjs starts one when none is open).
// A page address of a list: {page} is the page number, {board} the board's own address.
const pageAddress = (template, boardUrl, number) => new URL(template.replaceAll('{board}', boardUrl).replaceAll('{page}', String(number)), boardUrl).href;
// The posts of the list page shown now (in the page, or in its iframe): each one's address — its link, or made from
// the post number the list's script holds — and title; the next page (a link, or a button its script handles).
const listScript = new Function('arg', `
  let doc = document;
  if (arg.frame) { try { doc = document.querySelector(arg.frame)?.contentDocument ?? null; } catch { doc = null; } }
  // (The iframe of the read way not there: the read way does not fit this page.)
  if (!doc || !doc.body) return {items: [], ready: false, here: location.href, look: {frames: document.querySelectorAll('iframe').length, scriptLinks: 0, missingFrame: Boolean(arg.frame)}};
  let pattern = null;
  if (arg.idPattern) { try { pattern = new RegExp(arg.idPattern); } catch {} }
  // A link that leads somewhere (not "#", not the page itself, not a script).
  const real = href => /^https?:/i.test(href ?? '') && !href.endsWith('#') && href !== (doc.location?.href ?? location.href);
  const items = [...doc.querySelectorAll(arg.item)].map((element, index) => {
    const anchor = arg.link ? (element.matches(arg.link) ? element : element.querySelector(arg.link)) : element;
    const title = ((arg.title && element.querySelector(arg.title)?.textContent) || anchor?.textContent || '').replace(/\\s+/g, ' ').trim();
    let url = null;
    if (arg.postUrl && pattern) {
      for (const source of [anchor, element]) {
        if (!source) continue;
        const raw = arg.idFrom ? (source.getAttribute(arg.idFrom) ?? '') : [source.getAttribute('href'), source.getAttribute('onclick'), ...Object.values(source.dataset ?? {})].filter(Boolean).join(' ');
        const found = pattern.exec(raw);
        if (found) { url = new URL(arg.postUrl.replaceAll('{id}', encodeURIComponent(found[1] ?? found[0])), doc.location?.href ?? location.href).href; break; }
      }
    }
    if (!url && anchor && real(anchor.href)) url = anchor.href;
    return {url, title, index};
  });
  const next = arg.next ? doc.querySelector(arg.next) : null;
  const nextUrl = next && real(next.href) ? next.href : null;
  // What the page holds besides: iframes and script links (a list the selectors miss is likely built that way).
  const look = {frames: document.querySelectorAll('iframe').length,
    scriptLinks: doc.querySelectorAll('a[href^="javascript:" i], [onclick]').length};
  return {items, look, ready: true, here: doc.location?.href ?? location.href, next: nextUrl, nextClick: Boolean(next && !nextUrl && !next.disabled),
    signature: items.slice(0, 3).map(item => item.title + '|' + (item.url ?? '')).join('/') + '#' + items.length};
`);
// One list post clicked (its link, else the item), to open it.
const clickScript = new Function('arg', `
  let doc = document;
  if (arg.frame) { try { doc = document.querySelector(arg.frame)?.contentDocument ?? null; } catch { doc = null; } }
  const element = doc ? [...doc.querySelectorAll(arg.item)][arg.index] : null;
  if (!element) return false;
  const anchor = arg.link ? (element.matches(arg.link) ? element : element.querySelector(arg.link)) : null;
  setTimeout(() => (anchor ?? element).click(), 30);
  return true;
`);
// A post's title, body and date (in the page, or in its iframe). When the body selector misses the app's marker
// line ([SNC id=…]), the smallest part of the page (or of its same-site iframes) that holds the post with it is read.
const postScript = new Function('arg', `
  let doc = document;
  if (arg.postFrame) { try { doc = document.querySelector(arg.postFrame)?.contentDocument ?? document; } catch { doc = document; } }
  const text = element => (element?.innerText ?? element?.textContent ?? '');
  const marker = /\\[SNC\\s+id=/;
  let body = arg.postBody ? text(doc.querySelector(arg.postBody)) : '';
  if (!marker.test(body)) {
    const docs = [doc, document];
    for (const frame of document.querySelectorAll('iframe')) { try { if (frame.contentDocument?.body) docs.push(frame.contentDocument); } catch {} }
    for (const each of docs) {
      const walker = each.createTreeWalker(each.body ?? each, NodeFilter.SHOW_TEXT);
      let node = null;
      while (walker.nextNode()) if (marker.test(walker.currentNode.nodeValue ?? '')) { node = walker.currentNode; break; }
      if (!node) continue;
      // Up from the marker line to the first part that holds more than that line: the post's body.
      let element = node.parentElement;
      const line = (node.nodeValue ?? '').trim().length;
      while (element.parentElement && element.parentElement !== each.body && text(element).trim().length <= line + 1) element = element.parentElement;
      body = text(element);
      break;
    }
  }
  const title = arg.postTitle ? text(doc.querySelector(arg.postTitle)).trim() : '';
  const dated = arg.postDate ? doc.querySelector(arg.postDate) : null;
  return {title, body, date: dated?.getAttribute('datetime') ?? (text(dated).trim() || null)};
`);

export function createBlogReader({endpoint, pages = 4, timeout = 20000}) {
  async function withBrowser(work) {
    const browser = await connect(await endpoint());
    try { return await work(browser); }
    finally { browser.close(); } // only the connection; the work browser stays open
  }
  // A page of the blog: the same host it was asked on (a login page elsewhere means the session ran out).
  async function open(page, url) {
    await page.goto(url);
    const now = await page.url();
    if (new URL(now).host !== new URL(url).host) throw new LoginNeeded(now);
  }
  return {
    // The company login: a blog that is not logged in sends the browser to the SSO login page (another host). There the
    // account and password from 설정 are typed and sent — on one page, or the ID first and the password on the next —
    // until the browser is back on the blog. The work browser keeps the session for reading and for Codex.
    async signIn({url, account, password}) {
      return withBrowser(async browser => {
        const page = await newPage(browser, {timeout});
        const host = new URL(url).host;
        // What the page shows: a password field, an ID field alone (the first step of some SSO pages), or neither.
        const look = () => page.evaluate(() => {
          const visible = element => element.getClientRects().length > 0 && !element.disabled && !element.readOnly;
          const textual = element => !['hidden', 'password', 'submit', 'button', 'checkbox', 'radio', 'image', 'reset', 'file', 'range', 'color'].includes(element.type);
          return {here: location.href, password: [...document.querySelectorAll('input[type=password]')].some(visible),
            id: [...document.querySelectorAll('input')].some(element => visible(element) && textual(element))};
        }).catch(() => ({here: null, password: false, id: false}));
        const fill = (secret) => page.evaluate(({account, password, secret}) => {
          const visible = element => element.getClientRects().length > 0 && !element.disabled && !element.readOnly;
          const textual = element => !['hidden', 'password', 'submit', 'button', 'checkbox', 'radio', 'image', 'reset', 'file', 'range', 'color'].includes(element.type);
          const box = secret ? [...document.querySelectorAll('input[type=password]')].find(visible) : null;
          const scope = (box ?? [...document.querySelectorAll('input')].find(element => visible(element) && textual(element)))?.form ?? document;
          const fields = [...scope.querySelectorAll('input')].filter(element => visible(element) && textual(element));
          const user = box ? fields.filter(element => element.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1) : fields[0];
          const set = (element, value) => {
            element.focus();
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, value);
            element.dispatchEvent(new Event('input', {bubbles: true}));
            element.dispatchEvent(new Event('change', {bubbles: true}));
          };
          if (user) set(user, account);
          if (box) set(box, password);
          // The send button: a submit button of the form, else a visible button (or link styled as one) that says
          // 로그인·확인·다음 near the fields. None: the caller presses Enter in the field, as a person would.
          const target = box ?? user;
          const shown = element => element.getClientRects().length > 0 && !element.disabled;
          const label = element => (element.textContent || element.value || element.getAttribute('aria-label') || element.title || '').trim();
          const submit = [...scope.querySelectorAll('button[type=submit], input[type=submit], input[type=image], button:not([type])')].find(shown) ??
            [...document.querySelectorAll('button, input[type=button], input[type=submit], [role=button], a')].find(element => shown(element) &&
              /^(?:로그인|로 그 인|login|log in|sign in|signin|확인|다음|next|continue)$/iu.test(label(element)));
          // Sent a moment later, so this call returns before the page goes away.
          if (submit) { setTimeout(() => submit.click(), 50); return 'clicked'; }
          target?.focus();
          return 'enter';
        }, {account, password, secret}).then(async how => {
          if (how === 'enter') await page.press('Enter');
        });
        // After sending: wait (up to 8 s) for the page to leave the form it was on.
        const moved = async from => {
          for (const end = Date.now() + 8000; Date.now() < end;) {
            await new Promise(resolve => setTimeout(resolve, 300));
            const now = await look();
            if (now.here && now.here !== from) return;
          }
        };
        const failed = () => Object.assign(new Error('블로그에 로그인하지 못했습니다. 설정 › 블로그 연결의 계정 ID·패스워드를 확인하세요.'), {code: 'LOGIN'});
        try {
          await page.goto(url);
          let sent = 0, idSent = false, settled = 0;
          for (const end = Date.now() + timeout * 2; Date.now() < end;) {
            const seen = await look();
            const onBlog = seen.here && new URL(seen.here).host === host;
            if (onBlog && !seen.password) {
              // Back on the blog with no login form (a page may still move on to the SSO right after loading).
              if (++settled >= (sent || idSent ? 1 : 2)) return {signedIn: true, already: !sent && !idSent};
            } else if (seen.password) {
              settled = 0;
              if (sent >= 2) throw failed(); // the login page again after sending twice: the account or password is wrong
              await fill(true); sent++;
              await moved(seen.here);
              continue;
            } else if (!onBlog && seen.id && !idSent) {
              settled = 0;
              await fill(false); idSent = true;
              await moved(seen.here);
              continue;
            } else settled = 0;
            await new Promise(resolve => setTimeout(resolve, 300));
          }
          throw failed();
        } finally { await page.close(); }
      });
    },
    // The address of a board the blog shows as a menu named `name` (the personal board: a menu per 사번), found on the
    // page at `url`: a link whose text is the name, else one whose text has it as a word. Null when there is none.
    async menuLink({url, name}) {
      return withBrowser(async browser => {
        const page = await newPage(browser, {timeout});
        try {
          await open(page, url);
          for (let tries = 0; tries < 3; tries++) {
            const found = await page.evaluate(name => {
              const plain = text => (text ?? '').replace(/\s+/gu, ' ').trim();
              const links = [...document.querySelectorAll('a[href]')].filter(link => /^https?:/u.test(link.href));
              const exact = links.find(link => plain(link.textContent) === name || plain(link.getAttribute('title')) === name);
              return (exact ?? links.find(link => plain(link.textContent).split(/[\s()[\]·|/:,-]+/u).includes(name)))?.href ?? null;
            }, name);
            if (found) return found;
            await new Promise(resolve => setTimeout(resolve, 1000)); // a menu drawn after the page loads
          }
          return null;
        } finally { await page.close(); }
      });
    },
    // ── Doing things the learned way (blog-recipes.mjs): a post written or edited, a post deleted, a message sent. ──
    // write: the write (or, with postUrl, the edit) page per the recipe, the title and body put in, sent. Returns the
    // page it ends on and whether the marker line shows there (else the caller finds the post on the board).
    async write({boardUrl, postUrl = null, recipe, title, body, marker}) {
      const way = postUrl ? recipe.edit : recipe.write;
      if (!way) throw new Error('학습한 수정 방법이 없습니다.');
      return withBrowser(async browser => {
        const page = await newPage(browser, {timeout});
        try {
          const start = way.open ? new URL(way.open.replaceAll('{board}', boardUrl).replaceAll('{post}', postUrl ?? ''), postUrl ?? boardUrl).href : postUrl ?? boardUrl;
          await open(page, start);
          if (way.button && !way.open) { await waitFor(page, null, way.button, '글쓰기 단추'); await click(page, null, way.button); }
          await waitFor(page, null, way.title, '제목 칸');
          await fill(page, null, way.title, title);
          await waitFor(page, way.frame, way.body, '본문 칸');
          await fill(page, way.frame, way.body, body);
          const before = await page.url();
          await click(page, null, way.submit);
          let here = before, shown = false, sent = false;
          for (const end = Date.now() + timeout; Date.now() < end;) {
            await new Promise(resolve => setTimeout(resolve, 400));
            here = await page.url().catch(() => here);
            if (here !== before) {
              if (!await page.evaluate(() => document.readyState === 'complete').catch(() => false)) continue;
              // (Spaces left out: the blog may show the marker's spaces as non-breaking ones.)
              shown = await page.evaluate(line => (document.body?.innerText ?? '').replace(/\s+/gu, '').includes(line.replace(/\s+/gu, '')), marker).catch(() => false);
              sent = true;
              break;
            }
            // The same address: sent once the write form is gone (a page that posts without leaving). The marker on
            // this page is the editor's own text, not the post — it says nothing, and this is not the post's address.
            if (!await page.evaluate(selector => Boolean(document.querySelector(selector)), way.title).catch(() => true)) { sent = true; break; }
          }
          if (!sent) throw new Error('등록 단추를 눌렀지만 화면이 그대로입니다.');
          return {url: shown ? here : null, shown};
        } finally { await page.close(); }
      });
    },
    // remove: a post deleted with its delete button (a browser confirm box is accepted; a page's own confirm button pressed).
    // expect: a text the post must show (e.g. its [SNC id=…] line), or it is not deleted — the address may now hold
    // another post.
    async remove({postUrl, recipe, expect = null}) {
      const way = recipe.delete;
      if (!way) throw new Error('학습한 삭제 방법이 없습니다.');
      return withBrowser(async browser => {
        const page = await newPage(browser, {timeout});
        try {
          await open(page, postUrl);
          // Whether the page (its iframes too) shows the text the post must have.
          const shows = () => page.evaluate(new Function('line', `const texts = [document.body?.innerText ?? ''];
            for (const frame of document.querySelectorAll('iframe')) { try { texts.push(frame.contentDocument?.body?.innerText ?? ''); } catch {} }
            return texts.join(' ').replace(/\\s+/g, '').includes(line.replace(/\\s+/g, ''));`), expect).catch(() => false);
          if (expect) {
            let there = false;
            for (const end = Date.now() + 5000; !there && Date.now() < end; await new Promise(resolve => setTimeout(resolve, 250))) there = await shows();
            if (!there) throw new Error(`지울 글이 맞는지 확인하지 못했습니다(${expect} 없음).`);
          }
          await waitFor(page, null, way.button, '삭제 단추');
          const dialog = browser.once('Page.javascriptDialogOpening', page.sessionId, timeout)
            .then(() => browser.send('Page.handleJavaScriptDialog', {accept: true}, page.sessionId)).catch(() => {});
          await click(page, null, way.button);
          if (way.confirm) { await waitFor(page, null, way.confirm, '삭제 확인 단추'); await click(page, null, way.confirm); }
          for (const end = Date.now() + timeout; Date.now() < end;) {
            await new Promise(resolve => setTimeout(resolve, 400));
            if (await page.url().catch(() => postUrl) !== postUrl) break;
          }
          void dialog;
          // Deleted only when the address no longer shows that post (a button that did nothing is not a deletion).
          if (expect) {
            await page.goto(postUrl).catch(() => {});
            await new Promise(resolve => setTimeout(resolve, 1200));
            if (await shows()) throw new Error('삭제 단추를 눌렀지만 글이 그대로 있습니다.');
          }
          return {removed: true};
        } finally { await page.close(); }
      });
    },
    // message: a personal DM. The person is found by 사번 (exactly that one), the 1:1 chat with them is opened, and the
    // message is typed only once the chat's own heading shows that person — a messenger opens with the last chat, so
    // an input field alone does not say whose it is.
    async message({url, recipe, to, text}) {
      return withBrowser(async browser => {
        const page = await newPage(browser, {timeout});
        const pause = () => new Promise(resolve => setTimeout(resolve, 400));
        // The people the search shows: each innermost element of the result selector, with its name.
        const people = () => page.evaluate(({result, name}) => [...document.querySelectorAll(result)].map((element, index) => ({
          index, shown: element.getClientRects().length > 0 && !element.querySelector(result),
          text: (element.innerText ?? element.textContent ?? '').replace(/\s+/gu, ' ').trim(),
          name: name ? (element.querySelector(name)?.textContent ?? '').replace(/\s+/gu, ' ').trim() : '',
        })).filter(person => person.shown), {result: recipe.result, name: recipe.name ?? ''})
          .then(list => list.filter(person => saysPerson(person.text, to) && !isRoom(person.text, to))).catch(() => []);
        // The chat open now: whose it is, how often the message is in it, what is left in its input field.
        const chat = () => page.evaluate(({frame, who, input, text}) => {
          const inside = frame ? document.querySelector(frame)?.contentDocument : null;
          const flat = value => String(value ?? '').replace(/\s+/gu, ' ').trim();
          const heading = [inside, document].map(doc => [...(doc?.querySelectorAll(who) ?? [])].find(element => element.getClientRects().length > 0)).find(Boolean);
          const doc = inside ?? document, box = doc.querySelector(input);
          return {who: flat(heading?.innerText ?? heading?.textContent), left: flat(box ? 'value' in box ? box.value : box.textContent : ''),
            times: flat(doc.body?.innerText).split(flat(text)).length - 1};
        }, {frame: recipe.frame ?? '', who: recipe.who, input: recipe.input, text}).catch(() => null);
        try {
          await open(page, recipe.open ? new URL(recipe.open, url).href : url);
          await waitFor(page, null, recipe.search, '메신저 검색 칸');
          await fill(page, null, recipe.search, to);
          if (recipe.searchButton) await click(page, null, recipe.searchButton); else await page.press('Enter');
          // Taken once the list stays the same (results come in one by one as they are found).
          let found = [], before = null;
          for (const end = Date.now() + timeout; Date.now() < end;) {
            await pause();
            found = await people();
            const now = JSON.stringify(found);
            if (found.length && now === before) break;
            before = now;
          }
          if (!found.length) throw new Error(`메신저에서 ${to}을(를) 찾지 못했습니다.`);
          if (found.length > 1) throw new Error(`메신저에서 ${to}에 맞는 사람이 여럿입니다: ${found.slice(0, 5).map(person => person.text.slice(0, 80)).join(' / ')}`);
          const [person] = found;
          await page.evaluate(({result, index}) => document.querySelectorAll(result)[index].click(), {result: recipe.result, index: person.index});
          if (recipe.dm) {
            await waitFor(page, null, recipe.dm, '1:1 대화 단추');
            await click(page, null, recipe.dm);
          }
          const theirs = heading => !isRoom(heading, to) && (saysPerson(heading, to) || Boolean(person.name) && saysPerson(heading, person.name));
          let now = null;
          for (const end = Date.now() + timeout; Date.now() < end && !theirs(now?.who ?? '');) { await pause(); now = await chat(); }
          if (!theirs(now?.who ?? '')) throw new Error(`${to}와(과)의 1:1 대화인지 확인하지 못해 보내지 않았습니다(대화창 상대: ${now?.who.slice(0, 80) || '안 보임'}).`);
          await waitFor(page, recipe.frame, recipe.input, '메시지 입력 칸');
          await fill(page, recipe.frame, recipe.input, text);
          now = await chat();
          if (!theirs(now?.who ?? '')) throw new Error(`대화창 상대가 ${to}에서 바뀌어 보내지 않았습니다.`);
          const times = now.times - (now.left ? 1 : 0); // an editing area's own text counts as shown
          if (recipe.send) await click(page, recipe.frame, recipe.send); else await page.press('Enter');
          // Sent: the message shows in the chat once more than before, and the input is empty again.
          for (const end = Date.now() + 8000; Date.now() < end;) {
            await pause();
            const after = await chat();
            if (after && !after.left && after.times > Math.max(0, times)) return {sent: true, to, who: after.who};
          }
          throw new Error(`메시지를 보냈는지 확인하지 못했습니다. 이미 갔을 수 있으니 ${to}와(과)의 대화에서 먼저 확인하고, 없을 때만 다시 보내세요.`);
        } finally { await page.close(); }
      });
    },
    // Every post of a board: the list pages (following "next"), then each post's title, body and date.
    // Every post of a board, read the way this blog is learned (layout, see knowledge-blog.mjs layoutKeys):
    // - the list in the page or in an iframe (frame); its pages by a "next" link, a "next" button the page's script
    //   handles (clicked, the list waited for), or a page address (listUrl with {page});
    // - a post's address from its link, or made from the post number the list's script holds (idFrom/idPattern →
    //   postUrl with {id}, e.g. javascript:goView('123')); a post with neither is opened by clicking it on its page;
    // - the post's title, body and date in the page or in an iframe (postFrame). A body selector that misses the
    //   app's marker line: the smallest part of the page that holds it is read instead.
    posts: (boardUrl, layout, onProgress = () => {}) => withBrowser(browser => gather(browser, {boardUrl, layout, onProgress})),
    // The posts the board's search finds for these words (the first pages of results): searchUrl with {query}, or the
    // search box and button on the board's page. Read like the list.
    search: (boardUrl, layout, query, onProgress = () => {}) => withBrowser(browser => gather(browser, {boardUrl, layout, onProgress, query: String(query), most: 3})),
    // One post at its address (the address the app wrote down when it was posted); null when it is not there.
    async read(url, layout) {
      return withBrowser(async browser => {
        const page = await newPage(browser, {timeout});
        try {
          await page.goto(url);
          const read = await readPage(page, layout, 8000);
          return read.body ? readPost({url, title: read.title, body: read.body, date: read.date}) : null;
        } finally { await page.close(); }
      });
    },
  };
  // A post's title, body and date once its body shows (a slow blog fills it after the page loaded).
  async function readPage(reader, layout, wait = 5000) {
    let read = null;
    for (const end = Date.now() + wait; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 250))) {
      read = await reader.evaluate(postScript, layout).catch(() => null);
      if (read?.body) break;
    }
    return read ?? {title: '', body: '', date: null};
  }
  async function gather(browser, {boardUrl, layout, onProgress, query = null, most = 200}) {
    const page = await newPage(browser, {timeout});
    const links = [];
    let look = null;
    const add = entry => { if (!links.some(known => (entry.url ? known.url === entry.url : known.page === entry.page && known.index === entry.index))) links.push(entry); };
    const list = on => on.evaluate(listScript, layout).catch(() => ({items: [], ready: false}));
    // The list once it shows (an iframe or a script may fill it after the page loaded): up to 5 s.
    const settled = async (on, before = null) => {
      let found = await list(on);
      for (const end = Date.now() + 5000; (!found.ready || !found.items.length || (before && found.signature === before)) && Date.now() < end;) {
        await new Promise(resolve => setTimeout(resolve, 250)); found = await list(on);
      }
      return found;
    };
    // The first page: the board, or the search's results (by address, or typed in the board's search box).
    async function first(on) {
      if (query === null) return open(on, boardUrl);
      if (layout.searchUrl) return open(on, new URL(layout.searchUrl.replaceAll('{board}', boardUrl).replaceAll('{query}', encodeURIComponent(query)), boardUrl).href);
      await open(on, boardUrl);
      const frame = layout.frame || null;
      await waitFor(on, frame, layout.searchInput, '검색 칸');
      const before = (await settled(on)).signature;
      await fill(on, frame, layout.searchInput, query);
      if (layout.searchButton) await click(on, frame, layout.searchButton);
      else await on.press('Enter');
      await new Promise(resolve => setTimeout(resolve, 300));
      await settled(on, before);
    }
    const byAddress = layout.listUrl && query === null;
    // How far the list was read: its pages, and whether it stopped at the most it reads (there may be more).
    let listPages = 0, capped = false;
    try {
      if (byAddress) {
        for (let number = 1; number <= most; number++) {
          await open(page, pageAddress(layout.listUrl, boardUrl, number));
          const found = await settled(page);
          look ??= found.look ?? null;
          const before = links.length;
          for (const item of found.items) add({...item, page: number});
          if (links.length === before) break;
          listPages = number; capped = number === most;
        }
      } else {
        await first(page);
        for (let number = 1; number <= most; number++) {
          const found = await settled(page);
          look ??= found.look ?? null;
          for (const item of found.items) add({...item, page: number});
          listPages = number;
          if (number === most) { capped = Boolean(found.next && found.next !== found.here) || Boolean(found.nextClick); break; }
          if (found.next && found.next !== found.here) { await open(page, found.next); continue; }
          if (!found.nextClick) break;
          // A "next" the page's script handles: clicked, then the list waited for until it shows other posts.
          await click(page, layout.frame || null, layout.next);
          let moved = false;
          for (const end = Date.now() + 10000; Date.now() < end && !moved;) {
            await new Promise(resolve => setTimeout(resolve, 300));
            const now = await list(page);
            moved = now.ready && now.items.length > 0 && now.signature !== found.signature;
          }
          if (!moved) break;
        }
      }
    } finally { await page.close(); }
    const out = new Array(links.length);
    let cursor = 0, done = 0;
    async function worker() {
      const reader = await newPage(browser, {timeout});
      try {
        while (cursor < links.length) {
          const index = cursor++;
          const link = links[index];
          let url = link.url;
          if (url) await open(reader, url);
          else {
            // Opened by clicking it on its list page (pages before it reached the same way as the list was read).
            if (byAddress) await open(reader, pageAddress(layout.listUrl, boardUrl, link.page));
            else {
              await first(reader);
              for (let number = 1; number < link.page; number++) { await click(reader, layout.frame || null, layout.next); await new Promise(resolve => setTimeout(resolve, 800)); }
            }
            const opened = await reader.evaluate(clickScript, {...layout, index: link.index}).catch(() => false);
            if (!opened) { out[index] = readPost({url: null, title: link.title, body: '', date: null}); onProgress(++done, links.length); continue; }
            await new Promise(resolve => setTimeout(resolve, 1200));
            url = await reader.url().catch(() => null);
          }
          const read = await readPage(reader, layout);
          out[index] = readPost({url, title: read.title || link.title, body: read.body, date: read.date});
          onProgress(++done, links.length);
        }
      } finally { await reader.close(); }
    }
    // Posts opened by clicking go one after another (each needs its list page); the others in parallel.
    const parallel = links.every(link => link.url) ? Math.min(pages, links.length) : Math.min(1, links.length);
    await Promise.all(Array.from({length: parallel}, worker));
    // A post whose body did not show (a slow page, a busy blog): read once more, alone and waited for longer — a post
    // not read would count as not there, and be posted again.
    const again = out.map((post, index) => ({post, index})).filter(({post}) => post?.url && !post.content);
    if (again.length) {
      const reader = await newPage(browser, {timeout});
      try {
        for (const {post, index} of again) {
          await open(reader, post.url).catch(() => {});
          const read = await readPage(reader, layout, 10000);
          if (read.body) out[index] = readPost({url: post.url, title: read.title || post.title, body: read.body, date: read.date});
        }
      } finally { await reader.close(); }
    }
    // (The first list page's iframes and script links go along: read nothing from such a page, the read way is wrong.)
    return Object.assign(out, {look, pages: listPages, capped});
  }
}
