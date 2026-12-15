const lines = value => value ? value.replace(/\r\n/g,'\n').replace(/\n$/u,'').split('\n') : [];

function sparseChanges(old,next) {
  const budget = Math.min(old.length + next.length,512);
  const offset = budget + 1;
  const frontier = new Int32Array(2 * offset + 1);
  const previous = [];
  const fromInsertion = (row,k,d) => k === -d || (k !== d && row[offset+k-1] < row[offset+k+1]);
  for (let d=0; d<=budget; d++) {
    previous.push(frontier.slice());
    for (let k=-d; k<=d; k+=2) {
      const insertion = fromInsertion(frontier,k,d);
      let x = frontier[offset+k+(insertion ? 1 : -1)] + (insertion ? 0 : 1);
      let y = x-k;
      while (x < old.length && y < next.length && old[x] === next[y]) { x++; y++; }
      frontier[offset+k] = x;
      if (x < old.length || y < next.length) continue;
      const edits = [];
      for (let step=d; step>0; step--) {
        const diagonal = x-y;
        const row = previous[step];
        const inserted = fromInsertion(row,diagonal,step);
        const preceding = diagonal + (inserted ? 1 : -1);
        const oldX = row[offset+preceding];
        const oldY = oldX-preceding;
        while (x > oldX && y > oldY) { x--; edits.push(['same',next[--y]]); }
        edits.push(inserted ? ['added',next[--y]] : ['removed',old[--x]]);
      }
      while (x > 0 && y > 0) { x--; edits.push(['same',next[--y]]); }
      return edits.reverse();
    }
  }
  return null;
}

export function compareLines(before,after) {
  const old = lines(before);
  const next = lines(after);
  let first = 0;
  while (first < old.length && first < next.length && old[first] === next[first]) first++;
  let endOld = old.length;
  let endNext = next.length;
  while (endOld > first && endNext > first && old[endOld-1] === next[endNext-1]) { endOld--; endNext--; }
  const groups = [];
  const add = (kind,value) => {
    if (groups.at(-1)?.kind !== kind) groups.push({kind,values:[]});
    groups.at(-1).values.push(value);
  };
  const oldCount = endOld - first;
  const nextCount = endNext - first;
  const large = oldCount * nextCount > 1500000;
  for (let i=0; i<first; i++) add('same',next[i]);
  let i = first;
  let j = first;
  const sparse = large ? sparseChanges(old.slice(first,endOld),next.slice(first,endNext)) : null;
  if (sparse) {
    for (const [kind,value] of sparse) add(kind,value);
    i = endOld;
    j = endNext;
  } else if (!large && oldCount && nextCount) {
    const width = nextCount + 1;
    const lengths = new Uint32Array((oldCount+1) * width);
    for (let a=oldCount-1; a>=0; a--) {
      for (let b=nextCount-1; b>=0; b--) {
        const position = a * width + b;
        lengths[position] = old[first+a] === next[first+b] ? lengths[position+width+1]+1 :
          Math.max(lengths[position+width],lengths[position+1]);
      }
    }
    while (i < endOld && j < endNext) {
      const position = (i-first) * width + j-first;
      if (old[i] === next[j]) { add('same',next[j++]); i++; }
      else if (lengths[position+width] >= lengths[position+1]) add('removed',old[i++]);
      else add('added',next[j++]);
    }
  }
  while (i < endOld) add('removed',old[i++]);
  while (j < endNext) add('added',next[j++]);
  while (j < next.length) add('same',next[j++]);
  return {groups,simplified:large && !sparse};
}

export function changeBlocks(groups) {
  const blocks = [];
  let oldStart = 0, newStart = 0, block;
  for (const group of groups) {
    const count = group.values.length;
    if (group.kind === 'same') {
      block = null;
      oldStart += count;
      newStart += count;
      continue;
    }
    if (!block) {
      block = {oldStart,newStart,oldCount:0,newCount:0};
      blocks.push(block);
    }
    if (group.kind === 'removed') { block.oldCount += count; oldStart += count; }
    else { block.newCount += count; newStart += count; }
  }
  return blocks;
}

// onFolder(folder) reports the work folder of the shown session whenever it is listed or chosen.
const kindNames = {added:'추가',modified:'수정',deleted:'삭제'};

export function createFileChangesView({document,post,onFolder = () => {}}) {
  const make = (tag,value,cls) => {
    const node = document.createElement(tag);
    if (value) node.textContent = value;
    if (cls) node.className = cls;
    return node;
  };
  const element = make('section',null,'console-file-changes');
  const heading = make('header');
  const title = make('div',null,'console-change-title');
  const titleIcon = make('span','±','console-change-symbol');
  titleIcon.setAttribute('aria-hidden','true');
  const count = make('span',null,'console-change-count');
  count.setAttribute('aria-live','polite');
  title.append(titleIcon,make('h3','Git 및 파일 변경점'),count);
  const branch = make('button',null,'console-change-branch');
  const choose = make('button','작업 폴더 선택','console-change-button');
  const refresh = make('button','새로고침','console-change-button');
  choose.type = refresh.type = branch.type = 'button';
  branch.hidden = true;
  // Commit the folder's changes with a message.
  const commitToggle = make('button','커밋','console-change-button console-commit-toggle');
  commitToggle.type = 'button';
  commitToggle.hidden = true;
  const commitForm = make('form',null,'console-commit-form');
  const commitMessage = make('textarea');
  commitMessage.rows = 2; commitMessage.maxLength = 4000;
  commitMessage.placeholder = '커밋 메시지 (예: 장바구니 합계에 수량 반영)';
  commitMessage.setAttribute('aria-label','커밋 메시지');
  const commitButton = make('button','변경 전체 커밋','console-change-button');
  commitButton.type = 'submit';
  // Shown when the repository has no Git author yet.
  const authorFields = make('div',null,'console-commit-author');
  const authorName = make('input'), authorEmail = make('input');
  authorName.placeholder = '작성자 이름'; authorName.maxLength = 100; authorName.setAttribute('aria-label','커밋 작성자 이름');
  authorEmail.placeholder = '작성자 이메일'; authorEmail.type = 'email'; authorEmail.maxLength = 200; authorEmail.setAttribute('aria-label','커밋 작성자 이메일');
  authorFields.append(authorName,authorEmail);
  authorFields.hidden = true;
  commitForm.append(commitMessage,authorFields,commitButton);
  commitForm.hidden = true;
  heading.append(title,branch,commitToggle,choose,refresh);
  const status = make('p',null,'console-file-changes-status');
  status.setAttribute('role','status');
  const searchForm = make('form',null,'console-change-search');
  const query = make('input');
  query.type = 'search'; query.maxLength = 160; query.placeholder = '파일명 또는 변경된 코드 검색';
  query.setAttribute('aria-label','변경점 검색어');
  const mode = make('select');
  mode.setAttribute('aria-label','변경점 검색 범위');
  for (const [value,label] of [['all','전체'],['name','파일명'],['code','변경 코드']]) {
    mode.append(Object.assign(make('option',label),{value}));
  }
  const searchButton = make('button','검색','console-change-button');
  const clear = make('button','초기화','console-change-button');
  searchButton.type = 'submit'; clear.type = 'button'; clear.hidden = true;
  searchForm.append(query,mode,searchButton,clear);
  searchForm.hidden = true;
  const list = make('div',null,'console-file-changes-list');
  // Several Git repositories inside the work folder: one switch per repository (its branch and number of changes);
  // the chosen one is shown below.
  const repositories = make('div',null,'console-change-repos');
  repositories.setAttribute('role','radiogroup');
  repositories.setAttribute('aria-label','Git 저장소 선택');
  repositories.hidden = true;
  element.append(heading,repositories,status,commitForm,searchForm,list);
  let session = null;
  let sequence = 0;
  let searchSequence = 0;
  let version;
  let summary;
  let filter;

  const call = (action,input) => post('/api/local-changes/'+action,input);
  const manager = createBranchesDialog({make,call:(action,input)=>call(action,{id:session,version,...input}),
    refresh:()=>update()});
  element.append(manager.dialog);

  function highlight(node,value,term) {
    if (!term) { node.textContent = value; return; }
    const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'giu');
    let start = 0;
    for (const match of value.matchAll(pattern)) {
      node.append(document.createTextNode(value.slice(start,match.index)),make('mark',match[0]));
      start = match.index + match[0].length;
    }
    node.append(document.createTextNode(value.slice(start)));
  }

  async function showFile(body,id,name,stamp,term) {
    body.textContent = '파일 읽는 중…';
    body.dataset.loading = 'true';
    const note = (message) => body.append(make('p',message,'console-file-changes-status'));
    try {
      const change = await call('file',{id,name,version:stamp});
      if (version !== stamp || session !== id || !body.isConnected) return;
      body.replaceChildren();
      if (change.unavailable) { note('바이너리 또는 읽기 범위를 초과한 파일입니다.'); return; }
      const {groups,simplified} = compareLines(change.before,change.after);
      if (change.deleted) note('삭제된 파일 · 이전 내용');
      else if (change.added) note('추가된 파일');
      if (!change.added && !change.deleted && change.before !== change.after &&
          !groups.some(group=>group.kind !== 'same')) note('줄바꿈 형식 또는 마지막 줄바꿈이 변경되었습니다.');
      if (simplified) note('변경 범위가 커서 일부 줄을 묶어 표시합니다.');
      if (!groups.length) note('빈 파일');
      const code = make('div',null,'console-file-changes-code');
      code.tabIndex = 0;
      code.setAttribute('aria-label','파일 내용 및 변경된 줄');
      let oldLine = 1, newLine = 1;
      let block = -1, changed = false;
      const addChangeBar = index=>{
        const bar = make('div',null,'console-change-hunk');
        bar.append(make('span',`변경 ${index+1}`));
        if (change.fingerprint && !simplified) {
          const undo = make('button','Undo','console-change-button');
          undo.type = 'button';
          undo.setAttribute('aria-label',`${name} 변경 ${index+1} Undo`);
          const actions = make('div',null,'console-branch-row-actions');
          const yes = make('button','Confirm Undo','console-change-button console-change-danger');
          const cancel = make('button','Cancel','console-change-button');
          yes.type = cancel.type = 'button';
          const dismiss = ()=>{actions.replaceChildren(undo);undo.focus();};
          undo.addEventListener('click',()=>{actions.replaceChildren(cancel,yes);yes.focus();});
          cancel.addEventListener('click',dismiss);
          yes.addEventListener('click',async()=>{
            yes.disabled = cancel.disabled = true;
            try {
              await call('undo',{id,name,version:stamp,fingerprint:change.fingerprint,block:index});
              await update();
            } catch (error) {
              body.querySelector('.console-change-undo-error')?.remove();
              body.prepend(make('p',error.message,'console-change-undo-error'));
            } finally { yes.disabled = cancel.disabled = false; if (actions.isConnected) dismiss(); }
          });
          actions.append(undo);
          bar.append(actions);
        }
        code.append(bar);
      };
      if (!groups.some(group=>group.kind !== 'same') && (change.added || change.deleted || change.before !== change.after)) addChangeBar(++block);
      for (const {kind,values} of groups) {
        if (kind === 'same') changed = false;
        else if (!changed) {
          changed = true;
          addChangeBar(++block);
        }
        const row = make('div',null,`console-change-${kind}`);
        const markers = values.map(() => {
          if (kind === 'removed') return `− ${oldLine++}`;
          if (kind === 'same') oldLine++;
          return `${kind === 'added' ? '+' : ' '} ${newLine++}`;
        });
        const content = make('pre');
        highlight(content,values.join('\n')+'\n',kind === 'same' ? null : term);
        row.append(make('pre',markers.join('\n')),content);
        code.append(row);
      }
      if (code.childElementCount) body.append(code);
      body.dataset.loaded = 'true';
    } catch (error) {
      if (version !== stamp || session !== id || !body.isConnected) return;
      body.replaceChildren();
      note(error.message);
    } finally { delete body.dataset.loading; }
  }

  function display(keepOpen) {
    const result = summary;
    const git = result?.basis === 'git';
    const ready = Boolean(result?.basis);
    const filtered = filter?.files;
    const names = result?.files.filter(name=>!filtered || filtered.has(name)) ?? [];
    const skip = filter?.skipped ? ` · 코드 검색 미확인 ${filter.skipped}개` : '';
    const omitted = result?.omitted ? ` · 확인 범위 밖 ${result.omitted}개` : '';
    count.hidden = !ready;
    count.textContent = filtered ? `${names.length} / ${result.files.length}` : `${names.length}개`;
    branch.hidden = !git;
    commitToggle.hidden = !git || !result?.files.length;
    if (commitToggle.hidden) commitForm.hidden = true;
    branch.textContent = git ? `Git · ${result.branch ?? '분리된 HEAD'}` : '';
    drawRepositories(result);
    branch.title = '로컬·원격 브랜치 관리';
    searchForm.hidden = !result?.files.length;
    clear.hidden = !filter;
    if (!result?.folder) status.textContent = '변경점을 비교할 작업 폴더를 선택하세요.';
    else if (!ready) status.textContent = `${result.folder} · 세션을 시작하면 비교합니다.`;
    else {
      // Totals: how many files were added, modified and deleted, and the lines added and removed.
      const changes = Object.values(result.changes ?? {});
      const tally = ['added','modified','deleted'].map(kind=>[kind,changes.filter(change=>change.kind === kind).length]).filter(([,n])=>n)
        .map(([kind,n])=>`${kindNames[kind]} ${n}`);
      const plus = changes.reduce((sum,change)=>sum+(change.added ?? 0),0), minus = changes.reduce((sum,change)=>sum+(change.removed ?? 0),0);
      const totals = tally.length ? ` · ${tally.join(' · ')}${plus || minus ? ` · +${plus} −${minus}` : ''}` : '';
      status.textContent = `${result.shown ?? result.folder} · ${git ? 'Git HEAD 기준' : '세션 기준'}${totals}${omitted}${skip}`;
    }
    const fragment = document.createDocumentFragment();
    const id = session;
    const stamp = version;
    if (ready && !names.length) fragment.append(make('p', filtered ? '검색 결과가 없습니다.' : '변경된 파일이 없습니다.','console-change-empty'));
    for (const name of names) {
      const details = make('details');
      details.dataset.name = name;
      const body = make('div',null,'console-file-changes-body');
      const file = make('summary');
      const filename = make('span',null,'console-change-filename');
      highlight(filename,name,filter?.mode !== 'code' ? filter?.query : null);
      const change = result.changes?.[name];
      if (change?.kind) {
        const kind = make('span',kindNames[change.kind],'console-change-kind');
        kind.dataset.kind = change.kind;
        file.append(kind);
      }
      file.append(filename);
      if (change && (change.added || change.removed)) {
        const lines = make('span',null,'console-change-lines');
        lines.append(make('ins',`+${change.added ?? 0}`),make('del',`−${change.removed ?? 0}`));
        file.append(lines);
      }
      details.append(file,body);
      details.addEventListener('toggle',() => {
        if (details.open && !body.dataset.loaded && !body.dataset.loading) void showFile(body,id,name,stamp,filter?.mode !== 'name' ? filter?.query : null);
      });
      details.open = keepOpen.has(name);
      fragment.append(details);
    }
    list.replaceChildren(fragment);
  }

  const openFiles = () => new Set([...list.querySelectorAll('details[open]')].map(item=>item.dataset.name));

  async function search(keepOpen = openFiles()) {
    const marker = ++searchSequence;
    const stamp = version;
    const term = query.value.trim();
    const scope = mode.value;
    if (!term || !stamp) { filter = null; display(keepOpen); return; }
    searchButton.disabled = true;
    try {
      const result = await call('search',{id:session,version:stamp,query:term,mode:scope});
      if (marker !== searchSequence || stamp !== version) return;
      filter = {query:term,mode:scope,files:new Set(result.files),skipped:result.skipped};
      display(keepOpen);
    } catch (error) {
      if (marker === searchSequence && stamp === version) status.textContent = error.message;
    } finally { if (marker === searchSequence) searchButton.disabled = false; }
  }

  function drawRepositories(result) {
    const items = result?.repositories ?? [];
    repositories.hidden = items.length < 2;
    repositories.replaceChildren(...items.map(item=>{
      const option = make('button',null,'console-change-repo');
      option.type = 'button';
      option.setAttribute('role','radio');
      option.setAttribute('aria-checked',String(item.path === result.repository));
      option.title = item.git ? `${item.name} · ${item.branch ?? '분리된 HEAD'}${item.changes === null ? '' : ` · 변경 ${item.changes}개`}` : `${item.name} · 세션 시작 기준 비교`;
      option.append(make('span',item.name,'console-change-repo-name'));
      if (item.git) option.append(make('small',item.branch ?? 'HEAD','console-change-repo-branch'));
      if (item.changes) option.append(make('b',String(item.changes),'console-change-repo-count'));
      option.addEventListener('click',()=>{ if (item.path !== result.repository) void update('select-repository',{repo:item.path}); });
      return option;
    }));
  }

  async function update(action = 'list', extra = {}) {
    const marker = ++sequence;
    const keepOpen = openFiles();
    searchSequence++;
    choose.disabled = refresh.disabled = branch.disabled = true;
    for (const option of repositories.querySelectorAll('button')) option.disabled = true;
    if (action !== 'choose') status.textContent = '파일 변경점 확인 중…';
    try {
      const result = await call(action,{id:session,...extra});
      if (marker !== sequence || !result) return;
      summary = result;
      version = result.version;
      onFolder(result.folder ?? null);
      // Another folder or repository: its own files, so the search and open files start over.
      const other = action === 'choose' || action === 'select-repository';
      if (other) { filter = null; query.value = ''; }
      display(other ? new Set() : keepOpen);
      if (filter && version) await search(keepOpen);
    } catch (error) {
      if (marker !== sequence) return;
      status.textContent = error.message;
      list.replaceChildren();
      version = undefined;
      branch.hidden = searchForm.hidden = true;
    } finally {
      for (const option of repositories.querySelectorAll('button')) option.disabled = false;
      if (marker === sequence) {
        choose.disabled = branch.disabled = searchButton.disabled = false;
        refresh.disabled = !summary?.basis;
      }
    }
  }

  commitToggle.addEventListener('click',()=>{
    commitForm.hidden = !commitForm.hidden;
    if (!commitForm.hidden) commitMessage.focus();
  });
  commitForm.addEventListener('submit',event=>{
    event.preventDefault();
    const message = commitMessage.value.trim();
    if (!message) { commitMessage.focus(); return; }
    void (async()=>{
      commitButton.disabled = true;
      status.textContent = '커밋하는 중…';
      try {
        const result = await call('commit',{id:session,version,message,expectedBranch:summary?.branch ?? null,
          ...(authorFields.hidden ? {} : {authorName:authorName.value,authorEmail:authorEmail.value})});
        authorFields.hidden = true;
        commitMessage.value = '';
        commitForm.hidden = true;
        await update();
        status.textContent = result.message;
      } catch (error) {
        status.textContent = error.message;
        if (/작성자/u.test(error.message)) { authorFields.hidden = false; (authorName.value ? authorEmail : authorName).focus(); }
      }
      finally { commitButton.disabled = false; }
    })();
  });
  commitMessage.addEventListener('keydown',event=>{
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); commitForm.requestSubmit(); }
  });
  choose.addEventListener('click',()=>void update('choose'));
  refresh.addEventListener('click',()=>void update());
  branch.addEventListener('click',()=>void manager.open());
  searchForm.addEventListener('submit',event=>{event.preventDefault();void search();});
  query.addEventListener('input',()=>{if (!query.value && filter) void search();});
  clear.addEventListener('click',()=>{query.value='';void search();query.focus();});
  return {
    element,
    setSession(id, start = false) {
      if (session !== id) {
        session = id;
        version = undefined;
        summary = filter = null;
        query.value = '';
        branch.hidden = searchForm.hidden = true;
        manager.dialog.close();
        list.replaceChildren();
        list.scrollTop = 0;
      }
      return update(start ? 'start' : 'list');
    },
    remove(id) { return call('remove',{id}).catch(()=>{}); },
    // Choosing from the command prompt is the same as 작업 폴더 선택 here: the folder belongs to the session.
    choose() { return update('choose'); },
    folders(ids) { return call('folders',{ids}); },
  };
}

function createBranchesDialog({make,call,refresh}) {
  const dialog = make('dialog',null,'console-branches');
  dialog.setAttribute('aria-label','Git 브랜치 관리');
  const actionButton = (label,handler) => {
    const button = make('button',label,'console-change-button');
    button.type = 'button';
    button.addEventListener('click',handler);
    return button;
  };
  const header = make('header',null,'console-branches-header');
  const title = make('div');
  const current = make('p',null,'console-branches-current');
  title.append(make('h3','Git 브랜치'),current);
  const close = actionButton('Close',()=>dialog.close());
  header.append(title,close);
  const controls = make('div',null,'console-branches-controls');
  const columns = make('div',null,'console-branches-columns');
  const commitsPanel = make('section',null,'console-branch-commits');
  commitsPanel.hidden = true;
  const stashPanel = make('section',null,'console-branch-commits');
  stashPanel.hidden = true;
  const confirm = make('div',null,'console-branches-confirm');
  confirm.hidden = true;
  const status = make('p',null,'console-branches-status');
  status.setAttribute('role','status');
  dialog.append(header,controls,columns,commitsPanel,stashPanel,confirm,status);
  let remotePreference;
  let info;
  let busy = false;
  const clearConfirm = () => { confirm.hidden = true; confirm.replaceChildren(); delete confirm.dataset.kind; };
  const closeCommits = () => { commitsPanel.hidden = true; commitsPanel.replaceChildren(); };
  const closeStashes = () => { stashPanel.hidden = true; stashPanel.replaceChildren(); };
  dialog.addEventListener('close',()=>{clearConfirm();closeCommits();closeStashes();});
  dialog.addEventListener('cancel',event=>{if (busy) event.preventDefault();});

  function lock(value) {
    busy = value;
    controls.inert = columns.inert = commitsPanel.inert = stashPanel.inert = close.disabled = value;
  }

  async function execute(action,input,progress) {
    if (busy) return;
    clearConfirm();
    lock(true);
    status.dataset.state = 'waiting';
    status.textContent = progress;
    try {
      const {message} = await call(action,{...input,expectedBranch:info.branch});
      await refresh();
      info = await call('branches',{});
      status.dataset.state = info.integration ? 'waiting' : 'success';
      status.textContent = message;
      closeCommits();
      render();
      if (!stashPanel.hidden) await drawStashes();
    } catch (error) {
      status.dataset.state = 'error';
      status.textContent = error.message;
      if (/작성자/u.test(error.message) && input.authorName === undefined) askAuthor(action,input,progress);
    } finally { lock(false); }
  }

  // Pull or Merge stopped because the repository has no commit author: ask once, save it, and run the same action again.
  function askAuthor(action,input,progress) {
    clearConfirm();
    const field = (label,type,autocomplete) => {
      const wrap = make('label',null,'console-branches-name');
      const value = make('input');
      value.type = type; value.maxLength = type === 'email' ? 200 : 100; value.autocomplete = autocomplete;
      value.setAttribute('aria-label',label);
      wrap.append(make('span',label),value);
      return {wrap,value};
    };
    const author = field('작성자 이름','text','name'), email = field('이메일','email','email');
    const retry = actionButton('Save & Retry',()=>void execute(action,{...input,authorName:author.value.value,authorEmail:email.value.value},progress));
    const sync = ()=>{ retry.disabled = !author.value.value.trim() || !/^[^\s@<>]+@[^\s@<>]+$/u.test(email.value.value.trim()); };
    for (const item of [author,email]) item.value.addEventListener('input',sync);
    confirm.replaceChildren(author.wrap,email.wrap,make('p','이 저장소의 Git 설정(user.name, user.email)에 저장합니다.'),actionButton('Cancel',clearConfirm),retry);
    confirm.dataset.kind = 'checkout';
    confirm.hidden = false;
    sync();
    confirm.scrollIntoView({block:'nearest'});
    author.value.focus();
  }

  function askDelete(action,item) {
    const remote = action === 'delete-remote';
    const target = remote ? `${item.remote}/${item.name}` : item.name;
    const accept = actionButton('Confirm Delete',()=>void execute(action,{name:item.name,remoteName:item.remote,oid:item.oid},`${target} 삭제 중…`));
    accept.classList.add('console-change-danger');
    const message = remote ? `${target} 원격 브랜치를 삭제합니다. 팀원에게도 반영됩니다.` : `${target} 로컬 브랜치를 삭제합니다.`;
    confirm.replaceChildren(make('p',message),actionButton('Cancel',clearConfirm),accept);
    confirm.hidden = false;
    confirm.scrollIntoView({block:'nearest'});
    accept.focus();
  }

  // Checkout of a remote branch: the local name starts as the remote branch's name and can be changed.
  function askCheckout(item) {
    if (busy) return;
    clearConfirm();
    const field = make('label',null,'console-branches-name');
    const name = make('input');
    name.type = 'text'; name.value = item.name; name.maxLength = 200; name.spellcheck = false;
    name.setAttribute('aria-label','로컬 브랜치 이름');
    field.append(make('span','로컬 브랜치 이름'),name);
    const hint = make('p',null,'console-branches-destination');
    const accept = actionButton('Checkout',()=>{
      const localName = name.value.trim();
      void execute('track',{name:item.name,remoteName:item.remote,localName},`${item.remote}/${item.name} → ${localName} 체크아웃 중…`);
    });
    const sync = ()=>{
      const value = name.value.trim();
      const taken = info.local.some(entry=>entry.name === value);
      const invalid = !value || /[\x00-\x20\x7f~^:?*[\\]/u.test(value) || value.startsWith('-') || value.endsWith('/') || value.endsWith('.lock') || value.includes('..');
      accept.disabled = taken || invalid;
      hint.textContent = !value ? '브랜치 이름을 입력하세요.' : taken ? `로컬 브랜치 ${value}이(가) 이미 있습니다. 다른 이름을 입력하세요.`
        : invalid ? '브랜치 이름에는 공백과 ~ ^ : ? * [ \\ 를 쓸 수 없습니다.' : `${item.remote}/${item.name}을(를) 추적하는 로컬 브랜치 ${value}을(를) 만들고 전환합니다.`;
    };
    name.addEventListener('input',sync);
    name.addEventListener('keydown',event=>{
      if (event.key === 'Enter' && !accept.disabled) { event.preventDefault(); accept.click(); }
      if (event.key === 'Escape') { event.preventDefault(); clearConfirm(); }
    });
    confirm.replaceChildren(field,hint,actionButton('Cancel',clearConfirm),accept);
    confirm.dataset.kind = 'checkout';
    confirm.hidden = false;
    sync();
    confirm.scrollIntoView({block:'nearest'});
    name.focus(); name.select();
  }

  async function showCommits(item) {
    if (busy) return;
    clearConfirm(); closeCommits(); closeStashes(); lock(true);
    status.dataset.state = 'waiting'; status.textContent = '커밋을 확인 중입니다.';
    try {
      const plan = await call('commits',{name:item.name,remoteName:item.remote});
      const source = item.remote ? `${item.remote}/${item.name}` : item.name;
      const hasMerges = plan.commits.some(commit=>commit.merge);
      const head = make('header');
      head.append(make('h4',`${source} → ${info.branch}`),actionButton('Close Commits',closeCommits));
      const modes = make('select');
      modes.setAttribute('aria-label','커밋 적용 방식');
      for (const [value,label] of [['merge','Merge'],['merge-selected','Merge Selected'],['cherry-pick','Cherry-pick']]) {
        const option = Object.assign(make('option',label),{value});
        if (value === 'merge-selected' && hasMerges) option.disabled = true;
        modes.append(option);
      }
      const help = make('p',null,'console-branches-destination');
      const list = make('div',null,'console-branch-commit-list');
      const selections = plan.commits.map(commit=>{
        const row = make('label');
        const pick = make('input');
        pick.type = 'checkbox'; pick.value = commit.oid;
        row.append(pick,make('code',commit.oid.slice(0,8)),make('span',commit.subject || '(제목 없음)'));
        if (commit.merge) row.append(make('span','Merge commit','console-change-count'));
        list.append(row);
        return {pick,commit};
      });
      const apply = actionButton('Merge',()=>{
        const selected = selections.filter(item=>item.pick.checked).map(item=>item.commit.oid);
        void execute(modes.value,{planId:plan.id,commits:selected},`${modes.selectedOptions[0].textContent} 실행 중…`);
      });
      const form = make('div',null,'console-branches-toolbar');
      form.append(modes,apply);
      commitsPanel.replaceChildren(head,form,help,list);
      if (!plan.commits.length) list.append(make('p','현재 브랜치에 없는 커밋이 없습니다.','console-change-empty'));
      const sync = reset=>{
        const mode = modes.value;
        for (const {pick,commit} of selections) {
          pick.hidden = mode === 'merge';
          pick.disabled = mode === 'merge' || commit.merge;
          if (reset) pick.checked = mode === 'merge-selected' && !commit.merge;
        }
        apply.textContent = modes.selectedOptions[0].textContent;
        apply.disabled = !plan.commits.length || (mode !== 'merge' && !selections.some(item=>item.pick.checked));
        if (mode === 'merge-selected') help.textContent = '제외할 커밋의 체크를 해제하세요. 선택된 커밋만 새 커밋으로 기록합니다.';
        else if (mode === 'cherry-pick') help.textContent = '적용할 일반 커밋을 체크하세요.';
        else help.textContent = hasMerges ? '병합 커밋을 포함한 이 브랜치는 전체 Merge를 지원합니다. 일반 커밋은 Cherry-pick에서 고를 수 있습니다.' : '원본 브랜치의 모든 변경을 현재 브랜치에 병합합니다.';
      };
      modes.addEventListener('change',()=>sync(true));
      list.addEventListener('change',()=>sync(false));
      sync(true);
      commitsPanel.hidden = false;
      status.textContent = '';
    } catch (error) {
      status.dataset.state = 'error'; status.textContent = error.message;
    } finally {
      lock(false);
      if (!commitsPanel.hidden) { commitsPanel.scrollIntoView({block:'nearest'}); commitsPanel.querySelector('select')?.focus(); }
    }
  }

  async function drawStashes() {
    const entries = await call('stashes',{});
    const heading = make('header');
    heading.append(make('h4','Git Stash'),actionButton('Close Stash',()=>{clearConfirm();closeStashes();}));
    const label = make('input');
    label.type = 'text'; label.maxLength = 120; label.placeholder = '보관 이름 (선택)';
    label.setAttribute('aria-label','Stash 이름');
    const option = (text,checked) => {
      const field = make('label');
      const toggle = make('input'); toggle.type = 'checkbox'; toggle.checked = checked;
      field.append(toggle,make('span',text));
      return {field,toggle};
    };
    const untracked = option('미추적 파일 포함',false);
    const restoreIndex = option('스테이징 상태 복원',true);
    const save = actionButton('Save Stash',()=>void execute('stash-save',{label:label.value,untracked:untracked.toggle.checked},'변경을 Stash에 보관하는 중…'));
    save.disabled = Boolean(info.integration);
    const toolbar = make('div',null,'console-stash-toolbar');
    toolbar.append(label,untracked.field,save);
    const list = make('div',null,'console-branch-commit-list');
    for (const entry of entries) {
      const row = make('div',null,'console-branch-row');
      const desc = make('span',`${entry.ref} · ${entry.message}`);
      const run = kind=>void execute(`stash-${kind}`,{ref:entry.ref,oid:entry.oid,restoreIndex:restoreIndex.toggle.checked},`${entry.ref} 처리 중…`);
      const apply = actionButton('Apply',()=>run('apply'));
      const pop = actionButton('Pop',()=>run('pop'));
      const drop = actionButton('Drop',()=>{
        const yes = actionButton('Confirm Drop',()=>run('drop'));
        yes.classList.add('console-change-danger');
        confirm.replaceChildren(make('p',`${entry.ref}에 보관한 변경을 삭제합니다.`),actionButton('Cancel',clearConfirm),yes);
        confirm.hidden = false; confirm.scrollIntoView({block:'nearest'}); yes.focus();
      });
      drop.classList.add('console-change-danger');
      apply.disabled = pop.disabled = drop.disabled = Boolean(info.integration);
      const actions = make('div',null,'console-branch-row-actions');
      actions.append(apply,pop,drop);
      row.append(desc,actions); list.append(row);
    }
    if (!entries.length) list.append(make('p','보관한 변경이 없습니다.','console-change-empty'));
    stashPanel.replaceChildren(heading,toolbar,restoreIndex.field,list);
    stashPanel.hidden = false;
  }

  function render() {
    const {branch,local,remote,remotes} = info;
    const active = local.find(item=>item.name === branch);
    current.textContent = `현재 브랜치  ${branch ?? '분리된 HEAD'}`;
    const chosen = remotes.includes(remotePreference) ? remotePreference :
      (remotes.includes(active?.upstream) ? active.upstream : remotes.includes('origin') ? 'origin' : remotes[0]);
    const select = make('select');
    select.setAttribute('aria-label','원격 저장소');
    for (const name of remotes) select.append(Object.assign(make('option',name),{value:name}));
    if (chosen) select.value = chosen;
    else select.append(make('option','연결된 원격 없음'));
    select.disabled = !chosen;
    select.addEventListener('change',()=>{remotePreference=select.value;clearConfirm();closeCommits();render();controls.querySelector('select').focus();});
    const fetchButton = actionButton('Fetch',()=>void execute('fetch',{remoteName:chosen},`${chosen} 브랜치를 가져오는 중…`));
    fetchButton.disabled = !chosen;
    const pushName = active?.upstream === chosen ? active?.upstreamBranch ?? branch : branch;
    const pushButton = actionButton('Push',()=>void execute('push',{remoteName:chosen,name:pushName},`${chosen}/${pushName}에 푸시 중…`));
    pushButton.disabled = !chosen || !active || Boolean(info.integration);
    const tracked = Boolean(active?.upstreamBranch && remotes.includes(active.upstream));
    const pullRemote = tracked ? active.upstream : chosen;
    const pullName = tracked ? active.upstreamBranch : branch;
    const pullButton = actionButton('Pull',()=>void execute('pull',{remoteName:pullRemote,name:pullName},`${pullRemote}/${pullName}에서 가져오는 중…`));
    pullButton.disabled = !active || Boolean(info.integration) || !(tracked || remote.some(item=>item.remote === chosen && item.name === branch));
    controls.replaceChildren();
    const toolbar = make('div',null,'console-branches-toolbar');
    const stashButton = actionButton('Stash',async()=>{
      if (busy) return;
      clearConfirm(); closeCommits(); lock(true);
      try { await drawStashes(); status.textContent = ''; }
      catch (error) { status.dataset.state = 'error'; status.textContent = error.message; }
      finally { lock(false); if (!stashPanel.hidden) stashPanel.scrollIntoView({block:'nearest'}); }
    });
    toolbar.append(select,fetchButton,pullButton,pushButton,stashButton);
    controls.append(toolbar);
    const destination = [];
    if (!pullButton.disabled) destination.push(`Pull ${pullRemote}/${pullName}`);
    if (!pushButton.disabled) destination.push(`Push ${chosen}/${pushName}`);
    if (destination.length) controls.append(make('p',destination.join(' · '),'console-branches-destination'));
    if (info.integration) {
      const {kind,conflicts} = info.integration;
      const progress = make('div',null,'console-branch-integration');
      if (kind === 'other') progress.append(make('p','다른 Git 작업이 진행 중입니다. 해당 작업을 마친 뒤 브랜치 화면을 다시 여세요.'));
      else {
        progress.append(make('p',`${kind === 'merge' ? 'Merge' : 'Cherry-pick'} 진행 중`));
        if (conflicts.length) progress.append(make('p',`충돌 파일 ${conflicts.join(', ')} · 파일에서 충돌 표시(<<<<<<< ======= >>>>>>>)를 정리하고 저장한 뒤 Continue를 누르세요.`));
        const actions = make('div',null,'console-branches-toolbar');
        actions.append(actionButton('Continue',()=>void execute('continue',{},'Git 작업을 재개하는 중…')));
        if (kind === 'cherry-pick') actions.append(actionButton('Skip',()=>void execute('skip',{},'현재 커밋을 건너뛰는 중…')));
        actions.append(actionButton('Abort',()=>void execute('abort',{},'Git 작업을 되돌리는 중…')));
        progress.append(actions);
      }
      controls.append(progress);
    }

    const localPane = make('section'), remotePane = make('section');
    const seen = remote.filter(item=>item.remote === chosen);
    localPane.append(make('h4',`로컬 브랜치 · ${local.length}`));
    remotePane.append(make('h4',`원격 브랜치 · ${seen.length}`));
    function row(item,remoteBranch) {
      const line = make('div',null,'console-branch-row');
      const label = make('span',item.name);
      label.title = item.name;
      const activeRow = !remoteBranch && item.name === branch;
      if (activeRow) {
        line.dataset.current = 'true';
        line.append(label,make('span','현재','console-change-count'));
      } else {
        const activate = remoteBranch ? actionButton('Checkout',()=>askCheckout(item))
          : actionButton('Switch',()=>void execute('switch',{name:item.name},`${item.name} 브랜치로 전환 중…`));
        activate.disabled = Boolean(info.integration);
        activate.setAttribute('aria-label',`${remoteBranch ? item.remote+'/'+item.name+' Checkout' : item.name+' Switch'}`);
        const inspect = actionButton('Commits',()=>void showCommits(item));
        inspect.disabled = !active || Boolean(info.integration);
        inspect.setAttribute('aria-label',`${item.remote ? item.remote+'/' : ''}${item.name} Commits`);
        const remove = actionButton('Delete',()=>askDelete(remoteBranch ? 'delete-remote' : 'delete-local',item));
        remove.disabled = Boolean(info.integration);
        remove.classList.add('console-change-danger');
        remove.setAttribute('aria-label',`${remoteBranch ? '원격' : '로컬'} 브랜치 ${item.name} 삭제`);
        const buttons = make('div',null,'console-branch-row-actions');
        buttons.append(activate,inspect,remove);
        line.append(label,buttons);
      }
      return line;
    }
    for (const item of local) localPane.append(row(item,false));
    for (const item of seen) remotePane.append(row(item,true));
    if (!local.length) localPane.append(make('p','첫 커밋을 만들면 브랜치가 표시됩니다.','console-change-empty'));
    if (!seen.length) remotePane.append(make('p',chosen ? 'Fetch를 눌러 원격 브랜치를 가져오세요.' : 'Git에 등록한 원격 저장소가 여기에 표시됩니다.','console-change-empty'));
    columns.replaceChildren(localPane,remotePane);
  }

  return {
    dialog,
    async open() {
      if (dialog.open) return;
      dialog.showModal();
      controls.replaceChildren(); columns.replaceChildren(); current.textContent = '';
      status.dataset.state = 'waiting'; status.textContent = '브랜치 정보를 확인 중…';
      lock(true);
      try {
        info = await call('branches',{});
        render();
        status.textContent = '';
      } catch (error) {
        status.dataset.state = 'error'; status.textContent = error.message;
      } finally { lock(false); close.focus(); }
    },
  };
}
