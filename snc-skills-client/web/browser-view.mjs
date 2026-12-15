const modifiers = event => (event.altKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) |
  (event.metaKey ? 4 : 0) | (event.shiftKey ? 8 : 0);
const mouseButtons = ['left','middle','right'];
const clamp = (number,min,max) => Math.max(min,Math.min(max,number));

function imagePoint(image,event,dragging) {
  const bounds = image.getBoundingClientRect();
  if (!image.naturalWidth || !image.naturalHeight || !bounds.width || !bounds.height) return;
  const scale = Math.min(bounds.width/image.naturalWidth,bounds.height/image.naturalHeight);
  const width = image.naturalWidth*scale, height = image.naturalHeight*scale;
  const x = (event.clientX-bounds.left-(bounds.width-width)/2)/width;
  const y = (event.clientY-bounds.top-(bounds.height-height)/2)/height;
  if (!dragging && (x < 0 || x > 1 || y < 0 || y > 1)) return;
  return {x:clamp(x,0,1),y:clamp(y,0,1),buttons:event.buttons & 7,modifiers:modifiers(event)};
}

// The site an address belongs to (naver.com for search.naver.com), to find a browser already on it.
function siteOf(url) {
  let host = '';
  try { host = new URL(url).hostname; } catch { return ''; }
  const labels = host.split('.');
  const country = labels.length > 2 && /^(?:co|or|go|ac|ne|re|pe|com|net|org)$/u.test(labels.at(-2));
  return labels.slice(country ? -3 : -2).join('.');
}

// The tab shows the page title (or its host) instead of a number once a page is open.
function pageLabel(tab) {
  if (!tab || tab.url === 'about:blank') return {short:'',full:''};
  let host = '';
  try { host = new URL(tab.url).hostname.replace(/^www\./u,''); } catch {}
  const title = (tab.title || '').trim();
  // Some pages (or a page still loading) report their address as the title; the host reads better then.
  const full = title && !/^[a-z][a-z0-9+.-]*:\/\//iu.test(title) ? title : host;
  return {short:full.length > 22 ? full.slice(0,21)+'…' : full, full:full+(host && full !== host ? ' · '+host : '')};
}

function createBrowserCard({make,call,window,state,onLabel = ()=>{}}) {
  const id = state.id;
  const name = `브라우저 ${state.number}`;
  const element = make('article',null,'console-browser-card');
  element.id = `browser-panel-${id}`;
  element.setAttribute('role','tabpanel');
  element.setAttribute('aria-labelledby',`browser-tab-${id}`);
  const badge = make('span','연결됨','console-browser-state');
  const address = make('input');
  address.type = 'text';
  address.autocomplete = 'off';
  address.maxLength = 2048;
  address.placeholder = '웹 주소 입력';
  address.setAttribute('aria-label','웹 주소');
  const tabbar = make('form',null,'console-browser-tabbar');
  const navButton = (icon,title,action) => {
    const button = make('button',null,'console-change-button console-browser-nav');
    button.append(lineIcon(document,icon));
    button.type = 'button';
    button.title = title;
    button.setAttribute('aria-label',title);
    button.addEventListener('click',()=>void navigate(action));
    return button;
  };
  const back = navButton('back','뒤로','back');
  const forward = navButton('forward','앞으로','forward');
  const reload = navButton('refresh','새로고침','reload');
  const go = make('button','이동','console-change-button');
  go.type = 'submit';
  tabbar.append(back,forward,reload,address,go,badge);
  tabbar.addEventListener('submit',event=>{
    event.preventDefault();
    const value = address.value.trim();
    if (value) void navigate('navigate',{url:/^[a-z]+:\/\//iu.test(value) ? value : `https://${value}`});
  });
  const viewport = make('div',null,'console-browser-viewport is-connected');
  const image = make('img');
  image.alt = `${name} 작업 화면`;
  image.hidden = true;
  image.draggable = false;
  const placeholder = make('p');
  const keys = make('textarea',null,'console-browser-keyboard');
  keys.rows = 1;
  keys.spellcheck = false;
  keys.setAttribute('aria-label',`${name} 키보드 조작`);
  const help = make('p','클릭하면 브라우저로 입력을 보냅니다. Shift+Esc를 누르면 주소창으로 돌아갑니다.','console-browser-help');
  help.id = `browser-help-${id}`;
  keys.setAttribute('aria-describedby',help.id);
  viewport.append(image,placeholder,keys);
  const status = make('p',null,'console-browser-status');
  status.setAttribute('role','status');
  element.append(tabbar,viewport,help,status);

  let snapshot = state;
  let active = false;
  let stamp = 0;
  let timer;
  let selected = snapshot.tabs[0]?.id;
  let ready = false;
  let frameSupportsInput = false;
  let frameRequest = false;
  let captureError = false;
  let driving = false;
  let composing = false;
  let sending = false;
  let events = [];
  let lastClick;
  let pointer;
  const canInput = () => active && !driving && ready && frameSupportsInput && Boolean(selected);

  function showStatus(text,error = false) {
    status.dataset.state = error ? 'error' : '';
    status.textContent = text;
  }

  let label = '';
  function paint() {
    const entries = snapshot.tabs;
    const current = entries.find(item=>item.id === selected);
    const next = pageLabel(current);
    if (next.full !== label) { label = next.full; onLabel(next); }
    const url = current?.url === 'about:blank' ? '' : current?.url ?? '';
    if (url !== address.dataset.url) {
      address.dataset.url = url;
      if (!address.matches(':focus')) address.value = url;
    }
    address.disabled = go.disabled = back.disabled = forward.disabled = reload.disabled = !current || driving;
    placeholder.textContent = captureError ? '브라우저 연결을 확인하는 중…' :
      current ? '작업 화면을 기다리는 중…' : '작업 브라우저가 페이지를 열면 여기에 표시됩니다.';
    placeholder.hidden = !image.hidden;
    const live = active && !image.hidden;
    badge.textContent = live ? 'LIVE' : captureError ? '연결 확인' : '연결됨';
    badge.dataset.live = String(live);
    keys.disabled = !canInput();
    viewport.classList.toggle('is-interactive',canInput());
  }

  function pause() {
    stamp++;
    window.clearTimeout(timer);
    events = [];
    resetFrame();
  }

  function resetFrame() {
    pointer = undefined;
    ready = false;
    frameSupportsInput = false;
    image.hidden = true;
    image.removeAttribute('src');
    paint();
  }

  image.addEventListener('load',()=>{
    ready = true;
    image.hidden = false;
    paint();
  });
  image.addEventListener('error',resetFrame);

  function schedule(ms = 0) {
    window.clearTimeout(timer);
    if (!active || frameRequest || driving) return;
    const marker = stamp;
    timer = window.setTimeout(async()=>{
      frameRequest = true;
      try {
        const result = await call('frame',{browserId:id});
        if (stamp !== marker || result.busy) return;
        if (result.removed) { active = false; pause(); return; }
        const {frame,interactive,tab,...metadata} = result;
        snapshot = metadata;
        if (selected !== tab) {
          selected = tab;
          events = [];
          resetFrame();
        }
        if (captureError) showStatus('');
        captureError = false;
        if (frame) {
          frameSupportsInput = interactive;
          image.src = `data:image/jpeg;base64,${frame}`;
        } else resetFrame();
        paint();
      } catch (error) {
        if (stamp !== marker) return;
        captureError = true;
        showStatus(error.message,true);
        resetFrame();
      } finally {
        frameRequest = false;
        schedule(stamp === marker ? (captureError ? 2200 : 350) : 0);
      }
    },ms);
  }

  async function navigate(action,details,rethrow = false) {
    if (!selected || driving) {
      if (rethrow) throw new Error('브라우저가 다른 작업을 하는 중입니다. 잠시 후 다시 요청하세요.');
      return;
    }
    driving = true;
    const tab = selected;
    stamp++;
    window.clearTimeout(timer);
    events = [];
    paint();
    try {
      const result = await call(action,{browserId:id,tab,...details});
      if (result.removed) return;
      showStatus('');
      if (action === 'navigate') address.blur();
      resetFrame();
    } catch (error) { showStatus(error.message,true); if (rethrow) throw error; }
    finally { driving = false; paint(); schedule(); }
  }

  async function flush() {
    if (sending || !canInput() || !events.length) return;
    sending = true;
    const tab = selected;
    try {
      while (canInput() && selected === tab && events.length) {
        await call('input',{browserId:id,tab,events:events.splice(0,16)});
      }
      if (!captureError) showStatus('');
    } catch (error) {
      events = [];
      if (active && tab === selected) showStatus(error.message,true);
    } finally {
      sending = false;
      if (canInput() && events.length) void flush();
      else schedule(45);
    }
  }

  function enqueue(input) {
    if (!canInput()) return;
    const previous = events.at(-1);
    if (input.kind === 'mouseMoved' && previous?.kind === 'mouseMoved') events[events.length-1] = input;
    else if (input.kind === 'mouseWheel' && previous?.kind === 'mouseWheel' && previous.modifiers === input.modifiers) {
      input.deltaX = clamp(input.deltaX+previous.deltaX,-5000,5000);
      input.deltaY = clamp(input.deltaY+previous.deltaY,-5000,5000);
      events[events.length-1] = input;
    } else events.push(input);
    void flush();
  }

  viewport.addEventListener('pointerdown',event=>{
    if (!canInput() || !mouseButtons[event.button]) return;
    const point = imagePoint(image,event);
    if (!point) return;
    event.preventDefault();
    keys.focus({preventScroll:true});
    if (pointer) return;
    const repeated = lastClick?.button === event.button && event.timeStamp-lastClick.time < 500 &&
      Math.hypot(event.clientX-lastClick.x,event.clientY-lastClick.y) < 6;
    const clickCount = repeated ? Math.min(3,lastClick.clickCount+1) : 1;
    lastClick = {button:event.button,time:event.timeStamp,x:event.clientX,y:event.clientY,clickCount};
    pointer = {id:event.pointerId,button:mouseButtons[event.button],clickCount};
    viewport.setPointerCapture(event.pointerId);
    enqueue({kind:'mousePressed',...point,button:pointer.button,clickCount});
  });
  viewport.addEventListener('pointermove',event=>{
    const point = imagePoint(image,event,pointer?.id === event.pointerId);
    if (point) enqueue({kind:'mouseMoved',...point});
  });
  const release = event => {
    if (pointer?.id !== event.pointerId) return;
    const point = imagePoint(image,event,true);
    if (point) enqueue({kind:'mouseReleased',...point,button:pointer.button,clickCount:pointer.clickCount});
    pointer = undefined;
  };
  viewport.addEventListener('pointerup',release);
  viewport.addEventListener('pointercancel',release);
  viewport.addEventListener('contextmenu',event=>{ if (canInput()) event.preventDefault(); });
  viewport.addEventListener('wheel',event=>{
    if (!canInput()) return;
    const point = imagePoint(image,event);
    if (!point) return;
    event.preventDefault();
    const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    enqueue({kind:'mouseWheel',...point,deltaX:clamp(event.deltaX*factor,-5000,5000),deltaY:clamp(event.deltaY*factor,-5000,5000)});
  },{passive:false});

  keys.addEventListener('compositionstart',()=>{ composing = true; });
  keys.addEventListener('compositionend',event=>{
    composing = false;
    if (event.data) enqueue({kind:'text',text:event.data.slice(0,16384),modifiers:0});
    keys.value = '';
  });
  keys.addEventListener('blur',()=>{ composing = false; keys.value = ''; });
  keys.addEventListener('paste',event=>{
    const text = event.clipboardData?.getData('text/plain');
    event.preventDefault();
    if (text) enqueue({kind:'text',text:text.slice(0,16384),modifiers:0});
  });
  function keyEvent(event,kind) {
    if (!canInput() || composing || event.isComposing || event.key === 'Process') return;
    const shortcut = (event.ctrlKey || event.metaKey) && !event.altKey ? event.key.toLowerCase() : '';
    if (shortcut === 'v') return;
    event.preventDefault();
    if ((event.key === 'Escape' && event.shiftKey) || shortcut === 'l') {
      if (kind === 'keyDown') { address.focus(); address.select(); }
      return;
    }
    const mask = modifiers(event);
    const text = kind === 'keyDown' && event.key.length === 1 && !(mask & 7) ? event.key : '';
    enqueue({kind,key:event.key,code:event.code,keyCode:event.keyCode,repeat:event.repeat,modifiers:mask,text});
  }
  keys.addEventListener('keydown',event=>keyEvent(event,'keyDown'));
  keys.addEventListener('keyup',event=>keyEvent(event,'keyUp'));

  paint();
  return {
    element,
    label: () => pageLabel(snapshot.tabs.find(item=>item.id === selected)),
    url: () => snapshot.tabs.find(item=>item.id === selected)?.url ?? '',
    open: url => navigate('navigate',{url},true),
    setActive(value) {
      if (active === value) return;
      active = value;
      if (active) schedule(); else pause();
    },
  };
}

// Line icons drawn like the app's other icons (24px grid, current color), so a button reads as an icon, not a character.
const linePaths = {refresh: ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 4v7h-7'], back: ['M15 5l-7 7 7 7'], forward: ['M9 5l7 7-7 7']};
function lineIcon(document, name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'console-line-icon');
  for (const line of linePaths[name]) {
    const shape = document.createElementNS(svg.namespaceURI, 'path');
    shape.setAttribute('d', line);
    svg.append(shape);
  }
  return svg;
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
  // E2E runs connect to the open work browser by themselves (browser-endpoint.mjs); manual CDP connection
  // stays in the SNC menu.
  strip.append(tabList,start);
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
  // Browsers given a site that may still be loading it: browser id → site.
  const opening = new Map();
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
      const showLabel = ({short,full}) => {
        const record = cards.get(state.id);
        if (!record) return;
        record.tab.textContent = short || name;
        record.tab.title = full || name;
      };
      const card = createBrowserCard({make,call,window,state,onLabel:showLabel});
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
      showLabel(card.label());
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
      // A note from the start, e.g. Edge open and its cookies locked: the copy from last time is used.
      const notice = result.browsers?.find(item=>item.id === result.selected)?.notice;
      showStatus(duplicate ? '이미 연결된 브라우저를 표시했습니다.' : notice ?? '');
      if (result.selected && !settings.open) reflectSelection(true);
      if (action === 'start' && settings.open) settingsClose.focus();
    } catch (error) { showStatus(error.message,true); }
    finally { adding = false; start.disabled = connect.disabled = endpoint.disabled = e2eStart.disabled = false; }
  }

  // A frame of the page shown in the work browser, after the requested page has loaded (up to about 8 seconds).
  async function capture(browserId,url) {
    const host = url ? new URL(url).hostname : '';
    let last;
    for (let attempt = 0; attempt < 20; attempt++) {
      if (attempt) await new Promise(resolve=>window.setTimeout(resolve,400));
      let result;
      try { result = await call('frame',{browserId}); } catch { continue; }
      if (result.removed) return last;
      if (result.busy || !result.frame) continue;
      const tab = result.tabs?.find(item=>item.id === result.tab);
      last = `data:image/jpeg;base64,${result.frame}`;
      let shown = '';
      try { shown = new URL(tab?.url ?? '').hostname; } catch {}
      if ((!host || shown === host) && tab?.title && attempt >= 2) return last;
    }
    return last;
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

  // Browsers the agents open (E2E runs, browser tasks) show up even while the panel is folded: its summary
  // counts them instead of staying at '연결 전'.
  async function refresh() {
    if (!active || document.hidden || adding) return;
    const marker = revision;
    try {
      const result = await call('status');
      const ids = result.browsers.map(item=>item.id).join();
      if (marker === revision && !adding && ids !== [...cards.keys()].join()) render(result);
    } catch {}
  }
  const refreshTimer = window.setInterval(()=>void refresh(),4000);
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
    // Opens a page from a command prompt instruction and returns a capture of it once it has loaded. One browser per
    // site: a browser already showing that site (in any of its tabs) is used again; otherwise an empty browser,
    // otherwise a new one, so a browser on another site is never taken over and three sites get three browsers.
    // Without a URL it only makes sure a browser is open (the selected one).
    // fresh: without a URL, an empty browser (or a new one) instead of the selected one, for a task on a site the
    // instruction names but the app has no address for.
    async open(url, {fresh = false} = {}) {
      element.open = true;
      // The browsers as they are now (also those an agent opened, or after a reload), with each one's tabs.
      try { render(await call('status')); } catch {}
      const site = siteOf(url);
      const pages = state => (state.tabs ?? []).filter(tab=>tab.url && tab.url !== 'about:blank');
      let target;
      if (url) {
        target = (site && browsers.find(state=>opening.get(state.id) === site || pages(state).some(tab=>siteOf(tab.url) === site))?.id) ||
          browsers.find(state=>!pages(state).length && !opening.has(state.id))?.id;
      } else if (fresh) target = browsers.find(state=>!pages(state).length && !opening.has(state.id))?.id;
      else target = cards.has(selected) ? selected : browsers.at(-1)?.id;
      if (!target) { await add('start'); target = cards.has(selected) ? selected : undefined; }
      if (target) selected = target;
      const record = cards.get(selected);
      if (!record) throw new Error(status.textContent || '작업용 브라우저를 열지 못했습니다.');
      reflectSelection();
      // Until its page loads, a browser just given a site is not "empty" for the next instruction.
      if (url) {
        opening.set(record.id,site);
        try { await record.card.open(url); }
        finally { window.setTimeout(()=>{ if (opening.get(record.id) === site) opening.delete(record.id); },3000); }
      }
      element.scrollIntoView({block:'nearest'});
      const browser = browsers.find(item=>item.id === record.id);
      return {browserId:record.id, endpoint:browser?.endpoint, capture:url ? await capture(record.id,url) : undefined};
    },
    async ensure() {
      if (cards.has(selected)) return;
      try { render(await call('status')); } catch {}
      const latest = [...cards.keys()].at(-1);
      if (latest) select(latest); else await add('start');
    },
    setActive(value) { if (active !== value) { active = value; void visibility(); void refresh(); } },
    dispose() {
      active = false;
      window.clearInterval(refreshTimer);
      observer.disconnect();
      for (const {card} of cards.values()) card.setActive(false);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('snc-browser-connections',openSettings);
      settings.remove();
    },
  };
}
