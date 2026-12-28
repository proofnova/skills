// 블로그 작업 (명령 프롬프트): the 지식 블로그 jobs the app runs — comparing with the blog, taking what is new on it,
// posting what it lacks (the learned way), waiting for Codex — shown live at the top of 명령 프롬프트, where Codex's own
// part of the work (learning the blog's pages, posting the first post) shows as its session right below. It runs the
// jobs one after another and hands Codex what is left, whichever screen is open.
const boardNames = {common: '지식 지도', personal: '개별 지식 지도', resources: '리소스 지도', task: 'task', 'task-end': 'task-end'};
const actionNames = {compare: '블로그와 비교', pull: '블로그에서 받기', prepare: '블로그에 올리기', sync: '비교·받기·올리기', learn: '블로그 화면 익히기 (Codex)'};

function el(document, tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

// handOff(request, url, {stay}): Codex gets the request in 명령 프롬프트 (a new session, the blog shown in its browser);
// stay: the app went on by itself (no press just now), so the screen is not changed — it waits for 명령 프롬프트.
// show(): 명령 프롬프트 opened, so the work is seen.
// changed(): the element was drawn again (명령 프롬프트 keeps it in view at the end of the conversation).
export function createBlogProgress({document, api, handOff, show, changed = () => {}}) {
  const call = (action, input = {}) => api('/api/knowledge-blog/' + action, {method: 'POST', body: JSON.stringify(input), headers: {'X-SNC-Background': '1'}});
  const element = el(document, 'section', null, 'blog-progress');
  element.hidden = true;
  element.setAttribute('aria-live', 'polite');
  let state = null, timer = null, queue = [], current = null, entries = [], learnedOnce = false, reveal = false;
  const now = () => new Date().toLocaleTimeString('ko-KR', {hour: '2-digit', minute: '2-digit', second: '2-digit'});

  function paint() {
    const running = state?.job?.running ? state.job : null;
    const waiting = state?.waitingRecipe, learning = state?.learning?.knowledge;
    element.hidden = !entries.length && !running && !waiting && !learning;
    if (element.hidden) { changed(); return; }
    const head = el(document, 'header', null, 'blog-progress-head');
    head.append(el(document, 'strong', '지식 블로그 작업'), el(document, 'span', running ? '진행 중' : queue.length ? `대기 ${queue.length}` : '대기 없음', running ? 'status-pill in_progress' : 'status-pill done'));
    const close = el(document, 'button', '×', 'blog-progress-close');
    close.type = 'button'; close.title = '지난 기록 지우기';
    close.addEventListener('click', () => { entries = []; paint(); });
    head.append(close);
    const list = el(document, 'ol', null, 'blog-progress-list');
    for (const entry of entries.slice(-12)) {
      const item = el(document, 'li', null, `blog-progress-item ${entry.status}`);
      item.append(el(document, 'span', entry.at, 'blog-progress-time'), el(document, 'b', `${boardNames[entry.board] ?? entry.board} · ${actionNames[entry.action] ?? entry.action}`));
      if (entry === current && running) {
        const bar = el(document, 'div', null, 'blog-progress-bar');
        const fill = el(document, 'span');
        fill.style.width = running.total ? `${Math.round(running.done / running.total * 100)}%` : '8%';
        bar.append(fill);
        item.append(el(document, 'span', `${running.step}${running.total ? ` · ${running.done}/${running.total}` : ''}`, 'blog-progress-step'), bar);
      } else if (entry.text) item.append(el(document, 'span', entry.text, 'blog-progress-step'));
      list.append(item);
    }
    const parts = [head, list];
    if (learning) parts.push(el(document, 'p', `Codex가 블로그 화면을 익히는 중입니다(Codex 세션). 익히면 앱이 바로 이어서 비교·받기·올리기를 합니다.`, 'blog-progress-note'));
    if (waiting) parts.push(el(document, 'p', `Codex가 첫 글을 올리며 글쓰기 방법을 익히는 중입니다(Codex 세션). 익히면 앱이 나머지 ${waiting.count - 1}개를 바로 올립니다.`, 'blog-progress-note'));
    element.replaceChildren(...parts);
    changed({reveal});
    reveal = false;
  }
  // What a finished job did, in a line; and what Codex gets.
  function finished(entry) {
    const last = state?.last?.[entry.board];
    const job = state?.job;
    if (job?.error) {
      entry.status = 'failed';
      entry.text = job.error;
      // The blog's pages not known (or changed): Codex learns them (one board is enough, once per run of jobs).
      if (job.code === 'LAYOUT' && !learnedOnce && !entry.quiet) { learnedOnce = true; queue = [{board: entry.board, action: 'learn'}]; }
      return;
    }
    entry.status = 'done';
    if (entry.action === 'learn') {
      entry.text = 'Codex에 맡겼습니다: 블로그 화면 규격 익히기' + (last?.loginError ? ` (자동 로그인 안 됨: ${last.loginError} — 아래 브라우저 작업 화면에서 로그인하세요)` : '');
      if (last?.learn) handOff(last.learn.request, last.url, {stay: entry.later, browserKey: 'blog-' + entry.board,
        summary: `${boardNames[entry.board]} 블로그 화면 익히기\n게시판(${last.url})의 글 목록과 글 화면을 보고, 앱이 글을 읽을 수 있게 화면 규격(CSS 선택자)을 정리해 주세요. 글은 쓰거나 고치지 않습니다.`});
      return;
    }
    const counts = last?.counts ?? {};
    // (The numbers are as things are after the job: what it posted and took counts as 같음.)
    const parts = [last?.read ? `앱 문서 ${last.read.local} · 읽은 글 ${last.read.listed}` : '', `같음 ${counts.same ?? 0}`].filter(Boolean);
    const found = [last?.found?.byAddress ? `기록한 주소 ${last.found.byAddress}` : '', last?.found?.bySearch ? `검색 ${last.found.bySearch}` : ''].filter(Boolean);
    // (Found though the list did not show them — they are among the counts, not more on top.)
    if (found.length) parts.push(`그중 목록 밖에서 찾음: ${found.join(', ')}`);
    if (counts.held) parts.push(`확인 필요 ${counts.held} — 글이 있는 것으로 보여 다시 올리지 않음`);
    if (last?.read?.capped) parts.push('목록 일부만 읽음');
    // The same post put there more than once: one stays, the copies are deleted when the app writes to the blog.
    if (last?.removed) parts.push(`중복 삭제 ${last.removed}(학습한 방법)`);
    if (last?.copies?.count) parts.push(`중복 ${last.copies.count} — Codex가 삭제`);
    else if (last?.counts?.copies && !['prepare', 'sync'].includes(entry.action)) parts.push(`중복 ${last.counts.copies} — 블로그에 올리기 때 1개만 남기고 삭제`);
    if (counts.download) parts.push(`블로그에만 있음 ${counts.download}`);
    if (counts.toApp) parts.push(`블로그가 최신 ${counts.toApp}`);
    if (!['prepare', 'sync'].includes(entry.action) && (counts.upload || counts.toBlog)) parts.push(`블로그에 올릴 글 ${(counts.upload ?? 0) + (counts.toBlog ?? 0)}`);
    if (last?.taken) parts.push(`받음 ${last.taken}`);
    if (last?.posted) parts.push(`올림 ${last.posted}(학습한 방법)`);
    if (last?.upload?.count) parts.push(last.upload.learnFirst ? `올릴 글 ${last.upload.count} — Codex가 첫 글로 방법을 익히고 앱이 나머지` : `올릴 글 ${last.upload.count} — Codex에 맡김`);
    else if (['prepare', 'sync'].includes(entry.action)) parts.push('블로그에 없는 글 없음');
    if (last?.recipeError) parts.push(`앱이 멈춘 곳: ${last.recipeError}`);
    entry.text = parts.join(' · ');
    if (['prepare', 'sync'].includes(entry.action) && last?.copies?.count && !last.copies.inUpload)
      handOff(last.copies.request, last.url, {stay: entry.later, browserKey: 'blog-' + entry.board,
        summary: `${boardNames[entry.board]} 블로그 중복 글 ${last.copies.count}개 삭제\n같은 글이 두 번 이상 올라가 있어, 글마다 1개만 남기고 나머지를 삭제해 주세요.`});
    if (['prepare', 'sync'].includes(entry.action) && last?.upload?.count) {
      const name = boardNames[entry.board], count = last.upload.count;
      handOff(last.upload.request, last.url, {stay: entry.later, browserKey: 'blog-' + entry.board, summary: last.upload.learnFirst
        ? `${name} 블로그에 글 올리기 (${count}개 중 첫 글)\n첫 글 1개를 블로그(${last.url})에 올리고, 그때 쓴 글쓰기 방법을 저장해 주세요. 나머지 ${count - 1}개는 앱이 그 방법으로 바로 올립니다.`
        : `${name} 블로그에 글 ${count}개 올리기\n블로그(${last.url})에 없는 글 ${count}개를 올려 주세요.`});
    }
  }
  async function tick() {
    clearTimeout(timer);
    // Waiting for Codex (the pages, or the way to write): the job the app then starts by itself is followed here.
    const expecting = Boolean(state?.waitingRecipe || state?.learning?.knowledge);
    const watched = state?.waitingRecipe?.board ?? state?.learning?.knowledge, seenAt = watched && state.last?.[watched]?.at;
    try { state = await call('state'); } catch { timer = setTimeout(tick, 3000); return; }
    const running = state.job?.running ? state.job : null;
    // Started and already finished between two looks: shown and handed on all the same.
    if (expecting && !running && !current && !state.waitingRecipe && !state.learning?.knowledge && watched && state.last?.[watched]?.at !== seenAt) {
      const entry = {board: watched, action: state.last[watched].learn ? 'learn' : 'sync', at: now(), status: 'running', later: true};
      entries.push(entry);
      finished(entry);
    }
    if (running && !current && expecting && ['common', 'personal', 'resources'].includes(running.board)) {
      current = {board: running.board, action: running.action, at: now(), status: 'running', later: true};
      entries.push(current);
    }
    if (!running && current) { finished(current); current = null; }
    if (!running && !current && queue.length) {
      const next = queue.shift();
      try {
        const {quiet, ...job} = next;
        const started = await call('start', job);
        if (started?.job?.running) { state = started; current = {...next, at: now(), status: 'running'}; entries.push(current); if (!quiet) show(); }
      } catch (error) { entries.push({...next, at: now(), status: 'failed', text: error.message}); }
    }
    paint();
    const busy = current || queue.length;
    timer = setTimeout(tick, busy ? 700 : state.waitingRecipe || state.learning?.knowledge ? 1000 : 10000);
  }
  return {
    element,
    // Jobs to run one after another (a press, or the boards synced on opening 지식 뱅크); 명령 프롬프트 opens to show them.
    // quiet: run without opening 명령 프롬프트 or asking Codex (opening 지식 뱅크: compare and take only).
    run(jobs, {quiet = false} = {}) {
      if (!jobs.length) return;
      if (!quiet) learnedOnce = false;
      for (const job of jobs) if (!queue.some(item => item.board === job.board && item.action === job.action)) queue.push({...job, ...(quiet ? {quiet} : {})});
      if (!quiet) { show(); reveal = true; }
      void tick();
    },
    start() { void tick(); },
  };
}
