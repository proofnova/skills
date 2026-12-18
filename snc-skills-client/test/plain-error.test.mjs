import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {gitProgram, hasGit, resetGitProgram} from '../git-program.mjs';
import {plainError} from '../plain-error.mjs';

// No "ENOENT" for the user: system errors in a message are said plainly; the rest of the message stays.
test('system errors (ENOENT, EACCES …) are said plainly', () => {
  assert.equal(plainError('spawn git ENOENT'), 'Git 실행 파일을 찾지 못했습니다(설치되어 있지 않거나 PATH에 없습니다)');
  assert.equal(plainError('Codex 작업이 실패했습니다: spawn C:\\app\\codex\\win32-x64\\bin\\codex.exe ENOENT'),
    'Codex 작업이 실패했습니다: Codex 실행 파일을 찾지 못했습니다(설치되어 있지 않거나 PATH에 없습니다)');
  assert.equal(plainError("ENOENT: no such file or directory, open '/tmp/x/a.txt'"), '파일이나 폴더를 찾을 수 없습니다(지워졌거나 옮겨졌습니다): /tmp/x/a.txt');
  assert.equal(plainError("EACCES: permission denied, scandir 'C:\\Users\\me\\My Music'"), '접근 권한이 없습니다: C:\\Users\\me\\My Music');
  assert.doesNotMatch(plainError('read failed: ENOENT'), /ENOENT/u);
  assert.equal(plainError('Git 작업을 완료하지 못했습니다.\nerror: x'), 'Git 작업을 완료하지 못했습니다.\nerror: x');
});

// Git on PATH, else where Git for Windows installs itself; none: the app works without Git (no "spawn git ENOENT").
test('Git is found on PATH or in the Windows install folders, and its absence is known', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'snc-git-program-'));
  t.after(async () => { resetGitProgram(); await rm(root, {recursive: true, force: true}); });
  const programs = path.join(root, 'Program Files');
  await mkdir(path.join(programs, 'Git', 'cmd'), {recursive: true});
  await writeFile(path.join(programs, 'Git', 'cmd', 'git.exe'), '');
  resetGitProgram();
  assert.equal(gitProgram({platform: 'win32', env: {PATH: path.join(root, 'nothing'), ProgramFiles: programs}}), path.join(programs, 'Git', 'cmd', 'git.exe'));
  resetGitProgram();
  assert.equal(hasGit({platform: 'linux', env: {PATH: path.join(root, 'nothing')}}), false);
  assert.equal(gitProgram({platform: 'linux', env: {PATH: path.join(root, 'nothing')}}), 'git');
  // Installed later: found again after a minute, without restarting the app.
  const bin = path.join(root, 'bin');
  await mkdir(bin);
  await writeFile(path.join(bin, 'git'), '');
  assert.equal(hasGit({platform: 'linux', env: {PATH: bin}, now: Date.now()}), false, 'not looked for again at once');
  assert.equal(hasGit({platform: 'linux', env: {PATH: bin}, now: Date.now() + 61_000}), true);
});
