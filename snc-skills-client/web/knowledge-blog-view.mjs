// 지식 블로그 panel of 지식 뱅크: the company account (its ID is the 사번) and per board: compare, take what is new on the blog, and have
// Codex post what the blog lacks (knowledge-blog.mjs). On opening, each board is compared and synced once per app run;
// posting goes to Codex in 명령 프롬프트. The addresses, accounts and layouts of every blog (the knowledge blog and the
// task blog of 대시보드) are set in one place: 설정 › 블로그 연결 (mountBlogSettings).
const boardNames = {common: '지식 지도', personal: '개별 지식 지도', resources: '리소스 지도', task: 'task', 'task-end': 'task-end'};
const countNames = [['same', '같음'], ['upload', '블로그에 없음'], ['download', '블로그에만 있음'], ['toBlog', '앱이 최신'], ['toApp', '블로그가 최신'], ['copies', '중복'], ['held', '확인 필요']];
const layoutFields = [['item', '목록의 글 하나'], ['link', '글 링크'], ['title', '목록의 제목'], ['next', '다음 페이지 링크'],
  ['postTitle', '글 화면 제목'], ['postBody', '글 화면 본문'], ['postDate', '글 화면 날짜'],
  // The blog's own read way (조회 방법), when its pages are not plain links (Codex fills them in as it learns).
  ['frame', '목록 iframe'], ['listUrl', '목록 페이지 주소 규칙 ({page})'], ['idFrom', '글 번호가 든 속성'], ['idPattern', '글 번호 정규식'],
  ['postUrl', '글 주소 규칙 ({id})'], ['postFrame', '글 화면 iframe'],
  // The board's search: the app looks a post up before posting it and finds copies posted twice.
  ['searchUrl', '검색 결과 주소 규칙 ({query})'], ['searchInput', '검색 칸'], ['searchButton', '검색 단추']];

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

// The company account the app logs in with (its ID is the 사번: the personal board is the blog's menu of that name).
function accountPill(state) {
  const line = el('div', null, 'knowledge-blog-account');
  const login = state.settings.login;
  line.append(el('span', login.account && login.hasPassword ? `계정 ${login.account}` : '계정 ID·패스워드 없음', login.account && login.hasPassword ? 'status-pill done' : 'status-pill blocked'));
  return line;
}

// 설정 › 블로그 연결: every blog the app keeps things on, in one form.
//   지식 블로그 — 지식 지도·개별 지식 지도(사번 메뉴가 있는 화면)·리소스 지도 addresses (지식 뱅크 opens once all three are set)
//   task 블로그 — task·task-end addresses (대시보드 opens once both are set) and the messenger Codex notifies people on
//   회사 계정   — one 계정 ID and password for every blog: when a blog shows the SSO login page, the app logs in with it
//   화면 규격   — per blog, what Codex learned (or typed here)
// onSaved(state): the app unlocks the screens whose addresses are now set.
export function mountBlogSettings(root, {api, onSaved = () => {}}) {
  let state = null, message = '';
  const call = (action, input = {}) => api('/api/knowledge-blog/' + action, {method: 'POST', body: JSON.stringify(input), headers: {'X-SNC-Background': '1'}});
  const box = el('section', null, 'settings-card blog-settings');
  root.replaceChildren(box);
  function field(label, name, value, {hint = '', type = 'text'} = {}) {
    const wrap = el('label', null, 'knowledge-blog-field');
    // "이름 (설명)": the 설명 shows smaller beside the name.
    const [, heading, note] = /^(.*?)(?: \((.*)\))?$/su.exec(label);
    const title = el('span', heading);
    if (note) title.append(' ', el('small', note));
    wrap.append(title);
    const input = el('input');
    input.name = name; input.type = type; input.value = value ?? ''; input.placeholder = hint; input.autocomplete = type === 'password' ? 'new-password' : 'off';
    wrap.append(input);
    return wrap;
  }
  function group(title, note, fields, locked) {
    const set = el('fieldset', null, 'settings-group blog-settings-group');
    set.append(el('legend', title));
    set.append(el('p', note, locked ? 'form-note blog-settings-locked' : 'form-note'));
    set.append(...fields);
    return set;
  }
  function paint() {
    if (!state) return;
    const {settings, configured} = state;
    const login = settings.login;
    const check = el('button', '로그인 확인', 'button secondary');
    check.type = 'button';
    check.dataset.blogCheck = '';
    check.disabled = !login.account || !login.hasPassword;
    check.addEventListener('click', () => void act(() => call('check'), '').then(result => {
      if (result?.signedIn) { message = `계정 ${login.account}(으)로 블로그에 로그인했습니다.`; paint(); }
    }));
    const form = el('form');
    form.append(
      group('지식 블로그', configured.knowledge ? '지식 뱅크가 이 주소들로 블로그와 맞춰집니다.' : '세 주소를 모두 넣어야 지식 뱅크가 열립니다.', [
        field('지식 지도 블로그 URL', 'common', settings.urls.common, {hint: 'https://blog.회사/knowledge/common'}),
        field('개별 지식 지도 블로그 URL (사번 메뉴가 있는 화면 — 앱이 계정 ID 이름의 메뉴를 찾아 들어감)', 'personal', settings.urls.personal, {hint: 'https://blog.회사/knowledge/user'}),
        field('리소스 지도 블로그 URL', 'resources', settings.urls.resources, {hint: 'https://blog.회사/knowledge/resources'})], !configured.knowledge),
      group('task 블로그 (대시보드)', configured.task ? '대시보드의 개발·테스트 요청이 이 게시판들에 올라갑니다.' : 'task·task-end 주소를 넣어야 대시보드가 열립니다.', [
        field('task 블로그 URL (요청)', 'task', settings.urls.task, {hint: 'https://blog.회사/dev/task'}),
        field('task-end 블로그 URL (완료)', 'task-end', settings.urls['task-end'], {hint: 'https://blog.회사/dev/task-end'}),
        field('메신저 URL (요청 등록·완료 보고를 메신저로 알림, 같은 SSO)', 'messenger', settings.messenger, {hint: 'https://messenger.회사'})], !configured.task),
      group('회사 계정 (SSO)', '지식 블로그와 task 블로그 모두 이 계정을 씁니다. 블로그가 SSO 로그인 화면을 띄우면 앱이 이 계정 ID와 패스워드로 로그인합니다.', [
        field('계정 ID (사번)', 'login.account', login.account),
        field('패스워드', 'login.password', '', {type: 'password', hint: login.hasPassword ? '저장됨 — 바꿀 때만 입력' : '패스워드'}),
        (() => { const line = accountPill(state); line.append(check); return line; })()], !login.account || !login.hasPassword));
    for (const [site, name] of [['knowledge', '지식 블로그'], ['task', 'task 블로그']]) {
      const layout = settings.layouts[site] ?? {layout: {}};
      const details = el('details', null, 'knowledge-blog-layout');
      details.dataset.site = site;
      details.append(el('summary', `${name} 화면 규격 (글 목록·글 화면의 CSS 선택자) — ` + (state.layoutReady[site] ? (layout.by === 'codex' ? 'Codex가 익힘' : '직접 입력') : '아직 모름: Codex가 익힙니다')));
      for (const [key, label] of layoutFields) details.append(field(label, `layout.${site}.${key}`, layout.layout[key]));
      form.append(details);
    }
    // 학습한 조작 방법: how Codex worked the blog's write page and the messenger, which the app now does by itself.
    const ways = el('fieldset', null, 'settings-group blog-settings-group blog-recipes');
    ways.append(el('legend', '학습한 조작 방법'), el('p', 'Codex가 블로그 글쓰기·삭제와 메신저 보내기를 한 번 하면서 화면 조작 방법을 저장합니다. 그 뒤로는 앱이 그 방법으로 바로 처리하고, 안 되면 Codex가 다시 익혀 고칩니다.', 'form-note'));
    for (const [kind, name] of [['knowledge', '지식 블로그 글쓰기·수정·삭제'], ['task', 'task 블로그 글쓰기·삭제'], ['messenger', '메신저 보내기']]) {
      const kept = state.recipes?.[kind];
      const line = el('div', null, 'blog-recipe');
      line.dataset.recipe = kind;
      line.append(el('span', name), el('span', kept ? `학습함 · ${new Date(kept.at).toLocaleString('ko-KR')}` : '아직 없음 (Codex가 처음 할 때 익힘)', kept ? 'status-pill done' : 'status-pill ready'));
      if (kept) {
        const forget = el('button', '잊기', 'button secondary');
        forget.type = 'button';
        forget.addEventListener('click', () => void act(() => call('forget', {kind}), `${name} 방법을 잊었습니다. 다음에 Codex가 다시 익힙니다.`));
        line.append(forget);
      }
      ways.append(line);
    }
    form.append(ways);
    const save = el('button', '저장', 'button primary');
    save.type = 'submit';
    form.append(save);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const value = name => form.elements[name].value.trim();
      const next = {urls: Object.fromEntries(['common', 'personal', 'resources', 'task', 'task-end'].map(board => [board, value(board)])),
        messenger: value('messenger'),
        login: {account: value('login.account'), password: form.elements['login.password'].value},
        layouts: Object.fromEntries(['knowledge', 'task'].map(site => [site, {layout: Object.fromEntries(layoutFields.map(([key]) => [key, value(`layout.${site}.${key}`)]))}]))};
      await act(() => call('save', {settings: next}), '저장했습니다.');
      if (state) onSaved(state);
    });
    box.replaceChildren(el('h2', '블로그 연결'),
      el('p', '지식 뱅크와 대시보드가 쓰는 사내 블로그와 메신저를 한곳에서 설정합니다. 블로그 화면 규격과 글쓰기·메신저 조작은 Codex가 한 번 익히고, 그 뒤로는 앱이 바로 처리합니다. 패스워드는 이 PC에 암호화해 두고 화면에 다시 보이지 않습니다.', 'form-note'), form);
    if (message) box.append(el('p', message, 'form-note knowledge-blog-message'));
  }
  async function act(work, done) {
    try { state = await work(); message = done ?? ''; }
    catch (error) { message = error.message; }
    paint();
    return state;
  }
  void (async () => {
    try { state = await call('state'); } catch (error) { box.replaceChildren(el('h2', '블로그 연결'), el('p', error.message, 'form-note')); return; }
    paint();
  })();
}

// boards: the boards this tab shows (Wiki → 지식 지도·개별 지식 지도, 리소스 지도 → 리소스 지도).
// progress: 블로그 작업 (blog-progress.mjs) — runs the jobs and shows them in 명령 프롬프트, Codex's part below.
export function mountKnowledgeBlog(root, {api, boards, progress, auto = true}) {
  let state = null, disposed = false, timer = null, watchTimer = null, message = '';
  const call = (action, input = {}) => api('/api/knowledge-blog/' + action, {method: 'POST', body: JSON.stringify(input), headers: {'X-SNC-Background': '1'}});
  const box = el('section', null, 'knowledge-blog');
  root.replaceChildren(box);

  const accountLine = () => accountPill(state);
  function settingsLink() {
    const line = el('p', '블로그 주소·계정·화면 규격은 ', 'form-note');
    const link = el('a', '설정 › 블로그 연결');
    link.href = '#settings';
    line.append(link, document.createTextNode('에서 바꿉니다.'));
    return line;
  }
  function boardCard(board) {
    const card = el('article', null, 'knowledge-blog-board');
    card.dataset.board = board;
    const url = state.settings.urls[board];
    const shown = board !== 'personal' ? url : state.last?.[board]?.url ?? (url && `${url} › 메뉴 ${state.account ?? '(계정 ID 없음)'}`);
    card.append(el('h4', boardNames[board]), el('p', shown || '주소를 설정하세요', 'form-note'));
    const job = state.job?.board === board ? state.job : null;
    if (state.waitingRecipe?.board === board && !job?.running)
      card.append(el('p', `Codex가 첫 글을 올리며 글쓰기 방법을 익히는 중입니다. 익히면 앱이 나머지 ${state.waitingRecipe.count - 1}개를 바로 이어서 올립니다.`, 'knowledge-blog-progress'));
    if (job?.running) card.append(el('p', `${job.step}${job.total ? ` · ${job.done}/${job.total}` : ''}`, 'knowledge-blog-progress'));
    else if (job?.error) card.append(el('p', job.error, 'knowledge-blog-error'));
    const last = state.last?.[board];
    // (A board whose pages were only learned so far has nothing compared yet.)
    if (last?.counts) {
      const counts = el('dl', null, 'knowledge-blog-counts');
      for (const [key, name] of countNames) {
        // (확인 필요 only when there is something to check.)
        if (key === 'held' && !last.counts.held) continue;
        const item = el('div');
        item.append(el('dt', name), el('dd', String(last.counts[key] ?? 0)));
        counts.append(item);
      }
      card.append(counts);
      // What was compared, so the numbers can be checked against the blog: the app's documents (같음 + 블로그에 없음 +
      // 앱이 최신 + 블로그가 최신 + 확인 필요) and the posts read from the blog.
      const read = last.read;
      if (read) {
        const line = el('p', `앱 문서 ${read.local}개 · 블로그에서 읽은 글 ${read.listed}개 (앱이 올린 글 ${read.marked}` + (read.unmarked ? ` · 표식 없는 글 ${read.unmarked}` : '') +
          (read.unread ? ` · 내용을 못 읽은 글 ${read.unread}` : '') + ')' + (read.pages ? ` · 목록 ${read.pages}쪽` : ''), 'form-note');
        line.dataset.blogRead = '';
        card.append(line);
        if (read.capped) card.append(el('p', '목록이 길어 일부만 읽었습니다: 블로그에만 있는 글과 중복 수는 실제보다 적을 수 있습니다.', 'knowledge-blog-error'));
      }
      // What this run did itself: the numbers above are as things are after it.
      const did = [last.posted ? `올림 ${last.posted}개` : '', last.taken ? `받음 ${last.taken}개` : '', last.removed ? `중복 삭제 ${last.removed}개` : ''].filter(Boolean);
      card.append(el('p', `마지막 비교 ${new Date(last.compared ?? last.at).toLocaleString('ko-KR')}` + (did.length ? ` · 이번 작업: ${did.join(' · ')} (위 건수는 작업 뒤 기준)` : '') +
        (last.upload?.count ? ` · 올릴 글 ${last.upload.count}개는 Codex에 맡김(올린 뒤 "블로그와 비교"를 누르면 건수가 맞춰집니다)` : ''), 'form-note'));
      if (last.counts.held) card.append(el('p', `확인 필요 ${last.counts.held}개: 블로그에 그 글이 있는 것으로 보이지만(제목이 같은 글, 또는 기록한 주소의 글) 앱 표식을 읽지 못해, 중복을 막으려고 다시 올리지 않았습니다.` +
        (last.titles?.held?.length ? ` 예: ${last.titles.held.slice(0, 3).join(' / ')}.` : '') + (read && !read.search ? ' "블로그 화면 익히기 (Codex)"로 검색 방법을 익히면 앱이 검색으로 확인합니다.' : ''), 'form-note'));
      if (last.counts.copies && !last.copies) card.append(el('p', `같은 글이 두 번 이상 올라간 중복 ${last.counts.copies}개: "블로그에 올리기"를 누르면 글마다 1개만 남기고 삭제합니다.`, 'form-note'));
    }
    const actions = el('div', null, 'knowledge-blog-actions');
    // Pressable while another board's job runs: the press waits its turn in 블로그 작업 (명령 프롬프트).
    const ready = state.ready[board];
    // The blog's pages not known yet: Codex learns them by itself (on opening, or when a button finds them unknown),
    // and the app goes on once they are learned.
    if (!state.layoutReady.knowledge) card.append(el('p', state.learning?.knowledge ? 'Codex가 블로그 화면을 익히는 중입니다. 익히면 앱이 바로 비교·받기·올리기를 이어서 합니다. 명령 프롬프트에 요청이 없으면 단추를 눌러 다시 맡기세요.' : '블로그 화면을 아직 모릅니다. 단추를 누르면 Codex가 알아서 익힌 뒤 이어서 합니다.', 'form-note'));
    for (const [action, label] of [['compare', '블로그와 비교'], ['pull', '블로그에서 받기'], ['prepare', '블로그에 올리기']]) {
      const button = el('button', label, action === 'prepare' ? 'button primary' : 'button secondary');
      button.type = 'button';
      button.dataset.blogAction = action;
      // Still pressable while Codex learns the pages: a press asks it again (the earlier request may not have gone).
      button.disabled = !ready;
      button.addEventListener('click', () => void startJob(board, action));
      actions.append(button);
    }
    card.append(actions);
    return card;
  }
  function paint() {
    if (disposed || !state) return;
    box.replaceChildren(el('h3', '지식 블로그'),
      el('p', '지식 지도는 검증된 원본만, 개별 지식 지도는 내 학습만(사번별), 리소스 지도는 분석한 프로젝트의 리소스와 연결점을 블로그에 둡니다. 단추를 눌러야 시작합니다: 명령 프롬프트로 넘어가 비교·받기·올리기 작업이 보이고, 블로그에 없는 글은 학습한 방법으로 앱이 올리거나 Codex가 올립니다.', 'form-note'),
      settingsLink(), accountLine());
    const list = el('div', null, 'knowledge-blog-boards');
    for (const board of boards) list.append(boardCard(board));
    box.append(list);
    if (message) box.append(el('p', message, 'form-note knowledge-blog-message'));
  }
  async function act(work, done) {
    try { state = await work(); message = done ?? ''; }
    catch (error) { message = error.message; }
    paint();
    return state;
  }
  // A job goes to 블로그 작업 (blog-progress.mjs): 명령 프롬프트 opens and shows it, then Codex gets what is left.
  const startJob = (board, action) => progress.run([{board, action}]);
  // The cards follow the jobs quietly while this screen is open.
  function watch() {
    if (disposed) return;
    watchTimer = setTimeout(async () => {
      if (disposed) return;
      if (state?.waitingRecipe || state?.learning?.knowledge || state?.job?.running) { try { state = await call('state'); paint(); } catch {} }
      watch();
    }, 3000);
  }
  async function open() {
    try { state = await call('state'); } catch (error) { box.replaceChildren(el('p', error.message, 'form-note')); return; }
    paint();
    watch();
    // Nothing starts on opening: comparing, taking, posting and learning the blog's pages start only from a press,
    // and are shown in 명령 프롬프트.
  }
  void open();
  return () => { disposed = true; clearTimeout(timer); clearTimeout(watchTimer); };
}
