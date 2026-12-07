// Files to save into the session's work folder from the command prompt:
// - an explicit instruction "파일 추가 경로: 내용", "파일 변경 경로: 내용" or "파일 삭제 경로";
// - in an answer, a fenced code block whose info string names the file: ```js path=src/app.js
const edit = /^\s*파일\s+(추가|변경|수정|저장)\s+([^:\r\n]+?)\s*:[ \t]*(?:\r?\n)?([\s\S]*)$/u;
const remove = /^\s*파일\s+삭제\s+([^\r\n]+?)\s*$/u;

export function relativePath(value) {
  const name = String(value ?? '').trim().replace(/^["'`]|["'`]$/gu, '').replaceAll('\\', '/').replace(/^\.\//u, '');
  if (!name || name.length > 360 || name.startsWith('/') || /^[a-z]:/iu.test(name)) return null;
  const parts = name.split('/');
  return parts.every(part => part && part !== '.' && part !== '..') ? name : null;
}

/** {name, content} for an explicit file instruction (content null to delete), or null. */
export function parseFileCommand(text) {
  if (typeof text !== 'string') return null;
  const removal = remove.exec(text);
  if (removal) { const name = relativePath(removal[1]); return name ? {name, content:null} : null; }
  const match = edit.exec(text);
  if (!match) return null;
  const name = relativePath(match[2]);
  return name ? {name, content:match[3]} : null;
}

/** The files an answer offers to save: fenced blocks with path=… in the info string (last block per path wins). */
export function fileProposals(text) {
  const found = new Map();
  let open = null;
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (open) {
      if (fence && fence[1][0] === open.marker[0] && fence[1].length >= open.marker.length && !fence[2].trim()) {
        if (open.name) found.set(open.name, open.lines.join('\n') + (open.lines.length ? '\n' : ''));
        open = null;
      } else open.lines.push(line);
      continue;
    }
    if (fence) {
      const named = /(?:^|\s)(?:path|file|파일)\s*[=:]\s*("[^"]+"|'[^']+'|\S+)/iu.exec(fence[2]);
      open = {marker:fence[1], name:named ? relativePath(named[1]) : null, lines:[]};
    }
  }
  return [...found].map(([name, content]) => ({name, content}));
}
