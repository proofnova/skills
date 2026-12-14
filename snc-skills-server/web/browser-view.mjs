function createBrowserCard({make,call,window,state}) {
  const id = state.id;
  const name = `브라우저 ${state.number}`;
  const element = make('article',null,'console-browser-card');
  element.id = `browser-panel-${id}`;
  element.setAttribute('role','tabpanel');
  element.setAttribute('aria-labelledby',`browser-tab-${id}`);
  const badge = make('span','연결됨','console-browser-state');
  const address = make('span');
  const tabbar = make('div',null,'console-browser-tabbar');
  tabbar.append(address,badge);
  const viewport = make('div',null,'console-browser-viewport is-connected');
  const image = make('img');
  image.alt = `${name} 작업 화면`;
  image.hidden = true;
  image.draggable = false;
  const placeholder = make('p');
  viewport.append(image,placeholder);
  const status = make('p',null,'console-browser-status');
  status.setAttribute('role','status');
  element.append(tabbar,viewport,status);

  let snapshot = state;
  let active = false;
  let stamp = 0;
  let timer;
  let selected;

  function showStatus(text,error = false) {
    status.dataset.state = error ? 'error' : '';
    status.textContent = text;
  }

  function paint() {
    const entries = snapshot.tabs;
    const current = entries.find(item=>item.id === selected) ?? entries[0];
    address.textContent = current?.url ?? '';
    address.title = address.textContent;
    placeholder.textContent = status.dataset.state === 'error' ? '브라우저 연결을 확인하는 중…' :
      current ? '작업 화면을 기다리는 중…' : '웹 에이전트가 페이지를 열면 여기에 표시됩니다.';
    placeholder.hidden = !image.hidden;
    const live = active && !image.hidden;
    badge.textContent = live ? 'LIVE' : status.dataset.state === 'error' ? '연결 확인' : '연결됨';
    badge.dataset.live = String(live);
  }

  function pause() {
    stamp++;
    window.clearTimeout(timer);
    image.hidden = true;
    image.removeAttribute('src');
    paint();
  }

  function schedule(ms = 0) {
    window.clearTimeout(timer);
    if (!active) return;
    const marker = stamp;
    timer = window.setTimeout(async()=>{
      try {
        const result = await call('frame',{browserId:id});
        if (stamp !== marker || result.busy) return;
        if (result.removed) { active = false; pause(); return; }
        selected = result.tab;
        const {frame,...metadata} = result;
        snapshot = metadata;
        image.hidden = !frame;
        if (frame) image.src = `data:image/jpeg;base64,${frame}`;
        else image.removeAttribute('src');
        if (status.dataset.state === 'error') showStatus('');
        paint();
      } catch (error) {
        if (stamp !== marker) return;
        image.hidden = true;
        image.removeAttribute('src');
        showStatus(error.message,true);
        paint();
      } finally {
        if (stamp === marker) schedule(status.dataset.state === 'error' ? 2200 : 520);
      }
    },ms);
  }

  paint();
  return {
    element,
    setActive(value) {
      if (active === value) return;
      active = value;
      if (active) schedule(); else pause();
    },
  };
}

export function createBrowserView({document,post}) {
  const window = document.defaultView;
  const make = (tag,text,cls) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const button = (title,run) => {
    const item = make('button',title,'console-change-button');
    item.type = 'button';
    if (run) item.addEventListener('click',run);
    return item;
  };
  const element = make('details',null,'console-agent-browser');
  const summary = make('summary');
  const count = make('span','연결 전','console-browser-state');
  summary.append(make('strong','브라우저 작업 화면'),count);
  const panel = make('div',null,'console-browser-panel');
  const controls = make('form',null,'console-browser-controls');
  const endpoint = make('input');
  endpoint.type = 'text'; endpoint.maxLength = 40; endpoint.autocomplete = 'off';
  endpoint.placeholder = '실행 중인 브라우저의 로컬 CDP 주소 또는 포트';
  endpoint.setAttribute('aria-label','로컬 브라우저 CDP 주소');
  const start = button('+',()=>void add('start'));
  start.classList.add('console-browser-add');
  start.setAttribute('aria-label','새 브라우저');
  start.title = '새 브라우저';
  const connect = button('연결'); connect.type = 'submit';
  controls.append(endpoint,connect);
  const settings = make('dialog',null,'console-browser-settings');
  settings.setAttribute('aria-label','에이전트 브라우저 연결');
  const settingsHeader = make('header');
  const settingsClose = button('×',()=>settings.close());
  settingsClose.setAttribute('aria-label','연결 설정 닫기');
  settingsHeader.append(make('h3','에이전트 브라우저 연결'),settingsClose);
  const connectionList = make('div',null,'console-browser-endpoints');
  const e2e = make('section',null,'console-browser-e2e');
  const e2eAddress = make('code');
  const e2eHelp = make('p');
  const e2eStart = button('테스트 브라우저 열기',()=>void add('start'));
  e2e.append(make('h4','Playwright E2E'),e2eHelp,e2eAddress,e2eStart);
  const connectionStatus = make('p',null,'console-browser-status');
  connectionStatus.setAttribute('role','status');
  settings.append(settingsHeader,e2e,controls,connectionList,connectionStatus);
  document.body.append(settings);
  const strip = make('div',null,'console-browser-strip');
  const tabList = make('div',null,'console-browser-tabs');
  tabList.setAttribute('role','tablist');
  tabList.setAttribute('aria-label','열린 브라우저');
  const connectSettings = button('E2E 연결',()=>void openSettings());
  connectSettings.classList.add('console-browser-connect');
  strip.append(tabList,start,connectSettings);
  const emptyHint = '+ 버튼으로 새 브라우저를 여세요.';
  const status = make('p',null,'console-browser-status');
  status.setAttribute('role','status');
  const panels = make('div',null,'console-browser-panels');
  panel.append(strip,status,panels);
  element.append(summary,panel);

  let active = false;
  let adding = false;
  let revision = 0;
  let selected;
  const cards = new Map();
  let browsers = [];
  const byElement = new WeakMap();
  const call = (action,input = {}) => post(`/api/browser-view/${action}`,input);
  const isVisible = () => active && element.open && !document.hidden;
  const observer = new window.IntersectionObserver(entries=>{
    for (const entry of entries) {
      const record = byElement.get(entry.target);
      record?.card.setActive(isVisible() && record.id === selected && entry.isIntersecting);
    }
  });

  function showStatus(text,error = false) {
    const target = settings.open ? connectionStatus : status;
    target.dataset.state = error ? 'error' : '';
    target.textContent = text;
  }

  function reflectSelection(focus = false) {
    observer.disconnect();
    for (const record of cards.values()) {
      const isSelected = record.id === selected;
      record.card.element.hidden = !isSelected;
      record.tab.setAttribute('aria-selected',String(isSelected));
      record.tab.tabIndex = isSelected ? 0 : -1;
      record.item.dataset.selected = String(isSelected);
      if (!isSelected || !isVisible()) record.card.setActive(false);
      else observer.observe(record.card.element);
    }
    const browser = browsers.find(item=>item.id === selected);
    e2eAddress.hidden = !browser;
    e2eAddress.textContent = browser ? `SNC_BROWSER_CDP=${browser.endpoint}` : '';
    e2eStart.hidden = Boolean(browser);
    e2eHelp.textContent = browser
      ? `브라우저 ${browser.number}로 연결합니다. 테스트 프로젝트에 SNC Playwright fixture를 적용한 뒤 이 값을 설정하고 npx playwright test를 실행하세요.`
      : 'E2E 테스트가 실행될 브라우저를 여세요.';
    if (focus) {
      const current = cards.get(selected)?.tab ?? start;
      current.focus({preventScroll:true});
      current.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  }

  function select(id,focus = false) { selected = id; reflectSelection(focus); }

  function render({browsers:next,selected:preferred}) {
    browsers = next;
    const previousIndex = [...cards.keys()].indexOf(selected);
    const known = new Set(browsers.map(item=>item.id));
    for (const [id,record] of cards) {
      if (known.has(id)) continue;
      observer.unobserve(record.card.element);
      record.card.setActive(false);
      record.card.element.remove();
      record.item.remove();
      cards.delete(id);
    }
    for (const state of browsers) {
      if (cards.has(state.id)) continue;
      const name = `브라우저 ${state.number}`;
      const card = createBrowserCard({make,call,window,state});
      const item = make('div',null,'console-browser-tab-item');
      item.setAttribute('role','presentation');
      const tab = button(name,()=>select(state.id,true));
      tab.className = 'console-browser-tab';
      tab.id = `browser-tab-${state.id}`;
      tab.setAttribute('role','tab');
      tab.setAttribute('aria-controls',card.element.id);
      const closer = button('×',async()=>{
        closer.disabled = true;
        try { await disconnect(state.id); }
        catch (error) { showStatus(error.message,true); }
        finally { closer.disabled = false; }
      });
      closer.className = 'console-browser-tab-close';
      closer.tabIndex = -1;
      const closeLabel = `${name} ${state.managed ? '닫기' : '연결 해제'}`;
      closer.setAttribute('aria-label',closeLabel);
      closer.title = closeLabel;
      item.append(tab,closer);
      tabList.append(item);
      panels.append(card.element);
      const record = {id:state.id,card,item,tab,closer};
      cards.set(state.id,record);
      byElement.set(card.element,record);
    }
    if (cards.has(preferred)) selected = preferred;
    else if (!cards.has(selected)) selected = [...cards.keys()][Math.max(0,Math.min(previousIndex,cards.size-1))];
    reflectSelection();
    count.textContent = cards.size ? `브라우저 ${cards.size}개` : '연결 전';
    connectionList.replaceChildren(...browsers.map(state=>{
      const row = make('p');
      row.append(make('strong',`브라우저 ${state.number}`),make('code',state.endpoint));
      return row;
    }));
    if (cards.size && status.textContent === emptyHint) status.textContent = '';
    if (!cards.size && !adding && !status.textContent) status.textContent = emptyHint;
  }

  async function add(action) {
    if (adding) return;
    adding = true;
    start.disabled = connect.disabled = endpoint.disabled = e2eStart.disabled = true;
    showStatus(action === 'start' ? '작업용 브라우저를 여는 중…' : '브라우저를 연결하는 중…');
    try {
      const result = await call(action,action === 'connect' ? {endpoint:endpoint.value.trim()} : {});
      revision++;
      const duplicate = cards.has(result.selected);
      render(result);
      if (action === 'connect') { endpoint.value = ''; settings.close(); }
      showStatus(duplicate ? '이미 연결된 브라우저를 표시했습니다.' : '');
      if (result.selected && !settings.open) reflectSelection(true);
      if (action === 'start' && settings.open) settingsClose.focus();
    } catch (error) { showStatus(error.message,true); }
    finally { adding = false; start.disabled = connect.disabled = endpoint.disabled = e2eStart.disabled = false; }
  }

  async function disconnect(browserId) {
    const result = await call('disconnect',{browserId});
    revision++;
    showStatus('');
    render(result);
    reflectSelection(true);
  }

  async function visibility() {
    reflectSelection();
    if (!isVisible()) return;
    const marker = revision;
    try {
      const result = await call('status');
      if (marker === revision) render(result);
    } catch (error) {
      if (marker === revision && !adding) showStatus(error.message,true);
    }
  }

  element.addEventListener('toggle',()=>void visibility());
  document.addEventListener('visibilitychange',visibility);
  controls.addEventListener('submit',event=>{event.preventDefault();void add('connect');});
  async function openSettings() {
    if (!settings.open) settings.showModal();
    element.open = true;
    connectionStatus.textContent = '';
    const marker = revision;
    try {
      const result = await call('status');
      if (marker === revision) render(result);
    } catch (error) { showStatus(error.message,true); }
  }
  window.addEventListener('snc-browser-connections',openSettings);
  tabList.addEventListener('keydown',event=>{
    const all = [...cards.values()];
    const index = all.findIndex(record=>record.tab === event.target);
    if (index < 0) return;
    if (event.key === 'Delete') { event.preventDefault(); all[index].closer.click(); return; }
    const steps = {ArrowLeft:(index+all.length-1)%all.length,ArrowRight:(index+1)%all.length,Home:0,End:all.length-1};
    if (!Object.hasOwn(steps,event.key)) return;
    event.preventDefault();
    select(all[steps[event.key]].id,true);
  });
  return {
    element,
    setActive(value) { if (active !== value) { active = value; void visibility(); } },
    dispose() {
      active = false;
      observer.disconnect();
      for (const {card} of cards.values()) card.setActive(false);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('snc-browser-connections',openSettings);
      settings.remove();
    },
  };
}
