// Deterministic answer checks. Unlike model self-review these are evidence:
// each one parses or compiles something and never asks a model for an opinion.
// Code is only compiled (vm.Script), never run.
import vm from "node:vm";
import { spawnSync } from "node:child_process";

const fencePattern = /^(\s*)(`{3,}|~{3,})([^\n`]*)$/gmu;
const hangul = /[가-힣]/gu;
const latin = /[A-Za-z]/gu;

// Fenced code blocks with their info-string language; unterminated fences are reported separately.
export function codeBlocks(text) {
  const blocks = [];
  const lines = String(text ?? "").split("\n");
  let open = null;
  for (let index = 0; index < lines.length; index++) {
    const match = /^\s*(`{3,}|~{3,})\s*([^\s`]*)?.*$/u.exec(lines[index]);
    if (!match) { open?.body.push(lines[index]); continue; }
    if (!open) open = { marker: match[1], language: (match[2] ?? "").toLowerCase(), body: [], line: index + 1 };
    else if (match[1][0] === open.marker[0] && match[1].length >= open.marker.length && !match[2]) {
      blocks.push({ language: open.language, code: open.body.join("\n"), line: open.line });
      open = null;
    } else open.body.push(lines[index]);
  }
  return { blocks, unterminated: open ? open.line : null };
}

function proseOf(text) {
  return String(text ?? "").replace(/(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\s*\1[^\S\n]*(?=\n|$)/gu, " ").replace(fencePattern, "").replace(/`[^`\n]*`/gu, " ")
    .replace(/https?:\/\/\S+/gu, " ");
}

// Module syntax is rewritten to script syntax so vm.Script can compile it without running it.
function compileJavaScript(code) {
  const script = code
    .replace(/^\s*import\s+(?:[\s\S]*?\s+from\s+)?["'][^"']+["'];?/gmu, match => match.replace(/[^\n]/gu, " "))
    .replace(/^(\s*)export\s+default\s+(?=(?:async\s+)?function\b|class\b)/gmu, "$1")
    .replace(/^(\s*)export\s+default\s+/gmu, "$1void ")
    .replace(/^(\s*)export\s+(?=(?:async\s+)?function\b|class\b|const\b|let\b|var\b)/gmu, "$1")
    .replace(/^\s*export\s*\*\s*(?:as\s+[\w$]+\s+)?from\s*["'][^"']+["'];?/gmu, match => match.replace(/[^\n]/gu, " "))
    .replace(/^\s*export\s*\{[^}]*\}(?:\s*from\s*["'][^"']+["'])?;?/gmu, match => match.replace(/[^\n]/gu, " "))
    .replace(/\bimport\.meta\b/gu, "({})");
  try { new vm.Script("(async function(){\n" + script + "\n})", { filename: "answer.js" }); return null; }
  catch (error) {
    // Top-level await or return inside the wrapper is fine; anything else is a real syntax error.
    return error instanceof SyntaxError ? error.message : null;
  }
}

// Python is parsed with ast.parse in an isolated interpreter; nothing is executed. Skipped when no Python exists.
let pythonCommand;
function parsePython(code) {
  if (pythonCommand === undefined) {
    pythonCommand = null;
    for (const name of process.platform === "win32" ? ["py", "python"] : ["python3", "python"]) {
      const probe = spawnSync(name, ["-I", "-c", "import ast"], { timeout: 3000, windowsHide: true });
      if (probe.status === 0) { pythonCommand = name; break; }
    }
  }
  if (!pythonCommand) return undefined;
  const result = spawnSync(pythonCommand, ["-I", "-c", "import ast,sys\ntry:\n ast.parse(sys.stdin.read())\nexcept SyntaxError as e:\n print(f'{e.msg} (line {e.lineno})'); sys.exit(1)"],
    { input: code, timeout: 5000, encoding: "utf8", windowsHide: true });
  if (result.status === 0) return null;
  return result.status === 1 && result.stdout.trim() ? result.stdout.trim().slice(0, 200) : undefined;
}

// Unclosed brackets or strings at the end of a block usually mean the code was cut off.
function unclosed(code, { hash = false, dash = false, backtick = false, singleQuote = true, lineComment = true } = {}) {
  const stack = [], pairs = { ")": "(", "]": "[", "}": "{" };
  for (let index = 0; index < code.length; index++) {
    const char = code[index], next = code[index + 1];
    if ((lineComment && char === "/" && next === "/" && code[index - 1] !== ":") || (hash && char === "#") || (dash && char === "-" && next === "-")) { index = code.indexOf("\n", index); if (index < 0) break; continue; }
    if (char === "/" && next === "*") { index = code.indexOf("*/", index + 2); if (index < 0) return "닫히지 않은 주석"; index++; continue; }
    if ((singleQuote && char === "'") || char === "\"" || (backtick && char === "`")) {
      let end = index + 1;
      while (end < code.length && code[end] !== char) end += code[end] === "\\" ? 2 : 1;
      if (end >= code.length) return "닫히지 않은 문자열";
      index = end;
      continue;
    }
    if ("([{".includes(char)) stack.push(char);
    else if (pairs[char]) { if (stack.at(-1) !== pairs[char]) return "짝이 맞지 않는 " + char; stack.pop(); }
  }
  return stack.length ? "닫히지 않은 " + stack.join("") : null;
}

function parsesJson(text) {
  try { JSON.parse(text); return true; } catch { return false; }
}

function hasMarkdownTable(text) {
  return /^\s*\|?.+\|.+\n\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/mu.test(text) || /<table\b/iu.test(text);
}

function containsJson(text, blocks) {
  if (blocks.some(block => (block.language === "json" || !block.language) && parsesJson(block.code.trim()))) return true;
  const trimmed = String(text).trim();
  return /^[{[]/u.test(trimmed) && parsesJson(trimmed);
}

const ratio = (text, pattern) => {
  const letters = (text.match(hangul) ?? []).length + (text.match(latin) ?? []).length;
  return letters ? (text.match(pattern) ?? []).length / letters : 0;
};

const placeholder = /(?:\bTODO\b|\bFIXME\b|\bTBD\b|<(?:your|insert|여기에)[^>]{0,40}>|\[(?:insert|여기에)[^\]]{0,40}\]|(?:^|\n)\s*(?:\/\/|#)\s*\.\.\.\s*(?:\n|$)|(?:^|\n)\s*\.\.\.\s*(?:\n|$))/iu;

/**
 * Returns one entry per applicable check: {id, ok, detail}. Only checks that apply to
 * this request and answer appear, so an empty list means nothing could be checked.
 */
export function runChecks({ request = "", answer = "" }) {
  const results = [];
  const add = (id, ok, detail = "") => results.push({ id, ok, detail });
  const text = String(answer ?? "");
  const { blocks, unterminated } = codeBlocks(text);
  add("fences", unterminated === null, unterminated === null ? "" : "코드 블록이 " + unterminated + "번째 줄에서 열리고 닫히지 않았다");
  if (!placeholder.test(request)) {
    const found = placeholder.exec(text);
    add("placeholder", !found, found ? "미완성 표시가 남아 있다: " + found[0].trim().slice(0, 40) : "");
  }
  for (const block of blocks) {
    if (block.language === "json" && block.code.trim()) {
      add("json", parsesJson(block.code.trim()), parsesJson(block.code.trim()) ? "" : block.line + "번째 줄 JSON 블록이 JSON 문법에 맞지 않는다");
    }
    if (["js", "javascript", "mjs", "cjs", "node"].includes(block.language) && block.code.trim()) {
      const error = compileJavaScript(block.code);
      add("javascript", !error, error ? block.line + "번째 줄 JavaScript 블록 구문 오류: " + error : "");
    }
    if (["py", "python", "python3"].includes(block.language) && block.code.trim()) {
      const error = parsePython(block.code);
      if (error !== undefined) add("python", !error, error ? block.line + "번째 줄 Python 블록 구문 오류: " + error : "");
    }
    if (["sql", "postgresql", "mysql", "sqlite", "plsql", "tsql"].includes(block.language) && block.code.trim()) {
      const error = unclosed(block.code, { dash: true, lineComment: false });
      add("sql", !error, error ? block.line + "번째 줄 SQL 블록: " + error : "");
    }
    if (["ts", "typescript", "tsx", "java", "c", "cpp", "c++", "cs", "csharp", "go", "rust", "rs", "kotlin", "kt", "swift", "php", "css", "scss"].includes(block.language) && block.code.trim()) {
      const error = unclosed(block.code, { backtick: ["ts", "typescript", "tsx", "go"].includes(block.language), hash: block.language === "php", singleQuote: !["rust", "rs"].includes(block.language), lineComment: block.language !== "css" });
      add("brackets", !error, error ? block.line + "번째 줄 " + block.language + " 블록: " + error : "");
    }
  }
  // Only an explicit request for a table as output counts; "orders 테이블" names a database table.
  if (/표로|표\s*(?:형식|형태)|표를\s*(?:만들|작성|그려|넣)|테이블\s*(?:형식|형태)|테이블로|(?:as|in(?:to)?) a (?:markdown )?table|markdown table|tabulate/iu.test(request) &&
    !/표\s*(?:없이|말고|대신)|without (?:a )?table/iu.test(request)) {
    add("table", hasMarkdownTable(text), hasMarkdownTable(text) ? "" : "표를 요청했지만 Markdown 표가 없다");
  }
  if (/JSON\s*(?:으로|형식|형태|객체|만)|(?:in|as|return|output)\s+(?:valid\s+)?JSON/iu.test(request)) {
    const ok = containsJson(text, blocks);
    add("json-output", ok, ok ? "" : "JSON을 요청했지만 파싱 가능한 JSON이 없다");
  }
  const prose = proseOf(text);
  const asksOther = /영어로|영문으로|in english|일본어로|중국어로/iu.test(request);
  if (!asksOther && ratio(proseOf(request), hangul) > 0.3 && (prose.match(latin) ?? []).length + (prose.match(hangul) ?? []).length >= 80) {
    const ok = ratio(prose, hangul) >= 0.2;
    add("language", ok, ok ? "" : "한국어 요청인데 설명이 한국어가 아니다");
  }
  return results;
}

export const failedChecks = checks => checks.filter(check => !check.ok);
