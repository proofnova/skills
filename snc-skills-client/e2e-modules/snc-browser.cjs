// What the E2E runs share about the browser they connect to (SNC_BROWSER_CDP):
// - its address: the work browser on this PC (http://127.0.0.1:port), or a viewer's browser on another PC for
//   공개 테스트 (http://IP:port — Chromium answers remote debugging only to an IP address);
// - with SNC_E2E_CURSOR=1 (공개 테스트), a cursor drawn on every page (snc-cursor.js) so the viewer sees where the test
//   points and clicks; SNC_E2E_SLOW_MO sets the pace.
const fs = require('node:fs');
const path = require('node:path');

function debuggingAddress(value) {
  const text = String(value ?? '').trim();
  return /^http:\/\/(?:127\.0\.0\.1|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-fA-F:]+\]):\d{1,5}\/?$/u.test(text) ? text : '';
}

function withCursor(browser) {
  if (process.env.SNC_E2E_CURSOR !== '1' || !browser || browser.__sncCursor) return browser;
  Object.defineProperty(browser, '__sncCursor', {value: true});
  const script = fs.readFileSync(path.join(__dirname, 'snc-cursor.js'), 'utf8');
  const prepare = async context => {
    await context.addInitScript(script).catch(() => {});
    for (const page of context.pages()) await page.evaluate(script).catch(() => {});
  };
  for (const context of browser.contexts()) void prepare(context);
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => { const context = await newContext(...args); await prepare(context); return context; };
  return browser;
}

module.exports = {debuggingAddress, withCursor};
