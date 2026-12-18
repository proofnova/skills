import {createRequire} from 'node:module';
import {readEndpoint} from './browser-endpoint.mjs';

const {debuggingAddress, withCursor} = createRequire(import.meta.url)('./e2e-modules/snc-browser.cjs');

export function withSNCBrowser(test) {
  return test.extend({
    browser: [async ({playwright, browserName}, use) => {
      if (browserName !== 'chromium') {
        throw new Error('SNC 브라우저 E2E는 Chromium 프로젝트에서 실행하세요.');
      }
      // SNC_BROWSER_CDP overrides; otherwise the work browser the SNC app has open is used.
      const address = process.env.SNC_BROWSER_CDP?.trim() || await readEndpoint() || '';
      if (!debuggingAddress(address)) {
        throw new Error('SNC 앱의 명령 프롬프트에서 작업 브라우저를 여세요(예: "E2E 브라우저 열어줘"). 다른 브라우저를 쓰려면 SNC_BROWSER_CDP를 설정하세요.');
      }
      const slowMo = Number(process.env.SNC_E2E_SLOW_MO ?? 0);
      if (!Number.isInteger(slowMo) || slowMo < 0 || slowMo > 2000) {
        throw new Error('SNC_E2E_SLOW_MO는 0~2000ms 정수로 설정하세요.');
      }
      const browser = withCursor(await playwright.chromium.connectOverCDP(address, {timeout: 10000, slowMo}));
      try {
        await use(browser);
      } finally {
        await browser.close();
      }
    }, {scope: 'worker'}],
  });
}
