// The Git program the app runs: on PATH, else (Windows) where Git for Windows installs itself — the app may have been
// started before Git was put on PATH, or Git was installed for this user only. Without any Git the app compares
// work folders without Git (file-changes.mjs) instead of failing with "spawn git ENOENT".
// A missing Git is looked for again after a minute, so installing Git needs no restart of the app.
import {existsSync} from 'node:fs';
import path from 'node:path';

let found, checked = 0;
export function gitProgram({env = process.env, platform = process.platform, now = Date.now()} = {}) {
  if (found || (found === null && now - checked < 60_000)) return found ?? 'git';
  checked = now;
  const exe = platform === 'win32' ? 'git.exe' : 'git';
  const join = path.join;
  const delimiter = platform === 'win32' ? ';' : ':';
  for (const dir of String(env.PATH ?? env.Path ?? '').split(delimiter)) {
    const candidate = dir && join(dir.replace(/^"|"$/gu, ''), exe);
    if (candidate && existsSync(candidate)) return (found = candidate);
  }
  if (platform === 'win32') {
    const bases = [env.ProgramW6432, env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs')].filter(Boolean);
    for (const base of bases) for (const sub of [['Git', 'cmd', exe], ['Git', 'bin', exe]]) {
      const candidate = join(base, ...sub);
      if (existsSync(candidate)) return (found = candidate);
    }
  }
  found = null;
  return 'git';
}
// Whether this PC has a Git the app can run.
export const hasGit = options => { gitProgram(options); return Boolean(found); };
// For tests: forget what was found.
export function resetGitProgram() { found = undefined; checked = 0; }
