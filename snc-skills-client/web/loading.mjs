// 화면을 불러오는 동안: while the app works on what the reader asked for, a loading icon covers the window and the
// screen cannot be used until it is done — the requests it makes and the screen drawn with their answers.
// - The first start: until the first screen is drawn with its data.
// - A button, a menu, a tab or a session: every request started right after it (screens seen before too).
// - Sending to Codex (명령 프롬프트): until Codex has started (hold(), from console-view.mjs); its progress then shows
//   in the conversation.
// The cover blocks at once and shows itself after 150 ms, so quick work does not flash it. Polling (status checks, a
// running answer's progress) never shows it, and one load blocks the screen for at most 60 seconds.
const quiet = /\/api\/(?:local-search\/status|console\/(?:send|turn-progress|cancel)|work-agent\/(?:status|stop|approve|note|list|revert)|browser-view\/(?:frame|status)|local-model\/(?:save|test|select))/u;
const longest = 60000;

export function installLoading(document = globalThis.document, window = globalThis) {
  const sign = document.createElement("div");
  sign.className = "page-loading";
  sign.setAttribute("role", "status");
  sign.setAttribute("aria-live", "polite");
  sign.hidden = true;
  // In the top layer (a popover), so it also covers a dialog that is open (the branch manager, a form).
  const topLayer = typeof sign.showPopover === "function";
  if (topLayer) sign.setAttribute("popover", "manual");
  const bar = document.createElement("span");
  bar.className = "page-loading-bar";
  const label = document.createElement("span");
  label.className = "page-loading-label";
  // An icon only (a spinning ring); its name is for screen readers.
  sign.setAttribute("aria-label", "불러오는 중");
  label.append(Object.assign(document.createElement("i"), { className: "page-loading-spinner" }));
  sign.append(bar, label);
  document.body.append(sign);

  // Work in progress: tracked requests plus explicit holds. The cover stays until both are zero and the screen has
  // been drawn once more (two animation frames), so content drawn from an answer is not shown half done.
  let until = 0, work = 0, limit, settle = 0;
  const block = event => {
    if (sign.hidden) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  for (const type of ["keydown", "keypress", "keyup", "wheel", "paste", "drop"]) window.addEventListener(type, block, { capture: true, passive: false });
  let held = null;
  const frame = callback => (window.requestAnimationFrame ?? (next => window.setTimeout(next, 16)))(callback);
  const show = visible => {
    if (sign.hidden === !visible) return;
    sign.hidden = !visible;
    if (topLayer) { try { if (visible) sign.showPopover(); else sign.hidePopover(); } catch {} }
    document.body.toggleAttribute("aria-busy", visible);
    window.clearTimeout(limit);
    if (visible) limit = window.setTimeout(() => { work = 0; show(false); }, longest);
    if (visible && document.activeElement && document.activeElement !== document.body) { held = document.activeElement; held.blur?.(); }
    // The field that had focus gets it back once the screen is ready.
    if (!visible && held) { if (held.isConnected && document.activeElement === document.body) held.focus?.({ preventScroll: true }); held = null; }
  };
  const begin = () => { work++; settle++; show(true); };
  const end = () => {
    work = Math.max(0, work - 1);
    const marker = ++settle;
    // After the answer's own handlers have drawn the screen.
    window.setTimeout(() => frame(() => frame(() => { if (marker === settle && work === 0) show(false); })), 0);
  };
  const original = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const url = String(input?.url ?? input);
    const tracked = url.includes("/api/") && !quiet.test(url) && Date.now() < until;
    const answer = original(input, init);
    if (!tracked) return answer;
    begin();
    return answer.finally(end);
  };
  // Requests started in the next ms milliseconds belong to what the reader just did.
  const open = (ms = 1500) => { until = Math.max(until, Date.now() + ms); };
  // Covers the screen until the promise settles (and the screen is drawn); returns the promise.
  const hold = promise => {
    begin();
    Promise.resolve(promise).then(end, end);
    return promise;
  };
  // A screen change: covered from the click until it is drawn and its requests are answered.
  const screen = () => { open(); hold(new Promise(resolve => window.setTimeout(resolve, 0))); };
  open(3000);
  window.addEventListener("hashchange", screen);
  document.addEventListener("click", event => {
    const target = event.target?.closest?.("a,button,summary,[role=option],[role=tab],[data-task],[data-nav]");
    if (target) screen();
  }, true);
  return { open, hold, get pending() { return work; } };
}

export const loading = typeof document === "undefined" ? null : installLoading();
