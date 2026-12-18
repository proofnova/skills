import {announce,toast} from './toast.mjs';
import {materialIcon,materialIcons} from './appearance.mjs';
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

// Line icons drawn like the app's other icons (24px grid, current color), so a button reads as an icon, not a character.
const linePaths = {refresh: ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 4v7h-7'], back: ['M15 5l-7 7 7 7'], forward: ['M9 5l7 7-7 7'],
  // 변경 파일 목록 복사: two sheets.
  copy: ['M9 9h10v11H9z', 'M5 15V4h10'],
  // 전체 파일 (unfold: chevrons apart) and 변경점만 (fold: chevrons together).
  unfold: ['M7 9l5-5 5 5', 'M7 15l5 5 5-5'], fold: ['M7 4l5 5 5-5', 'M7 20l5-5 5 5']};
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

const byteSize = bytes => bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : bytes >= 1024 ? Math.round(bytes / 1024) + ' KB' : bytes + ' B';

// onFolder(folder) reports the work folder of the shown session whenever it is listed or chosen.
const kindNames = {added:'추가',modified:'수정',deleted:'삭제'};

// The paths of changed files, one per line (folder/name.ext, as the list shows them), for a PR/MR description.
export const pathList = names => [...new Set(names.filter(name => typeof name === 'string' && name))].join('\n');
async function copyPaths(document,names,what,post) {
  const text = pathList(names);
  if (!text) { toast('복사할 파일이 없습니다.'); return false; }
  let done = false;
  // The app's clipboard first (the page's own may be refused), then the page's, then a selected text box.
  try { done = (await post('/api/clipboard/write',{text}))?.copied === true; } catch {}
  if (!done) try { await document.defaultView.navigator.clipboard.writeText(text); done = true; }
  catch {
    // Without clipboard access: a hidden text box copied the old way.
    const box = document.createElement('textarea');
    box.value = text; box.setAttribute('readonly',''); box.style.position = 'fixed'; box.style.opacity = '0';
    document.body.append(box); box.select();
    try { done = document.execCommand('copy'); } catch {}
    box.remove();
  }
  toast(done ? `${what} ${text.split('\n').length}개의 경로를 복사했습니다.` : '복사하지 못했습니다.');
  return done;
}
const copyButton = (document,label,names,post) => {
  const control = document.createElement('button');
  control.type = 'button';
  control.className = 'console-change-button console-copy-paths';
  control.title = label + ' (경로/파일명.확장자, 한 줄에 하나)';
  control.setAttribute('aria-label',label);
  control.append(lineIcon(document,'copy'));
  control.addEventListener('click',event=>{ event.preventDefault(); event.stopPropagation(); void copyPaths(document,names(),'변경 파일',post); });
  return control;
};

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
  // 변경 파일 목록 복사: every file of the list (changed, added, deleted) as path/name.ext, one per line.
  const copyChanges = copyButton(document,'변경 파일 목록 복사',()=>summary?.files ?? [],post);
  copyChanges.hidden = true;
  title.append(titleIcon,make('h3','Git 및 파일 변경점'),count,copyChanges);
  // Branch (opens the branch manager), whether a Pull or Push is due, Commit and refresh, on the right of the title.
  const branch = make('button',null,'console-change-branch');
  // Pull (commits on the remote) and Push (commits here), each with its count; a click does it with the branch's upstream.
  const syncButton = kind => {
    const control = make('button',null,'console-change-sync');
    control.dataset.kind = kind;
    control.append(make('span',kind === 'pull' ? 'Pull' : 'Push'),make('b',null,'console-change-sync-count'));
    return control;
  };
  const pullNow = syncButton('pull'), pushNow = syncButton('push');
  const choose = make('button','작업 폴더 선택','console-change-button');
  const refresh = make('button',null,'console-change-button console-change-refresh');
  refresh.append(lineIcon(document,'refresh'));
  refresh.title = '새로고침';
  refresh.setAttribute('aria-label','새로고침');
  choose.type = refresh.type = branch.type = pullNow.type = pushNow.type = 'button';
  branch.hidden = pullNow.hidden = pushNow.hidden = true;
  // Commit the folder's changes with a message.
  const commitToggle = make('button','Commit','console-change-button console-change-primary console-commit-toggle');
  commitToggle.type = 'button';
  commitToggle.hidden = true;
  const commitForm = make('form',null,'console-commit-form');
  const commitMessage = make('textarea');
  commitMessage.rows = 2; commitMessage.maxLength = 4000;
  commitMessage.placeholder = 'Commit 메시지 (예: 장바구니 합계에 수량 반영)';
  commitMessage.setAttribute('aria-label','Commit 메시지');
  const commitButton = make('button','Commit','console-change-button console-change-primary');
  commitButton.type = 'submit';
  // Shown when the repository has no Git author yet.
  const authorFields = make('div',null,'console-commit-author');
  const authorName = make('input'), authorEmail = make('input');
  authorName.placeholder = '작성자 이름'; authorName.maxLength = 100; authorName.setAttribute('aria-label','Commit 작성자 이름');
  authorEmail.placeholder = '작성자 이메일'; authorEmail.type = 'email'; authorEmail.maxLength = 200; authorEmail.setAttribute('aria-label','Commit 작성자 이메일');
  authorFields.append(authorName,authorEmail);
  authorFields.hidden = true;
  // What the commit takes: every change, or the files picked in the list (선택 Commit).
  const commitScope = make('p',null,'console-commit-scope');
  let commitPicked = null;
  const openCommit = (names = null) => {
    commitPicked = names?.length ? [...names] : null;
    commitScope.textContent = commitPicked ? `고른 파일 ${commitPicked.length}개만 Commit합니다.` : '변경 전부를 Commit합니다.';
    commitButton.textContent = commitPicked ? `선택 Commit (${commitPicked.length})` : 'Commit';
    commitForm.hidden = false;
    commitMessage.focus();
  };
  commitForm.append(commitScope,commitMessage,authorFields,commitButton);
  commitForm.hidden = true;
  // After a commit: Push now? (asked in a popup; 나중에 leaves it for the Push button).
  const pushAsk = make('dialog',null,'console-picker console-delete-dialog console-push-ask');
  pushAsk.setAttribute('aria-label','Push 확인');
  const pushAskText = make('p',null,'console-note');
  const pushAskHeader = make('header',null,'console-picker-header');
  pushAskHeader.append(make('h2','Push 할까요?'));
  const pushAskBody = make('div',null,'console-delete-body');
  // The commits not on the remote yet, newest first: a pick is "up to" a commit (Git sends a commit with the ones
  // before it), so checking one checks the older ones and unchecking one unchecks the newer ones.
  const pushCommits = make('ol',null,'console-push-commits');
  pushAskBody.append(pushAskText,pushCommits);
  const pushAskActions = make('footer',null,'console-picker-actions');
  const pushLater = make('button','나중에','button quiet');
  const pushYes = make('button','Push','button primary');
  pushLater.type = pushYes.type = 'button';
  let pushList = [];
  const pushChecks = () => [...pushCommits.querySelectorAll('input[type=checkbox]')];
  const pushCount = () => {
    const count = pushChecks().filter(box=>box.checked).length;
    pushYes.disabled = pushList.length > 0 && !count;
    pushYes.textContent = !pushList.length ? 'Push' : count === pushList.length ? `Commit ${count}개 모두 Push` : `Commit ${count}개 Push`;
    return count;
  };
  pushLater.addEventListener('click',()=>pushAsk.close());
  pushYes.addEventListener('click',()=>{
    const count = pushCount();
    pushAsk.close();
    // All of them: the branch itself; fewer: up to the newest one checked (the oldest `count` commits).
    void syncWith('push',pushList.length && count < pushList.length ? {upTo:pushList[pushList.length - count].oid} : {});
  });
  pushAskActions.append(pushLater,pushYes);
  pushAsk.append(pushAskHeader,pushAskBody,pushAskActions);
  async function askPush(message = '',branch = summary?.branch ?? null) {
    pushAskText.textContent = `${message ? message + '\n' : ''}${branch ? `${branch} 브랜치를` : '이 브랜치를'} 원격 저장소에 Push 할까요?`;
    pushList = [];
    pushCommits.replaceChildren(make('li','올릴 Commit을 읽는 중…','console-note'));
    if (!pushAsk.isConnected) element.append(pushAsk);
    pushAsk.showModal();
    pushYes.focus();
    pushCount();
    try {
      const info = await call('unpushed',{id:session,version});
      pushList = info.commits ?? [];
      if (!pushList.length) { pushCommits.replaceChildren(make('li','원격에 없는 Commit이 없습니다.','console-note')); pushCount(); return; }
      pushCommits.replaceChildren(...pushList.map((commit,index)=>{
        const row = make('li',null,'console-push-commit');
        const box = make('input');
        box.type = 'checkbox'; box.checked = true;
        box.setAttribute('aria-label',`${commit.subject} Push`);
        box.addEventListener('change',()=>{
          // Checked: it and every older one; unchecked: it and every newer one.
          pushChecks().forEach((other,at)=>{ if (box.checked ? at > index : at < index) other.checked = box.checked; });
          pushCount();
        });
        const label = make('label');
        label.append(box,make('code',commit.oid.slice(0,7)),make('span',commit.subject),make('small',`${commit.author} · ${new Date(commit.time).toLocaleString('ko-KR')}`));
        // What the commit changed, read when opened (the files and their lines).
        const filesToggle = make('button','바뀐 파일 보기','console-change-button console-change-file-action console-push-files-toggle');
        filesToggle.type = 'button';
        filesToggle.setAttribute('aria-expanded','false');
        const files = make('div',null,'console-push-files');
        files.hidden = true;
        filesToggle.addEventListener('click',async()=>{
          files.hidden = !files.hidden;
          filesToggle.setAttribute('aria-expanded',String(!files.hidden));
          filesToggle.textContent = files.hidden ? '바뀐 파일 보기' : '바뀐 파일 닫기';
          if (files.hidden || files.dataset.loaded) return;
          files.replaceChildren(make('p','바뀐 파일을 읽는 중…','console-stash-note'));
          try {
            const info = await call('unpushed-files',{id:session,version,oid:commit.oid});
            const added = info.files.reduce((sum,file)=>sum + (file.added ?? 0),0), deleted = info.files.reduce((sum,file)=>sum + (file.deleted ?? 0),0);
            const list = make('ul',null,'console-history-files');
            for (const file of info.files) {
              const item = make('li');
              const kind = make('span',statusNames[file.status] ?? file.status,'console-change-chip console-change-chip-'+({A:'added',D:'deleted'}[file.status] ?? 'modified'));
              const name = make('code',file.from ? `${file.from} → ${file.path}` : file.path);
              name.title = name.textContent;
              item.append(kind,name,make('small',file.binary ? '바이너리' : `+${file.added ?? 0} −${file.deleted ?? 0}`,'console-history-lines'));
              list.append(item);
            }
            if (!info.files.length) list.append(make('li','바뀐 파일이 없습니다.'));
            const body = info.message.split('\n').slice(1).join('\n').trim();
            files.replaceChildren(make('p',`바뀐 파일 ${info.total}개 · +${added} −${deleted}`,'console-stash-note'),...(body ? [make('pre',body,'console-history-message')] : []),list);
            files.dataset.loaded = 'true';
          } catch (error) { files.replaceChildren(make('p',error.message,'console-stash-note')); }
        });
        row.append(label,filesToggle,files);
        return row;
      }));
      pushCount();
    } catch (error) { pushCommits.replaceChildren(make('li',error.message,'console-note')); pushList = []; pushCount(); }
  }
  // The work folder is chosen with the command prompt's folder button; this panel has no button of its own for it.
  // Stash: changes put aside for a while (and back), with the number kept.
  const stashToggle = make('button',null,'console-change-button console-stash-toggle');
  stashToggle.type = 'button';
  stashToggle.hidden = true;
  stashToggle.setAttribute('aria-expanded','false');
  const stashPanel = make('section',null,'console-stash');
  stashPanel.setAttribute('aria-label','Stash');
  stashPanel.hidden = true;
  const tools = make('div',null,'console-change-tools');
  // PR (GitHub) / MR (GitLab): the open ones and a new one for the current branch.
  const reviewToggle = make('button',null,'console-change-button console-review-toggle');
  reviewToggle.type = 'button';
  reviewToggle.hidden = true;
  reviewToggle.setAttribute('aria-expanded','false');
  const reviewPanel = make('section',null,'console-stash console-review');
  reviewPanel.setAttribute('aria-label','PR/MR');
  reviewPanel.hidden = true;
  // The label (PR, MR or PR/MR), the number open once read, and which repository and branch the panel shows.
  let reviewLabel = null, reviewCount = null, reviewFor, reviewShown, reviewBusy = false;
  // 무시: the .gitignore patterns, typed in directly.
  const ignoreToggle = make('button','무시','console-change-button console-review-toggle');
  ignoreToggle.type = 'button';
  ignoreToggle.hidden = true;
  ignoreToggle.title = '무시할 파일 패턴을 .gitignore에 등록합니다.';
  ignoreToggle.setAttribute('aria-expanded','false');
  const ignorePanel = make('form',null,'console-ignore');
  ignorePanel.setAttribute('aria-label','무시 (.gitignore)');
  ignorePanel.hidden = true;
  tools.append(branch,pullNow,pushNow,stashToggle,reviewToggle,ignoreToggle,commitToggle,refresh);
  heading.append(title,tools);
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
  // 선택 폐기 · 전부 폐기 (drawDiscardBar): the files picked, what the list can discard, and the list's version.
  const discardBar = make('div',null,'console-discard-bar');
  discardBar.hidden = true;
  const selected = new Set();
  let discardable = new Map(), discardStamp = null, discardGit = false;
  // Several Git repositories inside the work folder: one switch per repository (its branch and number of changes);
  // the chosen one is shown below.
  const repositories = make('div',null,'console-change-repos');
  repositories.setAttribute('role','radiogroup');
  repositories.setAttribute('aria-label','Git 저장소 선택');
  repositories.hidden = true;
  element.append(heading,repositories,status,commitForm,stashPanel,reviewPanel,ignorePanel,searchForm,discardBar,list);
  let session = null;
  let sequence = 0;
  let searchSequence = 0;
  let version;
  let summary;
  // Whole files or only the changes (with a few lines around them) in the file comparisons.
  let wholeFile = false;
  let filter;

  // Reading the change list and the sessions' folders refreshes what is shown: not covered by the loading screen
  // (switching sessions and pages stays quick); actions (commit, push, pull …) are.
  // Reading (list, folders, history) and choosing a folder never cover the screen: the folder dialog is the only
  // wait, and what follows shows in the panel while the rest of the app stays usable.
  const call = (action,input) => post('/api/local-changes/'+action,input,['list','repositories','folders','history','history-files','choose','start'].includes(action)?{background:true}:undefined);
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

  // A text file's comparison (before → after): 변경점만 / 전체 파일, folded unchanged lines and line numbers, with Undo per
  // block when the change carries a fingerprint (the Git panel's own files). The PR/MR changes use it too.
  function drawText(body, change, {name, term = null, id = null, stamp = null, toggle = true} = {}) {
    const note = (message) => body.append(make('p',message,'console-file-changes-status'));
    const {groups,simplified} = compareLines(change.before,change.after);
    if (change.deleted) note('삭제된 파일 · 이전 내용');
    else if (change.added) note('추가된 파일');
    if (!change.added && !change.deleted && change.before !== change.after &&
        !groups.some(group=>group.kind !== 'same')) note('줄바꿈 형식 또는 마지막 줄바꿈이 변경되었습니다.');
    if (simplified) note('변경 범위가 커서 일부 줄을 묶어 표시합니다.');
    if (!groups.length) note('빈 파일');
    // 변경점만: the changed lines with a few lines around them; long unchanged stretches fold into one row that opens
    // on a click. 전체 파일: every line. The choice stays for the files opened next.
    const contextLines = 3;
    const view = make('div',null,'console-change-view');
    view.setAttribute('role','radiogroup');
    view.setAttribute('aria-label','변경 보기 방식');
    const modes = [['changes','변경점만'],['whole','전체 파일']].map(([value,label])=>{
      const option = make('button',label,'console-change-view-option');
      option.type = 'button';
      option.setAttribute('role','radio');
      option.addEventListener('click',()=>{ if (wholeFile !== (value === 'whole')) { wholeFile = value === 'whole'; render(); } });
      return [value,option];
    });
    view.append(...modes.map(([,option])=>option));
    if (toggle && groups.some(group=>group.kind === 'same')) body.append(view);
    let code = null;
    const render = ()=>{
      for (const [value,option] of modes) option.setAttribute('aria-checked',String((value === 'whole') === wholeFile));
      const next = build();
      if (code) code.replaceWith(next); else if (next.childElementCount) body.append(next);
      code = next;
    };
    const build = ()=>{
    const code = make('div',null,'console-file-changes-code');
    code.tabIndex = 0;
    code.setAttribute('aria-label',wholeFile ? '파일 내용 및 변경된 줄' : '변경된 줄과 주변 줄');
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
    // Rows of lines; the line numbers count every line, shown or folded.
    const lines = (kind,values)=>{
      const row = make('div',null,`console-change-${kind}`);
      const markers = values.map(() => {
        if (kind === 'removed') return `− ${oldLine++}`;
        if (kind === 'same') oldLine++;
        return `${kind === 'added' ? '+' : ' '} ${newLine++}`;
      });
      const content = make('pre');
      highlight(content,values.join('\n')+'\n',kind === 'same' ? null : term);
      row.append(make('pre',markers.join('\n')),content);
      return row;
    };
    groups.forEach(({kind,values},index)=>{
      if (kind === 'same') changed = false;
      else if (!changed) {
        changed = true;
        addChangeBar(++block);
      }
      const head = index === 0 ? 0 : contextLines, tail = index === groups.length - 1 ? 0 : contextLines;
      if (kind !== 'same' || wholeFile || values.length <= head + tail + 1) { code.append(lines(kind,values)); return; }
      if (head) code.append(lines(kind,values.slice(0,head)));
      const hidden = lines(kind,values.slice(head,values.length - tail));
      const fold = make('button',`⋯ 같은 줄 ${values.length - head - tail}개 · 펼치기`,'console-change-fold');
      fold.type = 'button';
      fold.addEventListener('click',()=>fold.replaceWith(hidden));
      code.append(fold);
      if (tail) code.append(lines(kind,values.slice(values.length - tail)));
    });
    return code;
    };
    render();
    body.dataset.loaded = 'true';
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
      // A large log: its last lines (from 256 KB before its end), newest at the bottom.
      if (change.log) {
        note(`로그 파일 · ${byteSize(change.size)}${change.partial ? ' · 마지막 부분만 표시' : ''}`);
        const tail = make('pre',null,'console-change-log-tail');
        highlight(tail,change.tail,term);
        tail.tabIndex = 0;
        tail.setAttribute('aria-label',`${name} 마지막 부분`);
        body.append(tail);
        body.dataset.loaded = 'true';
        requestAnimationFrame(()=>{ tail.scrollTop = tail.scrollHeight; });
        return;
      }
      // An image: its earlier and current pictures side by side (an SVG is shown as a picture, never run).
      if (change.image) {
        const pictures = make('div',null,'console-change-images');
        const figure = (title,data,bytes,kind)=>{
          const item = make('figure',null,'console-change-image');
          item.dataset.kind = kind;
          if (data) {
            const picture = document.createElement('img');
            picture.alt = `${name} ${title}`;
            picture.src = `data:${change.mime};base64,${data}`;
            picture.addEventListener('error',()=>picture.replaceWith(make('p','이미지를 표시할 수 없습니다.','console-change-empty')),{once:true});
            item.append(picture);
          } else item.append(make('p',kind === 'before' && !change.beforeKept ? '세션 기준 비교라 이전 이미지를 보관하지 않습니다.' : '없음','console-change-empty'));
          item.append(make('figcaption',`${title}${bytes ? ' · ' + byteSize(bytes) : ''}`));
          return item;
        };
        if (!change.added) pictures.append(figure('이전',change.before,change.beforeSize,'before'));
        if (!change.deleted) pictures.append(figure(change.added ? '추가된 이미지' : '이후',change.after,change.afterSize,'after'));
        else pictures.append(figure('삭제됨',null,null,'after'));
        body.append(pictures);
        body.dataset.loaded = 'true';
        return;
      }
      drawText(body,change,{name,term,id,stamp});
    } catch (error) {
      if (version !== stamp || session !== id || !body.isConnected) return;
      body.replaceChildren();
      note(error.message);
    } finally { delete body.dataset.loading; }
  }

  let toldGitMissing = false;
  function display(keepOpen) {
    const result = summary;
    if (result?.gitMissing && !toldGitMissing) {
      toldGitMissing = true;
      toast('이 PC에서 Git을 찾지 못해 Git 기능 없이 파일 변경만 비교합니다. Git을 설치하면 1분 안에 Git 기준으로 바뀝니다.', 'info');
    }
    const git = result?.basis === 'git';
    const ready = Boolean(result?.basis);
    const filtered = filter?.files;
    const names = result?.files.filter(name=>!filtered || filtered.has(name)) ?? [];
    const skip = filter?.skipped ? ` · 코드 검색 미확인 ${filter.skipped}개` : '';
    const omitted = result?.omitted ? ` · 확인 범위 밖 ${result.omitted}개` : '';
    count.hidden = !ready;
    copyChanges.hidden = !ready || !result?.files.length;
    count.textContent = filtered ? `${names.length} / ${result.files.length}` : `${names.length}개`;
    branch.hidden = !git;
    commitToggle.hidden = !git || !result?.files.length;
    if (commitToggle.hidden) commitForm.hidden = true;
    // A Pull is due when the branch is behind its upstream; ahead means commits to Push.
    const gap = git ? result.upstream : null;
    branch.textContent = git ? `⎇ ${result.branch ?? '분리된 HEAD'}` : '';
    // ↓ commits on the remote to Pull, ↑ commits here to Push; a click opens the branch manager to do it.
    stashToggle.hidden = !git;
    stashToggle.replaceChildren(make('span','Stash'),...(result?.stashes ? [make('b',String(result.stashes),'console-change-sync-count')] : []));
    stashToggle.title = result?.stashes ? `보관한 변경 ${result.stashes}개 · 지금 변경을 잠시 치워 둘 수도 있습니다.` : '지금 변경을 잠시 치워 둡니다 (Stash).';
    if (!git) { stashPanel.hidden = true; stashToggle.setAttribute('aria-expanded','false'); }
    // Pull and Push are always there for a Git repository; the number (and the color) only when something is due.
    pullNow.hidden = pushNow.hidden = !git;
    pullNow.lastChild.textContent = gap?.behind ? String(gap.behind) : '';
    pushNow.lastChild.textContent = gap?.ahead ? String(gap.ahead) : '';
    pullNow.toggleAttribute('data-due',Boolean(gap?.behind));
    pushNow.toggleAttribute('data-due',Boolean(gap?.ahead));
    pullNow.title = gap?.behind ? `원격의 새 Commit ${gap.behind}개를 Pull합니다.` : gap ? '원격에서 새 Commit을 가져옵니다 (Pull).' : '연결된 원격 브랜치가 없습니다. 브랜치 관리에서 고릅니다.';
    pushNow.title = gap?.ahead ? `아직 Push하지 않은 Commit ${gap.ahead}개를 Push합니다.` : gap ? '올릴 Commit이 없습니다. 눌러서 원격과 맞춰 볼 수 있습니다 (Push).' : '원격에 이 브랜치를 올리고 연결합니다 (Push).';
    // The open Stash panel follows the repository shown.
    if (!stashPanel.hidden && !stashBusy && (result?.shown ?? result?.folder) !== stashShown) void drawStash();
    // Git 이력 at the bottom: the branch's latest commits, read again with each refresh.
    historyPanel.hidden = !git;
    if (git) void drawHistory(); else historyPanel.replaceChildren();
    // 무시: for a Git repository.
    ignoreToggle.hidden = !git;
    if (!git) { ignorePanel.hidden = true; ignoreToggle.setAttribute('aria-expanded','false'); }
    // PR/MR: only for a repository with a GitHub or GitLab remote; its panel follows the repository and branch too.
    reviewToggle.hidden = !git || !result?.review;
    if (reviewToggle.hidden) { reviewPanel.hidden = true; reviewToggle.setAttribute('aria-expanded','false'); }
    if (reviewLabel !== result?.review || reviewFor !== `${result?.shown ?? result?.folder}|${result?.branch}`) reviewCount = null;
    reviewLabel = result?.review ?? null;
    drawReviewToggle();
    if (!reviewPanel.hidden && !reviewBusy && reviewShown !== `${result?.shown ?? result?.folder}|${result?.branch}`) void drawReview();
    drawRepositories(result);
    branch.title = '로컬·원격 브랜치 관리';
    searchForm.hidden = !result?.files.length;
    clear.hidden = !filter;
    if (!result?.folder) status.textContent = '명령 프롬프트의 폴더 버튼으로 작업 폴더를 선택하면 변경점을 비교합니다.';
    else if (result.loading) status.textContent = `${result.folder} · 파일 변경점을 읽는 중…`;
    else if (!ready) status.textContent = `${result.folder} · 세션을 시작하면 비교합니다.`;
    else {
      // Totals: how many files were added, modified and deleted, and the lines added and removed.
      const changes = Object.values(result.changes ?? {});
      const plus = changes.reduce((sum,change)=>sum+(change.added ?? 0),0), minus = changes.reduce((sum,change)=>sum+(change.removed ?? 0),0);
      // The folder shown, what it is compared with, then the totals as small chips.
      const chip = (text,kind)=>make('span',text,'console-change-chip' + (kind ? ' console-change-chip-' + kind : ''));
      status.replaceChildren(make('span',result.shown ?? result.folder,'console-change-path'), chip(git ? 'Git HEAD 기준' : '세션 기준'),
        ...(result.gitMissing ? [chip('Git 없음 · 파일만 비교')] : []),
        ...['added','modified','deleted'].map(kind=>[kind,changes.filter(change=>change.kind === kind).length]).filter(([,n])=>n)
          .map(([kind,n])=>chip(`${kindNames[kind]} ${n}`,kind)),
        ...(plus || minus ? [chip(`+${plus}`,'plus'),chip(`−${minus}`,'minus')] : []),
        ...(omitted ? [chip(omitted.replace(/^ · /u,''))] : []), ...(skip ? [chip(skip.replace(/^ · /u,''))] : []));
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
      // Material Icon Theme (설정 › 화면): the file's colored icon before its name.
      if (materialIcons()) file.append(materialIcon(document,name,'file'));
      file.append(filename);
      // A log file: marked, with its size (a large one shows its end when opened).
      if (change?.log) file.append(make('span',`로그 · ${byteSize(change.size ?? 0)}`,'console-change-log'));
      if (change && !change.log && (change.added || change.removed)) {
        const lines = make('span',null,'console-change-lines');
        lines.append(make('ins',`+${change.added ?? 0}`),make('del',`−${change.removed ?? 0}`));
        file.append(lines);
      }
      // 선택 폐기: a box to pick the file (a toggle, not a checkbox: a click inside the summary would open the file).
      if (change?.kind && !change.log) {
        const pick = make('button',null,'console-change-select');
        pick.type = 'button';
        pick.setAttribute('role','checkbox');
        pick.setAttribute('aria-checked',String(selected.has(name)));
        pick.setAttribute('aria-label',`${name} 선택`);
        pick.addEventListener('click',event=>{
          event.preventDefault(); event.stopPropagation();
          if (selected.has(name)) selected.delete(name); else selected.add(name);
          pick.setAttribute('aria-checked',String(selected.has(name)));
          drawDiscardBar();
        });
        file.prepend(pick);
      }
      // At the right end: 삭제 for a new file, 폐기 for a changed one (back to the last Commit), asked once more first.
      if ((change?.kind === 'added' || change?.kind === 'modified') && !change.log) file.append(fileAction(name,change.kind,stamp));
      details.append(file,body);
      details.addEventListener('toggle',() => {
        if (details.open && !body.dataset.loaded && !body.dataset.loading) void showFile(body,id,name,stamp,filter?.mode !== 'name' ? filter?.query : null);
      });
      details.open = keepOpen.has(name);
      fragment.append(details);
    }
    list.replaceChildren(fragment);
    // What can be discarded now: the files of this list (a pick of a file no longer listed is dropped).
    discardable = new Map(names.map(name => [name, result.changes?.[name]]).filter(([, change]) => change?.kind && !change.log));
    for (const name of [...selected]) if (!discardable.has(name)) selected.delete(name);
    discardStamp = stamp;
    discardGit = git;
    drawDiscardBar();
  }

  const openFiles = () => new Set([...list.querySelectorAll('details[open]')].map(item=>item.dataset.name));

  // 선택 폐기 · 전부 폐기: added files are deleted, changed ones go back to the basis, deleted ones come back; asked once
  // more first (it cannot be undone).
  function drawDiscardBar() {
    const total = discardable.size, picked = selected.size;
    discardBar.hidden = !total;
    if (!total) { discardBar.replaceChildren(); return; }
    const button = (label,title,handler,cls = '') => { const control = make('button',label,'console-change-button console-change-file-action ' + cls); control.type = 'button'; control.title = title; control.addEventListener('click',handler); return control; };
    const all = button(picked === total ? '선택 해제' : '전체 선택','목록의 파일을 모두 고르거나 풉니다.',()=>{
      if (picked === total) selected.clear(); else for (const name of discardable.keys()) selected.add(name);
      for (const pick of list.querySelectorAll('.console-change-select')) pick.setAttribute('aria-checked',String(selected.has(pick.closest('details').dataset.name)));
      drawDiscardBar();
    });
    const ask = names => {
      const count = names ? names.length : total;
      const added = (names ?? [...discardable.keys()]).filter(name => discardable.get(name)?.kind === 'added').length;
      const yes = button(`${count}개 폐기 확인`,'되돌릴 수 없습니다.',()=>void discardMany(names,[yes,no]),'console-change-danger');
      const no = button('취소','',()=>drawDiscardBar());
      discardBar.replaceChildren(make('span',`${names ? '고른' : '목록의'} 파일 ${count}개의 변경을 버립니다${added ? ` (추가된 파일 ${added}개는 삭제)` : ''}. 되돌릴 수 없습니다.`,'console-discard-note'),no,yes);
      yes.focus();
    };
    const some = button(`선택 폐기${picked ? ` (${picked})` : ''}`,'고른 파일의 변경을 버립니다. 추가된 파일은 삭제합니다.',()=>ask([...selected]));
    some.disabled = !picked;
    const every = button(`전부 폐기 (${total})`,'목록의 모든 변경을 버립니다. 추가된 파일은 삭제합니다.',()=>ask(null),'console-change-danger');
    // 선택 Commit · 전체 Commit (a Git folder): the commit form, for the files picked or every change.
    const commits = discardGit ? [
      button(`선택 Commit${picked ? ` (${picked})` : ''}`,'고른 파일만 Commit합니다.',()=>openCommit([...selected]),'console-change-primary'),
      button('전체 Commit','변경 전부를 Commit합니다.',()=>openCommit(null)),
    ] : [];
    if (commits.length) commits[0].disabled = !picked;
    discardBar.replaceChildren(all,...commits,make('span',null,'console-discard-gap'),some,every);
  }
  async function discardMany(names,controls) {
    for (const control of controls) control.disabled = true;
    try {
      const result = await call('discard-all',{id:session,version:discardStamp,...(names ? {names} : {})});
      selected.clear();
      await update();
      announce(status,result.message);
    } catch (error) {
      announce(status,error.message);
      drawDiscardBar();
    }
  }

  function fileAction(name,kind,stamp) {
    const label = kind === 'added' ? '삭제' : '폐기';
    const box = make('span',null,'console-change-file-actions');
    const start = make('button',label,'console-change-button console-change-file-action');
    const confirm = make('button',`${label} 확인`,'console-change-button console-change-danger console-change-file-action');
    const cancel = make('button','취소','console-change-button console-change-file-action');
    for (const button of [start,confirm,cancel]) button.type = 'button';
    start.title = kind === 'added' ? `${name} 파일을 지웁니다.` : `${name}의 변경을 버리고 마지막 Commit 상태로 되돌립니다.`;
    start.setAttribute('aria-label',`${name} ${label}`);
    confirm.setAttribute('aria-label',`${name} ${label} 확인 (되돌릴 수 없음)`);
    // A button inside the row's summary must not open or close the file.
    const own = handler => event => { event.preventDefault(); event.stopPropagation(); handler(); };
    start.addEventListener('click',own(()=>{ box.replaceChildren(cancel,confirm); confirm.focus(); }));
    cancel.addEventListener('click',own(()=>{ box.replaceChildren(start); start.focus(); }));
    confirm.addEventListener('click',own(async()=>{
      confirm.disabled = cancel.disabled = true;
      try {
        const result = await call('discard',{id:session,name,version:stamp});
        await update();
        announce(status,result.message);
      } catch (error) {
        announce(status,error.message);
        if (box.isConnected) { confirm.disabled = cancel.disabled = false; box.replaceChildren(start); }
      }
    }));
    box.append(start);
    return box;
  }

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
      if (marker === searchSequence && stamp === version) announce(status,error.message);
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
      // read: false — not read since it was last shown or since it changed: its branch and changes show when chosen
      // (or with 새로고침).
      const unread = item.git && item.read === false;
      option.title = unread ? `${item.name} · 선택하면 Git 상태를 읽습니다.`
        : item.git ? `${item.name} · ${item.branch ?? '분리된 HEAD'}${item.changes === null ? '' : ` · 변경 ${item.changes}개`}${item.upstream?.behind ? ` · Pull 필요 (원격에 새 Commit ${item.upstream.behind}개)` : ''}` : `${item.name} · 세션 시작 기준 비교`;
      option.append(make('span',item.name,'console-change-repo-name'));
      if (item.git && !unread) option.append(make('small',item.branch ?? 'HEAD','console-change-repo-branch'));
      if (item.upstream?.behind) option.append(make('b',`↓${item.upstream.behind}`,'console-change-repo-pull'));
      if (item.changes) option.append(make('b',String(item.changes),'console-change-repo-count'));
      option.addEventListener('click',()=>{ if (item.path !== result.repository) void update('select-repository',{repo:item.path}); });
      return option;
    }));
  }

  // ── Stash ──
  const ago = at => {
    if (!at) return '';
    const minutes = Math.max(0, Math.round((Date.now() - at) / 60000));
    return minutes < 1 ? '방금' : minutes < 60 ? `${minutes}분 전` : minutes < 1440 ? `${Math.round(minutes / 60)}시간 전` : `${Math.round(minutes / 1440)}일 전`;
  };
  const statusNames = {A:'추가',M:'수정',D:'삭제',R:'이름 변경',C:'복사',T:'형식'};
  let stashBusy = false, stashShown;
  async function drawStash(message = '') {
    stashShown = summary?.shown ?? summary?.folder;
    const note = make('p',message,'console-stash-note');
    note.setAttribute('role','status');
    let entries = [];
    try { entries = await call('stashes',{id:session,version}); }
    catch (error) { stashPanel.replaceChildren(note); announce(note,error.message); return; }
    // Save: the current changes, new files included unless unticked, under an optional name.
    const save = make('form',null,'console-stash-save');
    const name = make('input');
    name.maxLength = 120;
    name.placeholder = '이름 (선택) · 예: 로그인 작업 중';
    name.setAttribute('aria-label','보관 이름');
    const withNew = make('label',null,'console-stash-option');
    const withNewBox = make('input'); withNewBox.type = 'checkbox'; withNewBox.checked = true;
    withNew.append(withNewBox,make('span','새 파일 포함'));
    // (No count: logs .gitignore leaves out are listed but Git does not stash them.)
    const keep = make('button','지금 변경 보관','console-change-button console-change-primary');
    keep.type = 'submit';
    keep.disabled = !summary?.files.length;
    save.append(name,withNew,keep);
    save.addEventListener('submit',event=>{ event.preventDefault(); void stashAct('stash-save',{label:name.value,untracked:withNewBox.checked},'보관했습니다. 작업 폴더는 마지막 Commit 상태입니다.'); });
    const intro = make('p',summary?.files.length ? '지금 변경을 잠시 치워 두고 마지막 Commit 상태로 돌아갑니다. 나중에 "꺼내기"로 다시 가져옵니다.' : '보관할 변경이 없습니다.','console-stash-intro');
    const list = make('ol',null,'console-stash-list');
    for (const entry of entries) list.append(stashCard(entry));
    if (!entries.length) list.append(make('li','보관한 변경이 없습니다.','console-change-empty'));
    stashPanel.replaceChildren(intro,save,make('h4',`보관한 변경 · ${entries.length}`),list,note);
  }
  function stashCard(entry) {
    const card = make('li',null,'console-stash-card');
    const title = make('button',null,'console-stash-title');
    title.type = 'button';
    title.setAttribute('aria-expanded','false');
    title.append(make('b',entry.label || entry.base || '이름 없음'),
      make('small',[entry.branch ? `⎇ ${entry.branch}` : '',ago(entry.at),entry.label ? '' : '이름 없이 보관'].filter(Boolean).join(' · ')));
    const files = make('ul',null,'console-stash-files');
    files.hidden = true;
    title.addEventListener('click',async()=>{
      const open = files.hidden;
      files.hidden = !open;
      title.setAttribute('aria-expanded',String(open));
      if (!open || files.dataset.loaded) return;
      files.replaceChildren(make('li','파일 목록을 읽는 중…'));
      try {
        const result = await call('stash-files',{id:session,version,ref:entry.ref,oid:entry.oid});
        files.replaceChildren(...result.files.map(item=>{
          const row = make('li');
          const kind = make('span',statusNames[item.status] ?? item.status,'console-change-chip console-change-chip-'+({A:'added',D:'deleted'}[item.status] ?? 'modified'));
          row.append(kind,make('code',item.from ? `${item.from} → ${item.path}` : item.path));
          return row;
        }));
        if (!result.files.length) files.append(make('li','파일이 없습니다.'));
        files.dataset.loaded = 'true';
      } catch (error) { files.replaceChildren(make('li',error.message)); }
    });
    const actions = make('div',null,'console-stash-actions');
    const button = (label,hint,handler,cls = '') => { const control = make('button',label,'console-change-button '+cls); control.type = 'button'; control.title = hint; control.addEventListener('click',handler); return control; };
    const input = {ref:entry.ref,oid:entry.oid};
    const pop = button('꺼내기','작업 폴더에 다시 적용하고 보관 목록에서 지웁니다 (Pop).',()=>void stashAct('stash-pop',input,'꺼냈습니다.'),'console-change-primary');
    const apply = button('적용','작업 폴더에 적용하고 보관은 그대로 둡니다 (Apply).',()=>void stashAct('stash-apply',input,'적용했습니다. 보관도 남아 있습니다.'));
    const drop = button('삭제','보관한 변경을 지웁니다 (Drop).',()=>{
      const yes = button('삭제 확인','되돌릴 수 없습니다.',()=>void stashAct('stash-drop',input,'삭제했습니다.'),'console-change-danger console-change-file-action');
      const no = button('취소','',()=>actions.replaceChildren(pop,apply,drop));
      actions.replaceChildren(no,yes); yes.focus();
    });
    actions.append(pop,apply,drop);
    card.append(title,actions,files);
    return card;
  }
  async function stashAct(action,input,done) {
    stashBusy = true;
    for (const control of stashPanel.querySelectorAll('button,input')) control.disabled = true;
    try {
      const result = await call(action,{id:session,version,expectedBranch:summary?.branch ?? null,...input});
      await update();
      await drawStash(result?.message && action !== 'stash-save' ? result.message : done);
    } catch (error) {
      await drawStash(error.message).catch(()=>{});
    } finally { stashBusy = false; }
  }
  stashToggle.addEventListener('click',()=>{
    const open = stashPanel.hidden;
    stashPanel.hidden = !open;
    stashToggle.setAttribute('aria-expanded',String(open));
    if (open) { stashPanel.replaceChildren(make('p','불러오는 중…','console-stash-note')); void drawStash(); }
  });

  // ── Git 이력: the latest commits of the branch, at the bottom of the panel ──
  // Each commit can be gone back to (reset: keeping the later changes in the work folder, or dropping them) or undone
  // with a new commit (revert); the branch can be pushed over its remote branch (force push, only over what this PC
  // last saw of it). Every one asks first in its own row.
  const historyPanel = make('section',null,'console-stash console-history');
  historyPanel.setAttribute('aria-label','Git 이력');
  historyPanel.hidden = true;
  element.append(historyPanel);
  let historyBusy = false, historyNote = '';
  const historyButton = (label,hint,handler,cls = '') => {
    const control = make('button',label,'console-change-button console-change-file-action '+cls);
    control.type = 'button';
    if (hint) control.title = hint;
    control.addEventListener('click',handler);
    return control;
  };
  async function drawHistory(message = historyNote) {
    if (historyBusy) return;
    historyNote = message;
    const marker = sequence;
    let info;
    try { info = await call('history',{id:session,version}); }
    catch (error) { if (marker === sequence) historyPanel.replaceChildren(make('h4','Git 이력'),make('p',error.message,'console-stash-note')); return; }
    if (marker !== sequence || historyBusy) return;
    const note = make('p',message,'console-stash-note');
    note.setAttribute('role','status');
    const top = make('div',null,'console-history-top');
    top.append(make('h4',`Git 이력 · ${info.branch ?? '분리된 HEAD'}${info.upstream ? ` → ${info.upstream}` : ''}`));
    const tools = make('div',null,'console-stash-actions');
    if (info.upstream && info.commits.length) {
      const force = historyButton('강제 Push','원격 브랜치를 이 브랜치 상태로 덮어씁니다 (force-with-lease).',()=>{
        const yes = historyButton('강제 Push 확인','원격에만 있는 Commit은 원격에서 사라집니다.',()=>void historyAct('force-push',{},info),'console-change-danger');
        const no = historyButton('취소','',()=>void drawHistory(''));
        tools.replaceChildren(make('span',`${info.upstream}를 이 브랜치로 덮어씁니다.`,'console-history-warn'),no,yes);
        yes.focus();
      },'console-change-danger');
      tools.append(force);
    }
    top.append(tools);
    const rows = make('ol',null,'console-stash-list console-history-list');
    for (const [index,commit] of info.commits.entries()) rows.append(historyRow(commit,index,info));
    if (!info.commits.length) rows.append(make('li','Commit이 아직 없습니다.','console-change-empty'));
    historyPanel.replaceChildren(top,note,rows);
    historyNote = '';
    // Older commits a page at a time: read when the list is scrolled near its end (or does not fill its height).
    let shown = info.commits.length, more = info.more, loading = false;
    const tail = make('li',null,'console-change-empty console-history-more');
    const showTail = () => { tail.textContent = more ? '아래로 내리면 이전 Commit을 더 읽습니다.' : shown > 40 ? `처음 Commit까지 모두 보였습니다 (${shown}개).` : ''; tail.hidden = !tail.textContent; };
    showTail();
    rows.append(tail);
    const next = async () => {
      if (!more || loading || marker !== sequence || historyBusy) return;
      loading = true;
      tail.textContent = '이전 Commit을 읽는 중…';
      try {
        const page = await call('history',{id:session,version,skip:shown});
        if (marker !== sequence || !rows.isConnected) return;
        // The branch moved meanwhile: drawn again from the top.
        if (!page.skip || page.head !== info.head) { void drawHistory(''); return; }
        for (const [offset,commit] of page.commits.entries()) tail.before(historyRow(commit,shown + offset,info));
        shown += page.commits.length;
        more = page.more;
      } catch (error) { tail.textContent = error.message; loading = false; return; }
      loading = false;
      showTail();
      if (more && rows.scrollHeight <= rows.clientHeight + 40) void next();
    };
    rows.addEventListener('scroll',()=>{ if (rows.scrollTop + rows.clientHeight >= rows.scrollHeight - 60) void next(); },{passive:true});
    if (more && rows.scrollHeight <= rows.clientHeight + 40) void next();
  }
  function historyRow(commit,index,info) {
    const row = make('li',null,'console-stash-card console-history-card');
    // The title opens and closes the commit: who wrote it, its whole message and the files it changed.
    const head = make('button',null,'console-stash-title console-history-title');
    head.type = 'button';
    head.setAttribute('aria-expanded','false');
    const subject = make('b',commit.subject || '(메시지 없음)');
    const badges = [index === 0 ? '현재' : '', commit.pushed === false ? 'Push 전' : '', commit.merge ? 'Merge' : '', ...commit.refs.slice(0,2)].filter(Boolean);
    head.append(subject,make('small',[commit.short,commit.author,ago(commit.at),...badges].filter(Boolean).join(' · ')));
    head.title = `${commit.oid}\n${commit.author} · ${new Date(commit.at).toLocaleString()}\n누르면 바뀐 파일을 엽니다.`;
    const details = make('div',null,'console-stash-files console-history-details');
    details.hidden = true;
    head.addEventListener('click',()=>void toggleCommit(commit,head,details));
    // Open before the panel was drawn again (a refresh): open again, from what was read.
    if (openCommits.has(commit.oid)) void toggleCommit(commit,head,details,true);
    const actions = make('div',null,'console-stash-actions');
    const normal = [];
    if (index > 0) normal.push(historyButton('여기로 돌아가기','이 Commit 이후의 Commit을 브랜치에서 뺍니다 (reset).',()=>{
      const later = index;
      const keep = historyButton('변경 유지',`이후 Commit ${later}개의 변경은 작업 폴더에 남깁니다 (reset --mixed).`,()=>void historyAct('reset',{oid:commit.oid,mode:'keep'},info),'console-change-primary');
      const drop = historyButton('변경 버리기',`이후 Commit ${later}개와 Commit하지 않은 변경을 모두 지웁니다 (reset --hard).`,()=>{
        const yes = historyButton('버리기 확인','되돌릴 수 없습니다.',()=>void historyAct('reset',{oid:commit.oid,mode:'discard'},info),'console-change-danger');
        actions.replaceChildren(make('span','Commit하지 않은 변경까지 지웁니다.','console-history-warn'),historyButton('취소','',()=>actions.replaceChildren(...normal)),yes);
        yes.focus();
      },'console-change-danger');
      actions.replaceChildren(make('span',`이후 Commit ${later}개를 뺍니다.`,'console-history-warn'),historyButton('취소','',()=>actions.replaceChildren(...normal)),keep,drop);
      keep.focus();
    }));
    if (!commit.root) normal.push(historyButton('되돌리기','이 Commit의 변경을 거꾸로 적용한 새 Commit을 만듭니다 (revert). 이력은 그대로 남습니다.',()=>{
      const yes = historyButton('되돌리기 확인','',()=>void historyAct('revert',{oid:commit.oid},info),'console-change-primary');
      actions.replaceChildren(make('span','되돌리는 새 Commit을 만듭니다.','console-history-warn'),historyButton('취소','',()=>actions.replaceChildren(...normal)),yes);
      yes.focus();
    }));
    actions.append(...normal);
    row.append(head,actions,details);
    return row;
  }
  // Commits opened in Git 이력 (kept open when the panel is drawn again) and what was read for each.
  const openCommits = new Set(), commitInfo = new Map();
  async function toggleCommit(commit,head,details,reopen = false) {
    const open = reopen || details.hidden;
    details.hidden = !open;
    head.setAttribute('aria-expanded',String(open));
    if (open) openCommits.add(commit.oid); else openCommits.delete(commit.oid);
    if (!open || details.dataset.loaded) return;
    if (!commitInfo.has(commit.oid)) details.replaceChildren(make('p','바뀐 파일을 읽는 중…','console-stash-note'));
    try {
      const info = commitInfo.get(commit.oid) ?? await call('history-files',{id:session,version,oid:commit.oid});
      commitInfo.set(commit.oid,info);
      if (commitInfo.size > 100) commitInfo.delete(commitInfo.keys().next().value);
      const when = at => new Date(at).toLocaleString();
      const who = make('p',null,'console-history-who');
      who.append(make('b',info.author),` <${info.email}> · ${when(info.at)}`);
      const parts = [who];
      if (info.committer && (info.committer !== info.author || info.committerEmail !== info.email))
        parts.push(make('p',`Commit한 사람: ${info.committer} <${info.committerEmail}> · ${when(info.committedAt)}`,'console-history-who'));
      const body = info.message.split('\n').slice(1).join('\n').trim();
      if (body) parts.push(make('pre',body,'console-history-message'));
      const added = info.files.reduce((sum,file)=>sum + (file.added ?? 0),0), deleted = info.files.reduce((sum,file)=>sum + (file.deleted ?? 0),0);
      parts.push(make('p',`바뀐 파일 ${info.total}개 · +${added} −${deleted}${info.merge ? ' · 첫 번째 부모 기준' : ''}`,'console-stash-note'));
      const files = make('ul',null,'console-history-files');
      for (const file of info.files) {
        const row = make('li');
        const kind = make('span',statusNames[file.status] ?? file.status,'console-change-chip console-change-chip-'+({A:'added',D:'deleted'}[file.status] ?? 'modified'));
        const name = make('code',file.from ? `${file.from} → ${file.path}` : file.path);
        name.title = name.textContent;
        const count = make('small',file.binary ? '바이너리' : `+${file.added ?? 0} −${file.deleted ?? 0}`,'console-history-lines');
        row.append(kind,name,count);
        files.append(row);
      }
      if (!info.files.length) files.append(make('li','바뀐 파일이 없습니다.'));
      if (info.total > info.files.length) files.append(make('li',`… 외 ${info.total - info.files.length}개`));
      parts.push(files);
      details.replaceChildren(...parts);
      details.dataset.loaded = 'true';
    } catch (error) { details.replaceChildren(make('p',error.message,'console-stash-note')); }
  }
  async function historyAct(action,input,info) {
    historyBusy = true;
    for (const control of historyPanel.querySelectorAll('button')) control.disabled = true;
    let message;
    try {
      const result = await call(action,{id:session,version,expectedBranch:summary?.branch ?? null,expectedHead:info.head,...input});
      message = result.message;
    } catch (error) {
      message = error.message;
      if (/충돌|Continue|Abort|진행 중/u.test(error.message)) void manager.open();
    } finally { historyBusy = false; }
    // The result is told in the history panel (drawn again by the refresh) and pops up at the top.
    historyNote = message;
    toast(message);
    await update();
  }

  // ── PR (GitHub) / MR (GitLab) ──
  function drawReviewToggle() {
    const label = reviewLabel ?? 'PR';
    reviewToggle.replaceChildren(make('span',label),...(reviewCount ? [make('b',String(reviewCount),'console-change-sync-count')] : []));
    reviewToggle.title = label === 'MR' ? 'GitLab Merge Request: 열린 MR을 보고, 이 브랜치의 MR을 만듭니다.'
      : label === 'PR' ? 'GitHub Pull Request: 열린 PR을 보고, 이 브랜치의 PR을 만듭니다.' : 'PR(GitHub)·MR(GitLab)을 보고 만듭니다.';
  }
  const reviewSources = {os:'이 PC의 Git 로그인 사용',gh:'gh 로그인 사용',glab:'glab 로그인 사용',env:'환경 변수 사용'};
  const smallButton = (label,hint,handler,cls = '') => {
    const control = make('button',label,'console-change-button '+cls);
    control.type = 'button';
    if (hint) control.title = hint;
    control.addEventListener('click',handler);
    return control;
  };
  // Pages of the repository's site open in the system browser.
  async function openLink(url,note) {
    try { await call('review-open',{id:session,version,url}); announce(note,'브라우저에서 열었습니다.'); }
    catch (error) { announce(note,error.message); }
  }
  async function drawReview(message = '') {
    reviewShown = `${summary?.shown ?? summary?.folder}|${summary?.branch}`;
    const note = make('p',message,'console-stash-note');
    note.setAttribute('role','status');
    let info;
    try { info = await call('reviews',{id:session,version}); }
    catch (error) {
      announce(note,error.message);
      reviewPanel.replaceChildren(note);
      return;
    }
    reviewFor = reviewShown;
    reviewLabel = info.label;
    reviewCount = info.open.length || null;
    drawReviewToggle();
    const label = info.label;
    const where = make('div',null,'console-review-where');
    where.append(smallButton(`${info.host}/${info.project}`,'저장소 페이지를 브라우저에서 엽니다.',()=>void openLink(info.web,note),'console-review-site'));
    if (info.auth) where.append(make('span',reviewSources[info.auth] ?? info.auth,'console-change-chip'));
    const parts = [where];
    if (info.current) {
      parts.push(make('h4',`이 브랜치(${info.head})의 ${label}`));
      const own = make('ol',null,'console-stash-list');
      own.append(reviewCard(info.current,note));
      parts.push(own);
    } else if (info.branch && info.kind) parts.push(createForm(info,note));
    if (!info.kind) {
      // A host whose name says neither: only which site it is (no token is ever asked for).
      parts.push(make('p',info.message ?? 'GitHub인지 GitLab인지 고르세요.','console-stash-intro'),siteKindForm(note));
    } else if (!info.auth) {
      // No login of this PC user for the site: GitLab makes the MR with the Push; GitHub's page opens filled in.
      parts.push(make('p',`이 PC의 ${info.host} 로그인 정보가 없어 ${info.via === 'push' ? 'Push로 MR을 만듭니다' : 'Push한 뒤 사이트의 PR 만들기 화면을 채워서 엽니다'}. 열린 ${label}은 사이트에서 봅니다(이 PC에서 Git으로 이 사이트에 로그인하면 앱에서도 보입니다).`,'console-stash-intro'),
        smallButton(`사이트에서 열린 ${label} 보기`,'시스템 브라우저에서 엽니다.',()=>void openLink(info.listPage,note)));
    } else {
      const others = info.open.filter(item=>item.number !== info.current?.number);
      parts.push(make('h4',`열린 ${label} · ${info.open.length}`));
      const list = make('ol',null,'console-stash-list');
      for (const item of others) list.append(reviewCard(item,note));
      if (!others.length) list.append(make('li',info.open.length ? `다른 열린 ${label}이 없습니다.` : `열린 ${label}이 없습니다.`,'console-change-empty'));
      parts.push(list);
    }
    parts.push(note);
    reviewPanel.replaceChildren(...parts);
  }
  function reviewCard(item,note) {
    const card = make('li',null,'console-stash-card');
    const title = make('button',null,'console-stash-title console-review-title');
    title.type = 'button';
    title.title = '브라우저에서 엽니다.';
    const name = make('b',`#${item.number} ${item.title}`);
    title.append(name,make('small',[`${item.source} → ${item.target}`,item.author,ago(Date.parse(item.updated) || null)].filter(Boolean).join(' · ')));
    if (item.draft) name.prepend(make('span','초안','console-change-chip console-review-draft'));
    title.addEventListener('click',()=>void openLink(item.url,note));
    const actions = make('div',null,'console-stash-actions');
    // 변경점: what this PR/MR carries (its source against its target), opened and closed here.
    let shown = null;
    const changesButton = smallButton('변경점','이 PR/MR의 변경 파일과 바뀐 줄을 여기서 열고 닫습니다.',()=>{
      if (shown) { shown.remove(); shown = null; changesButton.setAttribute('aria-expanded','false'); return; }
      shown = changesBox(item.target,item.source);
      shown.classList.add('console-review-card-changes');
      card.append(shown);
      changesButton.setAttribute('aria-expanded','true');
    });
    changesButton.setAttribute('aria-expanded','false');
    actions.append(changesButton,smallButton('열기','브라우저에서 엽니다.',()=>void openLink(item.url,note)));
    card.append(title,actions);
    return card;
  }
  // The changes a PR/MR carries — head (its source branch; null: the current branch) against base, as the site
  // compares them. Plain lines, no boxes: › opens and closes the list and each file; one 변경점만 / 전체 choice for all
  // its files (the Git panel's own comparison, read only when a file is opened).
  function changesBox(base, head) {
    const box = make('section',null,'console-review-changes');
    const top = make('div',null,'console-review-changes-head');
    const fold = make('button',null,'console-review-fold');
    fold.type = 'button';
    fold.setAttribute('aria-expanded','true');
    const totals = make('span','읽는 중…','console-review-count');
    fold.append(lineIcon(document,'forward'),make('b',`${base}에 없는 변경`),totals);
    // One icon button: 변경점만 ↔ 전체 for all of its open files.
    const opened = new Map();
    const mode = make('button',null,'console-change-button console-review-mode');
    mode.type = 'button';
    const drawMode = ()=>{
      mode.replaceChildren(lineIcon(document,wholeFile ? 'fold' : 'unfold'));
      mode.setAttribute('aria-pressed',String(wholeFile));
      const label = wholeFile ? '지금 전체 파일 · 누르면 변경점만' : '지금 변경점만 · 누르면 전체 파일';
      mode.title = label;
      mode.setAttribute('aria-label',label);
    };
    mode.addEventListener('click',()=>{
      wholeFile = !wholeFile;
      drawMode();
      for (const [body,{change,name}] of opened) { body.replaceChildren(); drawText(body,change,{name,toggle:false}); }
    });
    drawMode();
    // 변경 파일 목록 복사 for the PR/MR: every file of the comparison (not only the 300 shown).
    let reviewPaths = [];
    top.append(fold,copyButton(document,'PR/MR 변경 파일 목록 복사',()=>reviewPaths,post),mode);
    const list = make('div',null,'console-review-files');
    box.append(top,list);
    let loaded = false;
    const load = async()=>{
      if (loaded) return;
      loaded = true;
      let result;
      try { result = await call('review-changes',{id:session,version,base,...(head ? {head} : {})}); }
      catch (error) { totals.textContent = ''; list.replaceChildren(make('p',error.message,'console-stash-intro')); loaded = false; return; }
      reviewPaths = result.paths ?? result.files.map(file=>file.path);
      totals.replaceChildren(make('span',`Commit ${result.commits}개 · 파일 ${result.total}개`),
        make('span',`+${result.added}`,'console-change-chip console-change-chip-plus'),make('span',`−${result.removed}`,'console-change-chip console-change-chip-minus'));
      list.replaceChildren(...result.files.map(file=>{
        const row = make('div',null,'console-review-file-row');
        const open = make('button',null,'console-review-file');
        open.type = 'button';
        open.setAttribute('aria-expanded','false');
        open.append(lineIcon(document,'forward'),make('span',{A:'추가',D:'삭제'}[file.status] ?? '수정','console-change-chip console-change-chip-'+({A:'added',D:'deleted'}[file.status] ?? 'modified')),
          make('code',file.path),make('small',file.binary ? '바이너리' : `+${file.added} −${file.removed}`));
        const body = make('div',null,'console-review-file-body');
        body.hidden = true;
        open.addEventListener('click',async()=>{
          const show = body.hidden;
          body.hidden = !show;
          open.setAttribute('aria-expanded',String(show));
          if (!show || body.dataset.loaded || body.dataset.loading) return;
          body.dataset.loading = 'true';
          body.textContent = '파일 읽는 중…';
          try {
            const change = await call('review-file',{id:session,version,base,path:file.path,...(head ? {head} : {})});
            body.replaceChildren();
            if (change.unavailable) body.append(make('p',change.large ? '512KB가 넘는 파일이라 내용을 보여 주지 않습니다.' : '바이너리 파일입니다.','console-file-changes-status'));
            else { opened.set(body,{change,name:file.path}); drawText(body,change,{name:file.path,toggle:false}); }
            body.dataset.loaded = 'true';
          } catch (error) { body.replaceChildren(make('p',error.message,'console-file-changes-status')); }
          finally { delete body.dataset.loading; }
        });
        row.append(open,body);
        return row;
      }));
      if (!result.total) list.append(make('p',`${base}와 다른 점이 없습니다.`,'console-stash-intro'));
      if (result.total > result.files.length) list.append(make('p',`외 ${result.total - result.files.length}개 파일`,'console-stash-intro'));
    };
    fold.addEventListener('click',()=>{
      const show = list.hidden;
      list.hidden = !show;
      fold.setAttribute('aria-expanded',String(show));
      if (show) void load();
    });
    void load();
    return box;
  }
  function createForm(info,note) {
    const label = info.label;
    const form = make('form',null,'console-review-form');
    const target = make('select');
    target.setAttribute('aria-label','대상 브랜치');
    for (const name of info.targets.filter(name=>name !== info.head)) {
      const option = make('option',name);
      option.value = name;
      option.selected = name === info.defaultBranch;
      target.append(option);
    }
    const route = make('div',null,'console-review-route');
    route.append(make('b',`새 ${label}`),make('code',info.head),make('span','→'),target);
    const titleInput = make('input');
    titleInput.maxLength = 250;
    titleInput.placeholder = '제목';
    titleInput.setAttribute('aria-label','제목');
    titleInput.value = info.suggest?.title ?? '';
    const body = make('textarea');
    body.rows = 4;
    body.placeholder = '설명 (선택)';
    body.setAttribute('aria-label','설명');
    body.value = info.suggest?.body ?? '';
    // The changes it would carry against the chosen target (opens and closes; each file opens its comparison).
    let changes = target.value ? changesBox(target.value,null) : make('p','대상이 될 원격 브랜치가 없습니다. 브랜치 관리에서 Fetch하세요.','console-stash-intro');
    target.addEventListener('change',()=>{ const next = changesBox(target.value,null); changes.replaceWith(next); changes = next; });
    const submit = make('button',info.via === 'page' ? `${label} 만들기 (사이트에서)` : `${label} 만들기`,'console-change-button console-change-primary');
    submit.type = 'submit';
    submit.title = info.via === 'push' ? 'Push하면서 GitLab이 MR을 만듭니다.'
      : info.via === 'page' ? 'Push한 뒤 사이트의 PR 만들기 화면을 제목·설명을 채워 엽니다.' : '원격에 아직 없는 Commit은 먼저 Push합니다.';
    submit.disabled = !target.options.length;
    const row = make('div',null,'console-review-submit');
    row.append(submit);
    form.append(route,titleInput,body,changes,row);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      for (const control of form.querySelectorAll('button,input,select,textarea')) control.disabled = true;
      note.textContent = `${label}을 만드는 중…`;
      reviewBusy = true;
      try {
        const result = await call('review-create',{id:session,version,expectedBranch:summary?.branch ?? null,title:titleInput.value,body:body.value,base:target.value});
        await update();
        await drawReview(result.message);
      } catch (error) {
        announce(note,error.message);
        for (const control of form.querySelectorAll('button,input,select,textarea')) control.disabled = false;
      } finally { reviewBusy = false; }
    });
    return form;
  }
  // A host whose name says neither: only which site it is.
  function siteKindForm(note) {
    const form = make('form',null,'console-review-token');
    const kind = make('select');
    kind.setAttribute('aria-label','사이트 종류');
    for (const [value,text] of [['gitlab','GitLab'],['github','GitHub']]) { const option = make('option',text); option.value = value; kind.append(option); }
    const save = make('button','저장','console-change-button console-change-primary');
    save.type = 'submit';
    form.append(kind,save);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      kind.disabled = save.disabled = true;
      try { const result = await call('review-kind',{id:session,version,kind:kind.value}); await update(); await drawReview(result.message); }
      catch (error) { announce(note,error.message); kind.disabled = save.disabled = false; }
    });
    return form;
  }
  // ── 무시: one box and 등록 (the pattern goes into the repository's .gitignore) ──
  const ignoreInput = make('input');
  ignoreInput.placeholder = '무시할 패턴 · 예: dist/  *.tmp  /config/local.json';
  ignoreInput.setAttribute('aria-label','무시할 패턴 (.gitignore)');
  ignoreInput.maxLength = 300;
  const ignoreSave = make('button','등록','console-change-button console-change-primary');
  ignoreSave.type = 'submit';
  const ignoreNote = make('p',null,'console-ignore-note');
  ignoreNote.setAttribute('role','status');
  ignorePanel.append(ignoreInput,ignoreSave,ignoreNote);
  ignorePanel.addEventListener('submit',async event=>{
    event.preventDefault();
    ignoreInput.disabled = ignoreSave.disabled = true;
    try {
      const result = await call('ignore-add',{id:session,version,text:ignoreInput.value});
      ignoreInput.value = '';
      await update();
      announce(ignoreNote,result.message);
    } catch (error) { announce(ignoreNote,error.message); }
    finally { ignoreInput.disabled = ignoreSave.disabled = false; ignoreInput.focus(); }
  });
  ignoreToggle.addEventListener('click',()=>{
    const open = ignorePanel.hidden;
    ignorePanel.hidden = !open;
    ignoreToggle.setAttribute('aria-expanded',String(open));
    ignoreNote.textContent = '';
    if (open) ignoreInput.focus();
  });

  reviewToggle.addEventListener('click',()=>{
    const open = reviewPanel.hidden;
    reviewPanel.hidden = !open;
    reviewToggle.setAttribute('aria-expanded',String(open));
    if (open) { reviewPanel.replaceChildren(make('p','불러오는 중…','console-stash-note')); void drawReview(); }
  });

  // 새로고침: the other repositories of the work folder are read again too, after the one shown (opening the panel
  // or a session reads only the repository shown; the others when they are chosen).
  async function fillRepositories(marker) {
    let result;
    try { result = await call('repositories',{id:session}); } catch { return; }
    if (marker !== sequence || !summary || result.folder !== summary.folder || !result.repositories.length) return;
    summary.repositories = result.repositories;
    drawRepositories(summary);
  }

  let lookAgain;
  async function update(action = 'list', extra = {}, {all = false} = {}) {
    const marker = ++sequence;
    const keepOpen = openFiles();
    searchSequence++;
    choose.disabled = refresh.disabled = branch.disabled = pullNow.disabled = pushNow.disabled = true;
    for (const option of repositories.querySelectorAll('button')) option.disabled = true;
    if (action !== 'choose') status.textContent = '파일 변경점 확인 중…';
    try {
      // later: of several repositories in the work folder only the one shown is read (the others when chosen).
      const result = await call(action,{id:session,later:true,...(action === 'choose' || action === 'start' ? {quick:true} : {}),...extra});
      if (marker !== sequence || !result) return;
      summary = result;
      version = result.version;
      // The remote is being read in the background: look again shortly, so a Pull that is due shows.
      clearTimeout(lookAgain);
      if (result.fetching) lookAgain = setTimeout(()=>{ if (marker === sequence) void update(); }, 8000);
      onFolder(result.folder ?? null);
      // Another folder or repository: its own files, so the search and open files start over.
      const other = action === 'choose' || action === 'select-repository';
      if (other) { filter = null; query.value = ''; }
      display(other ? new Set() : keepOpen);
      if (all && result.repositories?.length > 1) void fillRepositories(marker);
      if (filter && version) await search(keepOpen);
      // The folder was taken at once (choose, start): its file list is read now, quietly — nobody waits for it.
      if (result.loading) void update('list');
    } catch (error) {
      if (marker !== sequence) return;
      // A refresh the app made by itself (list) is told in the panel only; what the user did also pops up.
      if (action === 'list') status.textContent = error.message; else announce(status,error.message);
      list.replaceChildren();
      version = undefined;
      branch.hidden = pullNow.hidden = pushNow.hidden = searchForm.hidden = true;
    } finally {
      for (const option of repositories.querySelectorAll('button')) option.disabled = false;
      if (marker === sequence) {
        choose.disabled = branch.disabled = pullNow.disabled = pushNow.disabled = searchButton.disabled = false;
        refresh.disabled = !summary?.basis;
      }
    }
  }

  commitToggle.addEventListener('click',()=>{
    if (!commitForm.hidden && !commitPicked) { commitForm.hidden = true; return; }
    openCommit(null);
  });
  commitForm.addEventListener('submit',event=>{
    event.preventDefault();
    const message = commitMessage.value.trim();
    if (!message) { commitMessage.focus(); return; }
    void (async()=>{
      commitButton.disabled = true;
      status.textContent = 'Commit 중…';
      try {
        const result = await call('commit',{id:session,version,message,expectedBranch:summary?.branch ?? null,
          ...(commitPicked ? {names:commitPicked} : {}),
          ...(authorFields.hidden ? {} : {authorName:authorName.value,authorEmail:authorEmail.value})});
        authorFields.hidden = true;
        commitMessage.value = '';
        commitForm.hidden = true;
        if (commitPicked) for (const name of commitPicked) selected.delete(name);
        commitPicked = null;
        await update();
        announce(status,result.message);
        void askPush(result.message,result.branch);
      } catch (error) {
        announce(status,error.message);
        if (/작성자/u.test(error.message)) { authorFields.hidden = false; (authorName.value ? authorEmail : authorName).focus(); }
      }
      finally { commitButton.disabled = false; }
    })();
  });
  commitMessage.addEventListener('keydown',event=>{
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); commitForm.requestSubmit(); }
  });
  choose.addEventListener('click',()=>void update('choose'));
  refresh.addEventListener('click',()=>void update('list',{},{all:true}));
  branch.addEventListener('click',()=>void manager.open());
  // Pull or Push the current branch with its upstream at once. What needs a choice or an answer (no upstream, a
  // conflict to finish, a Commit author to enter) is told in the notice; the branch manager is not opened for it (the
  // user opens it with the 브랜치 button when they want to).
  async function syncWith(action,extra = {}) {
    const marker = sequence;
    pullNow.disabled = pushNow.disabled = true;
    status.textContent = action === 'pull' ? 'Pull 하는 중…' : 'Push 하는 중…';
    try {
      const info = await call('branches',{id:session,version});
      const active = info.local.find(item=>item.name === info.branch);
      let target = active?.upstream && active.upstreamBranch ? {remoteName:active.upstream,name:active.upstreamBranch} : null;
      // A branch not yet on the remote: Push puts it there under the same name and links it (origin, or the only remote).
      const only = info.remotes.includes('origin') ? 'origin' : info.remotes.length === 1 ? info.remotes[0] : null;
      if (!target && action === 'push' && active && only) target = {remoteName:only,name:active.name};
      if (!target) {
        announce(status,info.remotes.length ? '연결된 원격 브랜치가 없습니다. 브랜치 버튼에서 원격 브랜치를 고르세요.' : '원격 저장소(remote)가 없습니다.');
        pullNow.disabled = pushNow.disabled = false;
        return;
      }
      const result = await call(action,{id:session,version,...target,...extra,expectedBranch:info.branch});
      await update();
      announce(status,result.message);
    } catch (error) {
      if (marker === sequence) {
        pullNow.disabled = pushNow.disabled = false;
        // What to do next is said with the error (the branch manager is where a conflict is finished, if wanted).
        const next = /작성자|충돌|Continue|Abort|진행 중/u.test(error.message) && !/브랜치 버튼/u.test(error.message) ? ' 브랜치 버튼에서 이어서 처리할 수 있습니다.' : '';
        announce(status,error.message + next);
      }
    }
  }
  pullNow.addEventListener('click',()=>void syncWith('pull'));
  // Push asks first (a popup with the commits to send).
  pushNow.addEventListener('click',()=>void askPush());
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
        branch.hidden = pullNow.hidden = pushNow.hidden = searchForm.hidden = true;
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
  // The branch searches (로컬·원격), kept while the dialog redraws (after a Fetch, a Checkout …).
  const queries = {로컬:'',원격:''};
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
  const confirm = make('div',null,'console-branches-confirm');
  confirm.hidden = true;
  const status = make('p',null,'console-branches-status');
  status.setAttribute('role','status');
  dialog.append(header,controls,columns,commitsPanel,confirm,status);
  let remotePreference;
  let info;
  let busy = false;
  const clearConfirm = () => { confirm.hidden = true; confirm.replaceChildren(); delete confirm.dataset.kind; };
  const closeCommits = () => { commitsPanel.hidden = true; commitsPanel.replaceChildren(); };
  dialog.addEventListener('close',()=>{clearConfirm();closeCommits();});
  dialog.addEventListener('cancel',event=>{if (busy) event.preventDefault();});

  function lock(value) {
    busy = value;
    controls.inert = columns.inert = commitsPanel.inert = close.disabled = value;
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
      announce(status,message);
      closeCommits();
      render();
    } catch (error) {
      status.dataset.state = 'error';
      announce(status,error.message);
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
    clearConfirm(); closeCommits(); lock(true);
    status.dataset.state = 'waiting'; status.textContent = 'Commit을 확인 중입니다.';
    try {
      const plan = await call('commits',{name:item.name,remoteName:item.remote});
      const source = item.remote ? `${item.remote}/${item.name}` : item.name;
      const hasMerges = plan.commits.some(commit=>commit.merge);
      const head = make('header');
      head.append(make('h4',`${source} → ${info.branch}`),actionButton('Close Commits',closeCommits));
      const modes = make('select');
      modes.setAttribute('aria-label','Commit 적용 방식');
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
      if (!plan.commits.length) list.append(make('p','현재 브랜치에 없는 Commit이 없습니다.','console-change-empty'));
      const sync = reset=>{
        const mode = modes.value;
        for (const {pick,commit} of selections) {
          pick.hidden = mode === 'merge';
          pick.disabled = mode === 'merge' || commit.merge;
          if (reset) pick.checked = mode === 'merge-selected' && !commit.merge;
        }
        apply.textContent = modes.selectedOptions[0].textContent;
        apply.disabled = !plan.commits.length || (mode !== 'merge' && !selections.some(item=>item.pick.checked));
        if (mode === 'merge-selected') help.textContent = '제외할 Commit의 체크를 해제하세요. 선택된 Commit만 새 Commit으로 기록합니다.';
        else if (mode === 'cherry-pick') help.textContent = '적용할 일반 Commit을 체크하세요.';
        else help.textContent = hasMerges ? '병합 Commit을 포함한 이 브랜치는 전체 Merge를 지원합니다. 일반 Commit은 Cherry-pick에서 고를 수 있습니다.' : '원본 브랜치의 모든 변경을 현재 브랜치에 병합합니다.';
      };
      modes.addEventListener('change',()=>sync(true));
      list.addEventListener('change',()=>sync(false));
      sync(true);
      commitsPanel.hidden = false;
      status.textContent = '';
    } catch (error) {
      status.dataset.state = 'error'; announce(status,error.message);
    } finally {
      lock(false);
      if (!commitsPanel.hidden) { commitsPanel.scrollIntoView({block:'nearest'}); commitsPanel.querySelector('select')?.focus(); }
    }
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
    // Stash is in the Git panel itself (its Stash button), not here.
    toolbar.append(select,fetchButton,pullButton,pushButton);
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
        progress.append(make('p',`${{merge:'Merge','cherry-pick':'Cherry-pick',revert:'Commit 되돌리기 (Revert)'}[kind]} 진행 중`));
        if (conflicts.length) progress.append(make('p',`충돌 파일 ${conflicts.join(', ')} · 파일에서 충돌 표시(<<<<<<< ======= >>>>>>>)를 정리하고 저장한 뒤 Continue를 누르세요.`));
        const actions = make('div',null,'console-branches-toolbar');
        actions.append(actionButton('Continue',()=>void execute('continue',{},'Git 작업을 재개하는 중…')));
        if (kind === 'cherry-pick') actions.append(actionButton('Skip',()=>void execute('skip',{},'현재 Commit을 건너뛰는 중…')));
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
    // 브랜치 검색 (로컬·원격 각각): the rows whose name holds every word typed (case and order aside), with the count
    // found; the words stay while the dialog redraws, and Esc clears them.
    function searchable(pane,items,remoteBranch) {
      const kind = remoteBranch ? '원격' : '로컬';
      const search = make('input',null,'console-branch-search');
      search.type = 'search';
      search.placeholder = `${kind} 브랜치 검색 (예: feature login)`;
      search.setAttribute('aria-label',`${kind} 브랜치 검색`);
      search.value = queries[kind];
      const none = make('p','검색 결과가 없습니다.','console-change-empty');
      const rows = items.map(item=>{ const line = row(item,remoteBranch); line.dataset.branch = item.name.toLowerCase(); return line; });
      const heading = pane.querySelector('h4');
      const apply = ()=>{
        queries[kind] = search.value;
        const words = search.value.toLowerCase().split(/\s+/u).filter(Boolean);
        let shown = 0;
        for (const line of rows) { line.hidden = !words.every(word=>line.dataset.branch.includes(word)); if (!line.hidden) shown++; }
        none.hidden = !rows.length || shown > 0;
        heading.textContent = words.length ? `${kind} 브랜치 · ${shown} / ${rows.length}` : `${kind} 브랜치 · ${rows.length}`;
      };
      search.addEventListener('input',apply);
      search.addEventListener('keydown',event=>{ if (event.key === 'Escape' && search.value) { event.preventDefault(); event.stopPropagation(); search.value = ''; apply(); } });
      if (items.length) pane.append(search);
      pane.append(...rows,none);
      apply();
    }
    searchable(localPane,local,false);
    searchable(remotePane,seen,true);
    if (!local.length) localPane.append(make('p','첫 Commit을 만들면 브랜치가 표시됩니다.','console-change-empty'));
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
        status.dataset.state = 'error'; announce(status,error.message);
      } finally { lock(false); close.focus(); }
    },
  };
}
