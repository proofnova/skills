// ES module entry of snc-e2e: the same test as index.js (one Playwright instance for require and import).
import {createRequire} from 'node:module';

const sncE2E = createRequire(import.meta.url)('./index.js');
export const {test, expect, devices, chromium, firefox, webkit, request, selectors, errors, defineConfig, mergeTests, mergeExpects} = sncE2E;
export default sncE2E.test;
