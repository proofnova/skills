// Files to save into the session's work folder from the command prompt:
// - an explicit instruction "파일 추가 경로: 내용", "파일 변경 경로: 내용" or "파일 삭제 경로";
// - in an answer, a fenced code block whose info string names the file: ```js path=src/app.js
const edit = /^\s*파일\s+(추가|변경|수정|저장)\s+([^:\r\n]+?)\s*:[ \t]*(?:\r?\n)?([\s\S]*)$/u;
const remove = /^\s*파일\s+삭제\s+([^\r\n]+?)\s*$/u;
// "a.txt 삭제해줘", "src/old.js 파일 지워줘": a path that looks like a file, then delete.
const removeSaid = /^\s*((?:[\w.-]+\/)*[\w-][\w.-]*\.[\w]{1,10})\s*(?:파일)?\s*(?:을|를)?\s*(?:삭제|지워|제거)(?:\s*(?:해\s*줘|해\s*주세요|해|하기|줘|주세요))?\s*[.!~]*\s*$/u;
// Paths of files the instruction mentions ("a.txt 수정해줘", "src/app.js의 버그"), checked against the work folder.
const mentioned = /(?:^|[\s"'`(\[])((?:[\w.-]+\/)*[\w-][\w.-]*\.[A-Za-z0-9]{1,10})(?=$|[\s"'`)\],:;!?]|[가-힣])/gu;
export function mentionedPaths(text) {
  const names = new Set();
  for (const match of String(text ?? '').matchAll(mentioned)) {
    if (/:\/\//u.test(text.slice(Math.max(0, match.index - 12), match.index + 1))) continue;
    const name = relativePath(match[1]);
    if (name && !/^www\./iu.test(name)) names.add(name);
  }
  return [...names].slice(0, 4);
}

export const isRemoval = info => /(?:^|\s)(?:delete|remove|삭제)(?:\s|$)/iu.test(String(info ?? ''));

export function relativePath(value) {
  const name = String(value ?? '').trim().replace(/^["'`*]+|["'`*]+$/gu, '').replaceAll('\\', '/').replace(/^\.\//u, '');
  if (!name || name.length > 360 || name.startsWith('/') || /^[a-z]:/iu.test(name)) return null;
  const parts = name.split('/');
  return parts.every(part => part && part !== '.' && part !== '..') ? name : null;
}

/** {name, content} for an explicit file instruction (content null to delete), or null. */
export function parseFileCommand(text) {
  if (typeof text !== 'string') return null;
  const removal = remove.exec(text) ?? removeSaid.exec(text);
  if (removal) { const name = relativePath(removal[1]); return name ? {name, content:null} : null; }
  const match = edit.exec(text);
  if (!match) return null;
  const name = relativePath(match[2]);
  return name ? {name, content:match[3]} : null;
}

/** The files an answer offers to save: fenced blocks with path=… in the info string (last block per path wins).
 * A block whose info string also says delete (```delete path=old.js) proposes removing that file. */
// The file a block belongs to: path=… in its info string, or a file name ending the line just above it
// ("**src/app.js**", "`src/app.js`:", "### src/app.js", "파일: src/app.js").
const nameAbove = /(?:^|[\s`*_"'(：:#])((?:[\w.-]+\/)*[\w-][\w.-]*\.[A-Za-z0-9]{1,10})[`*_"')]*\s*[:：]?\s*$/u;
export const nameFromLine = line => !/:\/\//u.test(line ?? '') ? relativePath(nameAbove.exec(String(line ?? '').trim())?.[1]) : null;
export function codeBlocks(text) {
  const blocks = [];
  let open = null, above = '';
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (open) {
      if (fence && fence[1][0] === open.marker[0] && fence[1].length >= open.marker.length && !fence[2].trim()) {
        blocks.push({info:open.info, name:open.name, remove:open.remove, content:open.lines.join('\n') + (open.lines.length ? '\n' : '')});
        open = null;
      } else open.lines.push(line);
      continue;
    }
    if (fence) {
      // A block closed on its own line (```delete path=old.txt``` or ``): it has no body and opens nothing.
      const closed = /^(.*?)\s*`{2,}\s*$/u.exec(fence[2]);
      const info = (closed ? closed[1] : fence[2]).trim();
      const named = /(?:^|\s)(?:path|file|파일)\s*[=:]\s*("[^"]+"|'[^']+'|\S+)/iu.exec(info);
      const guessed = !named && !/:\/\//u.test(above) ? nameAbove.exec(above)?.[1] : null;
      const block = {marker:fence[1], info, name:relativePath(named?.[1] ?? guessed), remove:isRemoval(info), lines:[]};
      if (closed) blocks.push({info, name:block.name, remove:block.remove, content:''});
      else open = block;
    } else if (line.trim()) above = line.trim();
  }
  return blocks;
}

export function fileProposals(text) {
  const found = new Map();
  for (const block of codeBlocks(text)) if (block.name) found.set(block.name, block.remove ? null : block.content);
  return [...found].map(([name, content]) => ({name, content}));
}
