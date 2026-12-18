// 화면을 불러오는 동안: while the app works on what the reader asked for, a loading icon covers it and it cannot be
// used until it is done — the requests it makes and the screen drawn with their answers.
// - The first start, a menu, a tab or a button of the app: the whole window is covered.
// - An area marked data-loading-scope (the command prompt window): what is done in it — a click there, sending to
//   Codex (hold(promise, area)) — covers only that area, so the rest of the app stays usable meanwhile.
// The cover blocks at once and shows its icon (a ring turning on a clear background) after 150 ms, so quick work does
// not flash it. Polling (status checks, a running answer's progress) never shows it, and one load blocks for at most
// 60 seconds.
const quiet = /\/api\/(?:local-search\/status|console\/(?:send|turn-progress|cancel)|work-agent\/(?:status|stop|approve|note|list|revert)|browser-view\/(?:frame|status)|local-model\/(?:save|test|select))/u;
const longest = 60000;
// A request sent with the X-SNC-Background header refreshes what is already on the screen (a session or list shown
// from what was read before): it is not waited for, so switching pages and sessions is not covered.
const background = (input, init) => {
  try { return new Headers(init?.headers ?? input?.headers ?? undefined).has("x-snc-background"); } catch { return false; }
};
export const backgroundHeaders = { "X-SNC-Background": "1" };

export function installLoading(document = globalThis.document, window = globalThis) {
  const icon = () => {
    const label = document.createElement("span");
    label.className = "page-loading-label";
    label.append(Object.assign(document.createElement("i"), { className: "page-loading-spinner" }));
    return label;
  };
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
  // An icon only (a turning ring); its name is for screen readers.
  sign.setAttribute("aria-label", "불러오는 중");
  sign.append(bar, icon());
  document.body.append(sign);

  // Work in progress per covered area (the window, or an area with data-loading-scope): tracked requests plus
  // explicit holds. A cover stays until its count is zero and the screen has been drawn once more (two animation
  // frames), so content drawn from an answer is not shown half done.
  const frame = callback => (window.requestAnimationFrame ?? (next => window.setTimeout(next, 16)))(callback);
  const areas = new Map();
  function areaOf(element) {
    let area = areas.get(element ?? null);
    if (area) return area;
    if (!element) {
      let held = null;
      area = { element: null, cover: sign, work: 0, settle: 0, limit: 0,
        visible: () => !sign.hidden,
        show(visible) {
          sign.hidden = !visible;
          if (topLayer) { try { if (visible) sign.showPopover(); else sign.hidePopover(); } catch {} }
          document.body.toggleAttribute("aria-busy", visible);
          if (visible && document.activeElement && document.activeElement !== document.body) { held = document.activeElement; held.blur?.(); }
          // The field that had focus gets it back once the screen is ready.
          if (!visible && held) { if (held.isConnected && document.activeElement === document.body) held.focus?.({ preventScroll: true }); held = null; }
        } };
    } else {
      // A cover of its own inside the area (the area is positioned in the style sheet).
      const cover = document.createElement("div");
      cover.className = "page-loading page-loading-area";
      cover.setAttribute("role", "status");
      cover.setAttribute("aria-label", "불러오는 중");
      cover.hidden = true;
      cover.append(icon());
      element.append(cover);
      area = { element, cover, work: 0, settle: 0, limit: 0,
        visible: () => !cover.hidden,
        show(visible) {
          cover.hidden = !visible;
          element.toggleAttribute("aria-busy", visible);
          if (visible && element.contains?.(document.activeElement)) document.activeElement.blur?.();
        } };
    }
    areas.set(element ?? null, area);
    return area;
  }
  const show = (area, visible) => {
    if (area.visible() === visible) return;
    area.show(visible);
    window.clearTimeout(area.limit);
    if (visible) area.limit = window.setTimeout(() => { area.work = 0; show(area, false); }, longest);
  };
  const begin = area => { area.work++; area.settle++; if (area.element && !area.cover.isConnected) area.element.append(area.cover); show(area, true); };
  const end = area => {
    area.work = Math.max(0, area.work - 1);
    const marker = ++area.settle;
    // After the answer's own handlers have drawn the screen.
    window.setTimeout(() => frame(() => frame(() => { if (marker === area.settle && area.work === 0) show(area, false); })), 0);
  };
  // Keys are held back while a cover is up: everywhere for the window's, inside the area for an area's.
  const block = event => {
    const covered = [...areas.values()].some(area => area.visible() && (!area.element || area.element.contains?.(event.target)));
    if (!covered) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  for (const type of ["keydown", "keypress", "keyup", "wheel", "paste", "drop"]) window.addEventListener(type, block, { capture: true, passive: false });
  // Requests started in the next ms milliseconds belong to what the reader just did, there (the window or an area).
  let until = 0, opened = null;
  const original = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const url = String(input?.url ?? input);
    const tracked = url.includes("/api/") && !quiet.test(url) && !background(input, init) && Date.now() < until;
    const answer = original(input, init);
    if (!tracked) return answer;
    const area = areaOf(opened);
    begin(area);
    return answer.finally(() => end(area));
  };
  const open = (ms = 1500, element = null) => {
    // The window's own loading wins over an area's when both are open at once.
    if (Date.now() >= until || element === null) opened = element;
    until = Math.max(until, Date.now() + ms);
  };
  // Covers the screen (or only the area given) until the promise settles and the screen is drawn; returns the promise.
  const hold = (promise, element = null) => {
    const area = areaOf(element);
    begin(area);
    Promise.resolve(promise).then(() => end(area), () => end(area));
    return promise;
  };
  // A screen change: covered from the click until it is drawn and its requests are answered.
  const screen = (element = null) => { open(1500, element); hold(new Promise(resolve => window.setTimeout(resolve, 0)), element); };
  open(3000);
  window.addEventListener("hashchange", () => screen());
  document.addEventListener("click", event => {
    const target = event.target?.closest?.("a,button,summary,[role=option],[role=tab],[data-task],[data-nav]");
    if (target) screen(target.closest?.("[data-loading-scope]") ?? null);
  }, true);
  return { open, hold, get pending() { return [...areas.values()].reduce((sum, area) => sum + area.work, 0); } };
}

export const loading = typeof document === "undefined" ? null : installLoading();
