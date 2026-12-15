// Module resolution hooks for E2E runs started by the SNC app (see register.mjs).
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';

const {debuggingAddress} = createRequire(import.meta.url)('./snc-browser.cjs');
const entry = new URL('./snc-e2e/index.mjs', import.meta.url).href;
const own = fileURLToPath(new URL('.', import.meta.url));
const playwright = /^(?:@playwright\/test|playwright|playwright-core)(?:\/|$)/u;

/**
 * A plain Playwright test of the project ("import {test} from '@playwright/test'") also runs in the SNC work browser:
 * while the app runs E2E (SNC_BROWSER_CDP is set) the project's own files get snc-e2e, which is that same Playwright
 * Test with its browser connected to the work browser. Nothing has to be downloaded and the run shows in the app.
 * Playwright itself (under node_modules) and snc-e2e keep the real module.
 */
export function workBrowserTest(specifier, parentURL, address = process.env.SNC_BROWSER_CDP) {
  if (specifier !== '@playwright/test' || !debuggingAddress(address)) return false;
  if (!parentURL?.startsWith('file:')) return false;
  const parent = fileURLToPath(parentURL);
  return !parent.startsWith(own) && !/[\\/]node_modules[\\/]/u.test(parent);
}

export async function resolve(specifier, context, next) {
  if (specifier === 'snc-e2e' || workBrowserTest(specifier, context.parentURL)) return {url: entry, shortCircuit: true};
  try {
    return await next(specifier, context);
  } catch (error) {
    // The project has no Playwright of its own: the one that comes with the app, resolved as the importer asked
    // (import gets the ES module entry, require the CommonJS one).
    if (playwright.test(specifier)) {
      try { return await next(specifier, {...context, parentURL: import.meta.url}); } catch {}
    }
    throw error;
  }
}

/** The same for require() (CommonJS projects), as a synchronous hook. */
export function resolveSync(specifier, context, next) {
  if (!context.conditions?.includes?.('require')) return next(specifier, context);
  if (specifier === 'snc-e2e' || workBrowserTest(specifier, context.parentURL))
    return {url: new URL('./snc-e2e/index.js', import.meta.url).href, format: 'commonjs', shortCircuit: true};
  return next(specifier, context);
}

const workBrowserOnly = path.join(own, 'work-browser-only.cjs');
const playwrightEntry = /[\\/]playwright-core[\\/]index\.js$/u;
/** playwright-core's entry (every copy: the project's, the app's) ends by handing its exports to work-browser-only. */
const isEntry = url => url.startsWith('file:') && playwrightEntry.test(fileURLToPath(url));
const patched = source => String(source) + `\n;require(${JSON.stringify(workBrowserOnly)})(module.exports);\n`;
export function loadSync(url, context, next) {
  const result = next(url, context);
  if (!isEntry(url)) return result;
  return {...result, format: result.format ?? 'commonjs', source: patched(result.source ?? readFileSync(fileURLToPath(url)))};
}
/** The same for modules loaded through the asynchronous hooks (import of a CommonJS package, and what it requires). */
export async function load(url, context, next) {
  const result = await next(url, context);
  if (!isEntry(url)) return result;
  return {...result, format: result.format ?? 'commonjs', source: patched(result.source ?? readFileSync(fileURLToPath(url)))};
}
