// 화면을 불러오는 동안: the data a screen asks for right after the reader opens it (a menu, a session, a record,
// 새로고침) shows a loading bar and a "불러오는 중…" sign until it arrives. Background polling (status checks, a
// running answer's progress) and sending a message never show it.
const quiet = /\/api\/(?:local-search\/status|console\/(?:send|turn-progress|cancel)|work-agent\/(?:start|status|stop|approve|note|revert)|browser-agent\/|local-model\/(?:save|test|select))/u;
const posted = /\/api\/(?:console\/sessions?|work-agent\/list|local-model\/models)(?:$|[?#])/u;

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
  label.append(Object.assign(document.createElement("i"), { className: "page-loading-spinner" }), "불러오는 중…");
  sign.append(bar, label);
  document.body.append(sign);

  let until = 0, pending = 0, timer;
  const original = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const url = String(input?.url ?? input);
    const method = String(init?.method ?? input?.method ?? "GET").toUpperCase();
    const load = Date.now() < until && url.includes("/api/") && !quiet.test(url) && (method === "GET" || posted.test(url));
    if (!load) return original(input, init);
    pending++;
    window.clearTimeout(timer);
    // A quick answer (under 150 ms) shows nothing.
    timer = window.setTimeout(() => { sign.hidden = pending === 0; }, 150);
    return original(input, init).finally(() => {
      if (--pending) return;
      window.clearTimeout(timer);
      sign.hidden = true;
    });
  };
  const open = (ms = 1500) => { until = Math.max(until, Date.now() + ms); };
  // The first screen, then every screen the reader opens.
  open(30000);
  window.addEventListener("hashchange", () => open());
  document.addEventListener("click", event => { if (event.target?.closest?.("a,button,summary,[role=option],[data-task],[data-nav]")) open(); }, true);
  return { open, get pending() { return pending; } };
}

export const loading = typeof document === "undefined" ? null : installLoading();
