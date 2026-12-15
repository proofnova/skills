// 화면을 불러오는 동안: while what the reader asked for is on its way, a loading icon covers the window and the screen
// cannot be used until it arrives.
// - A button (save, Commit, Pull, 새로고침, a connection check …): every request it starts shows the icon.
// - Moving between menus and tabs: only the first time a screen's data is read. A screen seen before shows what it
//   had at once and is refreshed quietly behind it.
// Background polling (status checks, a running answer's progress) and sending a message never show it.
const quiet = /\/api\/(?:local-search\/status|console\/(?:send|turn-progress|cancel|route|create-session|sessions)|work-agent\/(?:start|status|stop|approve|note|revert|list)|local-model\/(?:save|test|select))/u;
const posted = /\/api\/(?:console\/session|local-model\/models)(?:$|[?#])/u;
// Clicks that move to another menu, tab or session (a screen), rather than doing something.
const screens = "nav a,[data-nav],[role=tab],.console-session";
// Longest the screen stays blocked for one load, so a request that hangs never locks the app.
const longest = 60000;

export function installLoading(document = globalThis.document, window = globalThis) {
  const sign = document.createElement("div");
  sign.className = "page-loading";
  sign.setAttribute("role", "status");
  sign.setAttribute("aria-live", "polite");
  sign.hidden = true;
  const bar = document.createElement("span");
  bar.className = "page-loading-bar";
  const label = document.createElement("span");
  label.className = "page-loading-label";
  // An icon only (a spinning ring); its name is for screen readers.
  sign.setAttribute("aria-label", "불러오는 중");
  label.append(Object.assign(document.createElement("i"), { className: "page-loading-spinner" }));
  sign.append(bar, label);
  document.body.append(sign);

  let until = 0, mode = "screen", pending = 0, timer, limit;
  // Screen data already read once in this run of the app (method and address).
  const seen = new Set();
  // While the sign shows, the screen cannot be used: the sign covers it (clicks), keys are held back and the page
  // is marked busy. Focus leaves the page so typing does not reach a field behind the sign.
  const block = event => {
    if (sign.hidden) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  for (const type of ["keydown", "keypress", "keyup", "wheel", "paste", "drop"]) window.addEventListener(type, block, { capture: true, passive: false });
  let held = null;
  const show = visible => {
    if (sign.hidden === !visible) return;
    sign.hidden = !visible;
    document.body.toggleAttribute("aria-busy", visible);
    window.clearTimeout(limit);
    if (visible) limit = window.setTimeout(() => show(false), longest);
    if (visible && document.activeElement && document.activeElement !== document.body) { held = document.activeElement; held.blur?.(); }
    // The field that had focus gets it back once the screen is ready.
    if (!visible && held) { if (held.isConnected && document.activeElement === document.body) held.focus?.({ preventScroll: true }); held = null; }
  };
  const original = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const url = String(input?.url ?? input);
    const method = String(init?.method ?? input?.method ?? "GET").toUpperCase();
    const api = url.includes("/api/") && !quiet.test(url);
    const listing = method === "GET" || posted.test(url);
    const key = method + " " + url.replace(/^[a-z-]+:\/\/[^/]+/iu, "").replace(/[?#].*$/u, "");
    // A button's own work always shows; reading a screen shows only the first time.
    const load = api && Date.now() < until && (!listing || !seen.has(key)) && (mode === "action" || listing);
    const answer = original(input, init);
    if (listing && api) answer.then(response => { if (response.ok) seen.add(key); }, () => {});
    if (!load) return answer;
    pending++;
    window.clearTimeout(timer);
    // A quick answer (under 150 ms) shows nothing.
    timer = window.setTimeout(() => show(pending > 0), 150);
    return answer.finally(() => {
      if (--pending) return;
      window.clearTimeout(timer);
      show(false);
    });
  };
  const open = (ms = 1500, kind = "screen") => { until = Math.max(until, Date.now() + ms); mode = kind; };
  // The first screen, then every screen the reader opens and every button pressed.
  open(30000);
  window.addEventListener("hashchange", () => open(1500, mode === "action" && Date.now() < until ? "action" : "screen"));
  document.addEventListener("click", event => {
    const target = event.target?.closest?.("a,button,summary,[role=option],[role=tab],[data-task],[data-nav]");
    if (target) open(1500, target.closest(screens) ? "screen" : "action");
  }, true);
  return { open, get pending() { return pending; } };
}

export const loading = typeof document === "undefined" ? null : installLoading();
