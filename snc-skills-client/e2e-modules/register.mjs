// Loaded with --import (or NODE_OPTIONS) for E2E runs: lets ES module projects import 'snc-e2e', and the bundled
// '@playwright/test' when the project has none (NODE_PATH covers only require()). While the app runs E2E, plain
// '@playwright/test' tests of the project run in the SNC work browser (resolve-hooks.mjs).
// Any Playwright that would start a browser of its own is connected to the work browser (work-browser-only.cjs),
// so browser work always shows in the app.
import module from 'node:module';
import {loadSync, resolveSync} from './resolve-hooks.mjs';

module.register('./resolve-hooks.mjs', import.meta.url);
// require() of CommonJS projects goes through synchronous hooks (Node 22.15+ / Electron's Node).
if (typeof module.registerHooks === 'function') module.registerHooks({resolve: resolveSync, load: loadSync});
