// Reuse support for the work agent: what the project already offers (its exported functions, with the comment above
// each), and where a change copies code that already exists elsewhere, so the agent imports or extracts shared code
// instead of writing it again.
import {readFile, stat} from 'node:fs/promises';
import path from 'node:path';

const sourceFile = /\.(?:[cm]?[jt]sx?|py|go)$/iu;
const testFile = /(?:^|\/)(?:tests?|__tests__|e2e|spec|fixtures?|mocks?|__mocks__)\/|(?:[._-](?:test|spec)\.[^/]+|(?:^|\/)test_[^/]+\.py|_test\.(?:py|go))$/iu;
const generated = /(?:^|\/)(?:vendor|third_party|public|static|assets)\/|\.min\.[cm]?js$|\.d\.ts$|\.bundle\.|(?:^|\/)(?:[\w.-]+\.config|setup)\.[cm]?[jt]s$/iu;
const sharedFolder = /(?:^|\/)(?:utils?|lib|libs|common|shared|helpers?|core|services?|format\w*|validat\w*)(?:\/|\.[^/]+$)/iu;
const maxBytes = 200_000;

export const isSource = name => sourceFile.test(name) && !testFile.test(name) && !generated.test(name);

async function sourceText(root, name) {
  const full = path.join(root, name);
  const info = await stat(full).catch(() => null);
  if (!info?.isFile() || info.size > maxBytes) return null;
  return readFile(full, 'utf8').catch(() => null);
}

const shortParams = text => String(text ?? '').replace(/\s+/gu, ' ').replace(/\s*=\s*[^,)]+/gu, '').trim().slice(0, 60);

/** The exported (public) functions and classes of one source file: [{name, params, note, line}]. */
export function exportsOf(name, text) {
  const lines = String(text ?? '').split('\n');
  const found = [];
  // The first sentence of the comment block right above (its top line), cut to 80 characters.
  const comment = index => {
    let top = '';
    for (let at = index - 1; at >= 0 && at >= index - 12; at--) {
      const line = lines[at].trim();
      const match = line && /^(?:\/\/+|#|\*|\/\*\*?)\s*(.*?)\s*(?:\*\/)?$/u.exec(line);
      if (!match) break;
      if (match[1] && !/^(?:@|eslint|noqa|type:)/iu.test(match[1])) top = match[1];
    }
    return top.slice(0, 80);
  };
  const docstring = index => {
    const match = /^\s+(?:[rub]?)("""|''')\s*(.*?)\s*(?:\1)?\s*$/u.exec(lines[index + 1] ?? '');
    return match?.[2]?.slice(0, 80) ?? '';
  };
  const add = (symbol, params, index, note) => { if (!found.some(item => item.name === symbol)) found.push({name: symbol, params: params === null ? null : shortParams(params), note: note || comment(index), line: index + 1}); };
  if (/\.py$/iu.test(name)) {
    lines.forEach((line, index) => {
      const fn = /^(?:async\s+)?def\s+([A-Za-z]\w*)\s*\(([^)]*)\)?/u.exec(line);
      if (fn) add(fn[1], fn[2].replace(/\bself,?\s*/u, ''), index, docstring(index));
      const cls = /^class\s+([A-Za-z]\w*)/u.exec(line);
      if (cls) add(cls[1], null, index, docstring(index));
    });
    return found;
  }
  if (/\.go$/iu.test(name)) {
    lines.forEach((line, index) => {
      const fn = /^func\s+(?:\([^)]*\)\s*)?([A-Z]\w*)\s*\(([^)]*)\)?/u.exec(line);
      if (fn) add(fn[1], fn[2], index);
    });
    return found;
  }
  lines.forEach((line, index) => {
    let match = /^export\s+(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)?/u.exec(line);
    if (match) return add(match[1], match[2], index);
    match = /^export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:function\s*\*?\s*\w*\s*\(([^)]*)\)?|\(([^)]*)\)?\s*(?::[^=]+)?=>|([A-Za-z_$][\w$]*)\s*=>)/u.exec(line);
    if (match) return add(match[1], match[2] ?? match[3] ?? match[4], index);
    match = /^export\s+(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/u.exec(line);
    if (match) return add(match[1], null, index);
    match = /^(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function\s*\w*\s*\(([^)]*)\)?|\(([^)]*)\)?\s*=>)?/u.exec(line);
    if (match) return add(match[1], match[2] ?? match[3], index);
  });
  // export {a, b} / module.exports = {a, b}: the names, with the signature of the local function when there is one.
  const text_ = lines.join('\n');
  for (const list of text_.matchAll(/(?:^export\s*\{([^}]*)\}|module\.exports\s*=\s*\{([^}]*)\})/gmu)) {
    for (const part of (list[1] ?? list[2]).split(',')) {
      const [local, exported = local] = part.split(/\s+as\s+|\s*:\s*/u).map(item => item.trim());
      if (!/^[A-Za-z_$][\w$]*$/u.test(exported ?? '')) continue;
      const index = lines.findIndex(line => new RegExp(`^(?:async\\s+)?function\\s*\\*?\\s*${local.replace(/\$/gu, '\\$')}\\s*\\(|^(?:const|let|var)\\s+${local.replace(/\$/gu, '\\$')}\\s*=`, 'u').test(line));
      const params = index >= 0 ? /\(([^)]*)\)?/u.exec(lines[index])?.[1] : null;
      add(exported, params, Math.max(0, index));
    }
  }
  return found;
}

/**
 * The project's reusable functions as short lines ("src/format.js: formatWon(value) — 금액 표시 …"), shared folders and
 * files near the task first, within budget characters. files: the project's file names (relative, "/"-separated).
 */
export async function helperIndex(root, files, {near = [], budget = 3000, maxFiles = 400} = {}) {
  const nearDirs = new Set(near.map(name => path.posix.dirname(name)));
  const rank = name => (sharedFolder.test(name) ? 0 : 2) + (nearDirs.has(path.posix.dirname(name)) ? 0 : 1);
  const sources = files.filter(isSource).sort((a, b) => rank(a) - rank(b) || a.split('/').length - b.split('/').length || a.localeCompare(b)).slice(0, maxFiles);
  const lines = [];
  let used = 0, more = 0;
  for (const name of sources) {
    const text = await sourceText(root, name);
    if (!text) continue;
    const items = exportsOf(name, text).slice(0, 12);
    if (!items.length) continue;
    const line = `${name}: ` + items.map(item => `${item.name}${item.params === null ? '' : `(${item.params})`}${item.note ? ' — ' + item.note : ''}`).join('; ');
    if (used + line.length > budget) { more++; continue; }
    lines.push(line);
    used += line.length + 1;
  }
  if (more) lines.push(`(…그 밖에 ${more}개 파일; search로 찾으세요)`);
  return lines.join('\n');
}

// A line as code, not text: no spaces or comments, and local names replaced, so the same logic with renamed
// variables (value / next) still matches. Property names, strings, regexes and numbers stay.
const keywords = new Set('if else for while do return const let var function async await new throw try catch finally typeof instanceof in of class extends import export from default switch case break continue yield delete void this null undefined true false def elif lambda not and or is pass raise with as except self None True False func go defer range struct type interface package'.split(' '));
export function codeKey(line) {
  let text = line.replace(/(?:^|\s)(?:\/\/|#(?!\[)).*$/u, '').trim();
  if (!text || /^(?:import\b|from\s+\S+\s+import\b|export\s*\{|\}?\s*from\s|package\s|['"]use )/u.test(text)) return '';
  // A declared function's or class's own name stays, so two different functions' first lines do not match.
  text = text.replace(/(?<![.\w$'"`])([A-Za-z_$][\w$]*)/gu, (match, word, at, whole) =>
    keywords.has(word) || /(?:function\*?|def|class|func)\s+$/u.test(whole.slice(Math.max(0, at - 12), at)) ? word : '·');
  text = text.replace(/\s+/gu, '');
  return text.replace(/[{}();,·:]/gu, '').length >= 14 ? text : '';
}

/**
 * Code the change copies from elsewhere: runs of the changed files' lines (at least `minChars` of code) that also
 * appear in another source file, or twice among the changed files. changed: [{path, added: Set<line number>|null}]
 * (null: the whole file is new). Returns [{file, lines: [from, to], other, otherLines: [from, to]}], at most `limit`.
 */
export async function copiedCode(root, files, changed, {minChars = 70, minLinesChars = 45, limit = 4, maxFiles = 400} = {}) {
  const targets = changed.filter(item => isSource(item.path));
  if (!targets.length) return [];
  const index = new Map();
  const texts = new Map();
  const sources = [...new Set([...targets.map(item => item.path), ...files.filter(isSource)])].slice(0, maxFiles);
  for (const name of sources) {
    const text = await sourceText(root, name);
    if (text === null) continue;
    const lines = text.split('\n');
    texts.set(name, lines);
    lines.forEach((line, at) => {
      const key = codeKey(line);
      if (!key) return;
      if (!index.has(key)) index.set(key, []);
      index.get(key).push({name, line: at + 1});
    });
  }
  const found = [];
  for (const target of targets) {
    const lines = texts.get(target.path);
    if (!lines) continue;
    let run = null;
    const close = () => {
      // One long line, or a few consecutive lines that together are a real piece of logic.
      if (run && (run.chars >= minChars || (run.to > run.from && run.chars >= minLinesChars))) found.push({file: target.path, lines: [run.from, run.to], other: run.other, otherLines: [run.otherFrom, run.otherTo]});
      run = null;
    };
    for (let at = 0; at < lines.length; at++) {
      const number = at + 1;
      const key = codeKey(lines[at]);
      if (!key) continue;
      if (target.added && !target.added.has(number)) { close(); continue; }
      // Another place with this line: another file, or the same file outside the lines being looked at.
      const places = (index.get(key) ?? []).filter(place => place.name !== target.path || (target.added ? !target.added.has(place.line) : false));
      const next = run && places.find(place => place.name === run.other && place.line > run.otherTo && place.line <= run.otherTo + 3);
      if (next) { run.to = number; run.otherTo = next.line; run.chars += key.length; continue; }
      close();
      const first = places[0];
      if (first) run = {from: number, to: number, other: first.name, otherFrom: first.line, otherTo: first.line, chars: key.length};
    }
    close();
  }
  // One report per pair of places; the longest first.
  const seen = new Set();
  return found.sort((a, b) => (b.lines[1] - b.lines[0]) - (a.lines[1] - a.lines[0]))
    .filter(item => { const key = [item.file, item.other].sort().join('|'); if (seen.has(key)) return false; seen.add(key); return true; })
    .slice(0, limit);
}

/** The copied-code findings as a note for the agent (Korean), or '' when there are none. */
export function copiedNote(found, lead = '중복 코드: 방금 바꾼 코드가 다른 곳과 같습니다.') {
  if (!found.length) return '';
  const where = found.map(item => `- ${item.file}:${item.lines[0]}${item.lines[1] > item.lines[0] ? '-' + item.lines[1] : ''} ↔ ${item.other}:${item.otherLines[0]}${item.otherLines[1] > item.otherLines[0] ? '-' + item.otherLines[1] : ''}`);
  return [lead, ...where,
    '기존 함수가 있으면 import해서 쓰고, 같은 로직이 두 곳 이상이면 공통 함수(기존 유틸 위치)로 빼서 모든 곳이 그것을 쓰게 하세요(동작과 기존 export는 유지). 의도한 중복이면 그대로 두고 이유를 완료 요약에 쓰세요.'].join('\n');
}
