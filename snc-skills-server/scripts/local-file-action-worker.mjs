import { createHash, randomUUID } from "node:crypto";
import { link, lstat, readFile, realpath, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const invalid = reason => { throw Object.assign(new Error(reason), { code: reason }); };
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const privateName = /^(?:\.)|secret|credential|password|api[-_]?key|private[-_]?key|token|^(?:logs?|cookies?|backups?|node_modules|local-preserved|sncworkbench|runtime|ai-data-bank|ai-skills)$/iu;
const allowed = /\.(?:txt|md|csv|[cm]?[jt]sx?|css|html|py|java|kt|cs|go|rs|sql)$/iu;
const requestKinds = { 추가: "create", 변경: "replace", 삭제: "remove" };
const maxSize = 65536;

export function parseFileAction(prompt) {
  const edit = /^파일\s+(추가|변경)\s+([^:\r\n]+):[ \t]*(?:\r?\n)?([\s\S]*)$/u.exec(prompt.trimStart());
  const remove = /^파일\s+(삭제)\s+([^\r\n]+)$/u.exec(prompt.trim());
  const match = edit ?? remove;
  if (!match) return null;
  return { kind: requestKinds[match[1]], relative: match[2].trim(), content: match[3] ?? null };
}

async function metadata(file) {
  try { return await lstat(file); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

export async function inspectFileAction(root, relative) {
  if (/\/snclabs\/main(?:\/|$)/iu.test(root.replaceAll('\\','/'))) invalid('CONSOLE_FILE_PATH_DENIED');
  const segments = relative.split("/");
  if (relative.length > 360 || segments.length > 12 || !allowed.test(relative) ||
      segments.some(part => !part || privateName.test(part) ||
        /[\\:\x00-\x1f?*<>|"]|^[ ]|[ .]$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/iu.test(part)) ||
      root.split(path.sep).some(part => privateName.test(part))) invalid("CONSOLE_FILE_PATH_DENIED");
  if (await realpath(root) !== root) invalid("CONSOLE_FILE_PATH_DENIED");
  let parent = root;
  for (const segment of segments.slice(0,-1)) {
    parent = path.join(parent, segment);
    const info = await metadata(parent);
    if (!info?.isDirectory() || info.isSymbolicLink() || await realpath(parent) !== parent)
      invalid("CONSOLE_FILE_PATH_DENIED");
  }
  const target = path.join(parent, segments.at(-1));
  const info = await metadata(target);
  if (!info) return { target, hash: null };
  if (!info.isFile() || info.nlink !== 1 || info.size > maxSize || await realpath(target) !== target)
    invalid("CONSOLE_FILE_PATH_DENIED");
  const bytes = await readFile(target);
  const after = await metadata(target);
  if (!after || after.ino !== info.ino || after.dev !== info.dev || after.size !== bytes.length ||
      after.mtimeMs !== info.mtimeMs || bytes.length > maxSize) invalid("CONSOLE_FILE_CHANGED");
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { invalid("CONSOLE_FILE_PATH_DENIED"); }
  if (text.includes("\0")) invalid("CONSOLE_FILE_PATH_DENIED");
  return { target, hash: digest(bytes) };
}

async function applyFileAction(root, action) {
  const { relative, content, kind, expected } = action;
  const before = await inspectFileAction(root, relative);
  if (before.hash !== expected || ((kind === "create") !== (before.hash === null)))
    invalid("CONSOLE_FILE_CHANGED");
  let afterHash = null;
  if (kind === "remove") {
    await unlink(before.target);
  } else {
    if (!["create", "replace"].includes(kind) || typeof content !== "string" || Buffer.byteLength(content) > maxSize)
      invalid("CONSOLE_FILE_PATH_DENIED");
    const bytes = Buffer.from(content, "utf8");
    afterHash = digest(bytes);
    const temporary = path.join(path.dirname(before.target), ".snc-write-" + randomUUID() + ".tmp");
    await writeFile(temporary, bytes, { flag: "wx", mode: 0o600 });
    try {
      if ((await inspectFileAction(root, relative)).hash !== expected) invalid("CONSOLE_FILE_CHANGED");
      if (kind === "create") await link(temporary, before.target);
      else await rename(temporary, before.target);
    } finally { await unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; }); }
  }
  const after = await inspectFileAction(root, relative);
  if (after.hash !== afterHash) invalid("CONSOLE_FILE_VERIFICATION_FAILED");
  return { kind, relative, before: before.hash, after: after.hash };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { root, action } = JSON.parse(await readFile("action.json", "utf8"));
  const result = await applyFileAction(root, action);
  await writeFile("verified.json", JSON.stringify(result), { flag: "wx", mode: 0o600 });
}
