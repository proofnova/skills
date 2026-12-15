// Commands the SNC app runs open browsers only in its work browser, which the app shows: a project's own
// Playwright that would start a browser of its own (chromium.launch, launchPersistentContext, a headed run, a
// Firefox or WebKit project) is connected to the work browser instead. Loaded by register.mjs when Playwright loads.
const {pathToFileURL} = require('node:url');
const path = require('node:path');

const message = 'SNC 앱에서는 브라우저를 앱 안의 작업 브라우저에서만 엽니다. 명령 프롬프트에서 작업 브라우저를 연 뒤(예: "작업 브라우저 열어줘") 다시 실행하거나, SNC 도구 e2e_test·browser_task로 실행하세요.';
const {debuggingAddress, withCursor} = require('./snc-browser.cjs');
const endpointModule = pathToFileURL(path.join(__dirname, '..', 'browser-endpoint.mjs')).href;

async function address() {
  const given = debuggingAddress(process.env.SNC_BROWSER_CDP);
  if (given) return given;
  try { return await (await import(endpointModule)).readEndpoint(); } catch { return null; }
}

/** Patches one copy of playwright-core (its module exports) so every browser type connects to the work browser. */
module.exports = function workBrowserOnly(playwright) {
  const chromium = playwright?.chromium;
  const proto = chromium && Object.getPrototypeOf(chromium);
  if (!proto || typeof proto.launch !== 'function' || proto.__sncWorkBrowser) return playwright;
  Object.defineProperty(proto, '__sncWorkBrowser', {value: true});
  async function connect(type, options = {}) {
    const at = await address();
    if (!at) throw new Error(message);
    const name = typeof type?.name === 'function' ? type.name() : 'chromium';
    if (name !== 'chromium') process.stderr.write(`[SNC] ${name} 대신 앱의 작업 브라우저(Chromium)에서 실행합니다.\n`);
    const pace = Math.min(2000, Math.max(0, Number(process.env.SNC_E2E_SLOW_MO || 0) || 0));
    return withCursor(await chromium.connectOverCDP(at, {timeout: Math.min(Number(options.timeout) || 10000, 30000), slowMo: options.slowMo ?? (pace || undefined)}));
  }
  proto.launch = function launch(options) { return connect(this, options); };
  proto.launchPersistentContext = async function launchPersistentContext(_userDataDir, options = {}) {
    const browser = await connect(this, options);
    const {viewport, userAgent, locale, timezoneId, colorScheme, baseURL, extraHTTPHeaders, ignoreHTTPSErrors, storageState} = options;
    const settings = Object.fromEntries(Object.entries({viewport, userAgent, locale, timezoneId, colorScheme, baseURL, extraHTTPHeaders,
      ignoreHTTPSErrors, storageState}).filter(([, value]) => value !== undefined));
    return browser.newContext(settings);
  };
  proto.launchServer = async function launchServer() { throw new Error(message); };
  return playwright;
};
