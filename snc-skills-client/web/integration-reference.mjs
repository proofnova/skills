const namePart = '[\\p{L}\\p{N}][\\p{L}\\p{N}_-]{0,59}';
const codeLiteral = '\\x60{3}[\\s\\S]*?(?:\\x60{3}|$)|\\x60[^\\x60\\r\\n]*\\x60';
const boundary = '(?<![\\p{L}\\p{N}_.@/\\\\-])';
const mention = boundary + '@(?:"([^"\\r\\n]{1,60})"|(' + namePart + '))(?![\\p{L}\\p{N}_/-])';
const pattern = new RegExp(codeLiteral + '|' + mention, 'gu');
const names = prompt => [...prompt.matchAll(pattern)].filter(match => match[1] !== undefined || match[2] !== undefined);
export const integrationName = name => typeof name === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,59}$/u.test(name);
export const normalizeIntegrationName = name => name.normalize('NFKC').trim().toLowerCase();
export const integrationReference = name => /^[-\p{L}\p{N}_]+$/u.test(name) ? '@'+name : '@"'+name+'"';
export const hasIntegrationReference = prompt => typeof prompt === 'string' && names(prompt).length > 0;

const incomplete = new RegExp(boundary+'@(?:"([^"\\r\\n]{0,60})|([\\p{L}\\p{N}_-]{0,60}))$', 'u');
const code = new RegExp(codeLiteral, 'gu');

export function integrationCompletion(text, caret) {
  const before = text.slice(0, caret);
  const match = incomplete.exec(before);
  if (!match) return null;
  const codeRanges = [...text.matchAll(code)];
  if (codeRanges.some(part => part.index <= match.index && part.index + part[0].length >= caret)) return null;
  const plain = before.replace(code, part => part.replace(/[^\n]/gu, ' '));
  if (plain.slice(plain.lastIndexOf('\n')+1).includes('`')) return null;
  if (integrationMentions(text).some(item => item.start < match.index && item.end > match.index)) return null;
  const after = text.slice(caret);
  const suffix = match[1] === undefined ? /^[\p{L}\p{N}_-]*/u.exec(after)[0] : /^[^"\r\n]{0,60}"/u.exec(after)?.[0]??'';
  if (match[1] === undefined && after[suffix.length] === '/') return null;
  return {start:match.index,end:caret+suffix.length,query:match[1]??match[2]};
}

function jsonAfter(text, offset) {
  const start = offset + (text.slice(offset).match(/^[ \t]*/u)?.[0].length ?? 0);
  if (text[start] !== '{') return {args:{}, end:offset};
  let depth = 0, quoted = false, escape = false;
  for (let at = start; at < Math.min(text.length, start + 8000); at++) {
    const char = text[at];
    if (quoted) {
      if (escape) escape = false;
      else if (char === '\\') escape = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) {
      try { return {args:JSON.parse(text.slice(start, at+1)), end:at+1}; }
      catch { break; }
    }
  }
  throw new Error('연결 이름 뒤의 JSON 인수를 확인하세요.');
}

export function integrationMentions(prompt, strict=false) {
  const mentions = [];
  let end = 0;
  for (const match of names(prompt)) {
    if (match.index < end) continue;
    const name = (match[1] ?? match[2]).trim();
    const nameEnd = match.index + match[0].length;
    let parsed;
    try { parsed = jsonAfter(prompt, nameEnd); }
    catch (error) {
      if (strict) throw error;
      mentions.push({name, start:match.index, end:prompt.length, nameEnd, incomplete:true});
      break;
    }
    end = parsed.end;
    mentions.push({name, start:match.index, end, nameEnd, args:parsed.args});
    if (strict && mentions.length > 4) throw new Error('한 작업 지시에서 연결을 최대 4번 호출할 수 있습니다.');
  }
  return mentions;
}

export function integrationCalls(prompt) {
  return integrationMentions(prompt,true).map(({name,args})=>({name,args}));
}
