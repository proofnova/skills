// Playwright Test whose browser is the SNC work browser: import {test, expect} from 'snc-e2e'.
// The SNC app runs E2E tests with SNC_BROWSER_CDP set to the work browser it has open, so the run shows live in the app;
// during those runs a plain '@playwright/test' import of the project resolves here too (see resolve-hooks.mjs).
// The project's own Playwright when it has one (its runner loaded it), otherwise the one that comes with the app.
const base = require((() => {
  try { return require.resolve('@playwright/test', {paths: [process.cwd()]}); } catch { return '@playwright/test'; }
})());

const {debuggingAddress, withCursor} = require('../snc-browser.cjs');

const test = base.test.extend({
  // Pages open by relative path against the folder the SNC agent serves, unless the project sets its own baseURL.
  baseURL: [process.env.SNC_BASE_URL || undefined, {option: true}],
  browser: [async ({playwright, browserName, headless, channel, launchOptions}, use) => {
    if (browserName !== 'chromium') {
      // Firefox and WebKit projects launch as usual (their browsers must be installed).
      const browser = await playwright[browserName].launch({...launchOptions, headless, ...(channel ? {channel} : {})});
      try { await use(browser); } finally { await browser.close(); }
      return;
    }
    const address = debuggingAddress(process.env.SNC_BROWSER_CDP);
    if (!address)
      throw new Error('SNC 앱의 명령 프롬프트에서 E2E를 실행하세요 (작업 브라우저 주소 SNC_BROWSER_CDP가 없습니다).');
    const slowMo = Math.min(2000, Math.max(0, Number(process.env.SNC_E2E_SLOW_MO || 0) || 0));
    const browser = withCursor(await playwright.chromium.connectOverCDP(address, {timeout: 10000, slowMo}));
    try { await use(browser); } finally { await browser.close(); }
  }, {scope: 'worker'}],
});

// Callable like '@playwright/test' itself (const test = require('@playwright/test')), with its other exports beside it.
for (const key of Object.keys(base)) if (!(key in test)) test[key] = base[key];
test.test = test;
test.default = test;
module.exports = test;
