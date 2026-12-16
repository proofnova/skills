// 알림 팝업: what just happened (a Pull, a Push, a Commit, an error, a message sent) shows in a popup at the top of the
// window, above everything (also an open dialog), so it is seen wherever the line it was written to is.
// - One line of title and, below it, the rest of the message (Git's own lines, file names).
// - It goes away by itself (an error stays longer) or with ×; hovering keeps it. At most four show at once.
// Messages saying something is going on ("… 중", "…") are not events and do not pop up.
const shown = 4;
const lasting = {info: 4500, success: 4500, error: 9000};
const going = /(?:중|중…|중\.\.\.|…|\.\.\.)\s*$/u;

export function kindOf(text) {
  if (/실패|못했|못 했|없습니다|거부|충돌|오류|에러|확인하세요|중단했|멈췄|초과|권한|찾지 못|선택하세요|입력하세요|마치세요|새로고침하세요/u.test(text)) return 'error';
  if (/최신입니다|보냅니다/u.test(text) || done(text)) return 'success';
  return 'info';
}
// Something done: a past tense before 습니다 (했·었·왔·갔·냈… end in ㅆ).
function done(text) {
  for (const match of String(text).matchAll(/([가-힣])습니다/gu)) if ((match[1].codePointAt(0) - 0xac00) % 28 === 20) return true;
  return false;
}
// Whether a line written to a status place is an event to pop up.
export function isEvent(text) {
  const value = String(text ?? '').trim();
  return Boolean(value) && !going.test(value.split('\n')[0]);
}

export function installToasts(document = globalThis.document, window = globalThis) {
  const stack = document.createElement('section');
  stack.className = 'app-toasts';
  stack.setAttribute('aria-live', 'polite');
  stack.setAttribute('aria-label', '알림');
  // In the top layer (a popover), so it shows above an open dialog too.
  const topLayer = typeof stack.showPopover === 'function';
  if (topLayer) stack.setAttribute('popover', 'manual');
  document.body.append(stack);
  const raise = () => {
    if (!topLayer) return;
    // Shown again on top of whatever opened in the top layer since (a dialog, the loading cover).
    try { if (stack.matches(':popover-open')) stack.hidePopover(); if (stack.childElementCount) stack.showPopover(); } catch {}
  };
  let last = {text: '', at: 0};
  function show(text, kind = kindOf(text)) {
    const value = String(text ?? '').trim();
    if (!value) return null;
    // The same message twice in a row (two views writing it) shows once.
    if (last.text === value && Date.now() - last.at < 1500) return null;
    last = {text: value, at: Date.now()};
    const [title, ...rest] = value.split('\n');
    const item = document.createElement('div');
    item.className = 'app-toast';
    item.dataset.kind = kind;
    item.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    const body = document.createElement('div');
    body.className = 'app-toast-body';
    const head = document.createElement('strong');
    head.textContent = title;
    body.append(head);
    const more = rest.join('\n').trim();
    if (more) {
      const detail = document.createElement('pre');
      detail.className = 'app-toast-detail';
      detail.textContent = more.slice(0, 1200);
      body.append(detail);
    }
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'app-toast-close';
    close.setAttribute('aria-label', '알림 닫기');
    close.textContent = '×';
    item.append(body, close);
    let timer;
    const remove = () => { window.clearTimeout(timer); item.remove(); if (!stack.childElementCount && topLayer) { try { stack.hidePopover(); } catch {} } };
    const later = () => { window.clearTimeout(timer); timer = window.setTimeout(remove, lasting[kind] ?? lasting.info); };
    close.addEventListener('click', remove);
    item.addEventListener('mouseenter', () => window.clearTimeout(timer));
    item.addEventListener('mouseleave', later);
    stack.prepend(item);
    while (stack.childElementCount > shown) stack.lastElementChild.remove();
    raise();
    later();
    return item;
  }
  return {show, element: stack};
}

let toasts = null;
// Pops up a message (once the page has a body); what it says decides how it looks unless kind is given.
export function toast(text, kind) {
  if (typeof document === 'undefined' || !document.body) return null;
  toasts ??= installToasts();
  return toasts.show(text, kind);
}
// Writes a message to its status place and, when it is an event, pops it up too.
export function announce(element, text, kind) {
  if (element) element.textContent = text ?? '';
  if (isEvent(text)) toast(text, kind);
}
