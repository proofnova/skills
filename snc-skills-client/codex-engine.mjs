// The Codex engine: Codex CLI (`codex exec --json`) does a task in the work folder, and the work agent shows its
// events as the work's steps and holds the result to the same checks as its own (the project's tests once more,
// the duplicate-code check and the independent review), sending Codex back with what is missing.
//
// Codex talks to the AI API set in 설정 only through a gateway on 127.0.0.1 inside the app: the gateway checks a
// random per-run token, adds the real API key and sends the request with the app's own connection (its trusted
// certificates). Codex never sees the key. The gateway also lets a server that only knows function tools serve
// Codex's apply_patch (a "custom" freeform tool): it is offered as a function with one string argument, and the
// server's calls are turned back into custom tool calls.
import {execFile, spawn} from 'node:child_process';
import http from 'node:http';
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {constants} from 'node:fs';
import {access, mkdir, readdir, readFile, realpath, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {repairPatch} from './patch-text.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

const triples = {
  'linux-x64': 'x86_64-unknown-linux-musl', 'linux-arm64': 'aarch64-unknown-linux-musl',
  'darwin-x64': 'x86_64-apple-darwin', 'darwin-arm64': 'aarch64-apple-darwin',
  'win32-x64': 'x86_64-pc-windows-msvc', 'win32-arm64': 'aarch64-pc-windows-msvc',
};
const target = ({platform = process.platform, arch = process.arch} = {}) => ({platform, arch,
  p: platform === 'win32' ? path.win32 : path.posix, exe: platform === 'win32' ? 'codex.exe' : 'codex', triple: triples[platform + '-' + arch]});

// The binary of an npm install of @openai/codex in one node_modules folder. Newer packages ship it in a platform
// package (@openai/codex-linux-x64 …, vendor/<triple>/bin/codex) installed beside the package or inside it; older ones
// kept it in the package's own vendor/<triple>/codex/codex. The `codex` command npm puts on PATH is only a Node
// script (bin/codex.js) that needs `node` on PATH, so the app runs the binary itself.
function npmCodex(folder, {p, platform, arch, triple, exe}) {
  if (!triple || !folder) return [];
  const platformPackage = `codex-${platform}-${arch}`, own = p.join(folder, '@openai', 'codex');
  return [p.join(folder, '@openai', platformPackage, 'vendor', triple, 'bin', exe),
    p.join(own, 'node_modules', '@openai', platformPackage, 'vendor', triple, 'bin', exe),
    p.join(own, 'vendor', triple, 'bin', exe), p.join(own, 'vendor', triple, 'codex', exe)];
}
// node_modules of an npm prefix: <prefix>\node_modules on Windows, <prefix>/lib/node_modules elsewhere.
const prefixModules = (prefix, {p, platform}) => prefix ? platform === 'win32' ? p.join(prefix, 'node_modules') : p.join(prefix, 'lib', 'node_modules') : '';

// SNC_CODEX_BIN may be relative: then it is from the app folder (snc-skills-client), e.g. codex/win32-x64/bin/codex.exe,
// so the same setting works wherever the folder is copied.
const codexOverride = (value, p = path) => p.isAbsolute(value) ? value : p.resolve(here, value);

// Where a Codex binary may be: SNC_CODEX_BIN, one bundled with the app, the npm package (in the app, beside every
// command folder on PATH, in the npm prefix and the usual per-user and system folders), PATH, and the copy that ships
// inside the ChatGPT / Codex desktop apps.
export function codexCandidates({env = process.env, platform = process.platform, arch = process.arch, resources} = {}) {
  const t = target({platform, arch}), {p, exe} = t;
  const npm = folder => npmCodex(folder, t);
  const home = env.HOME || env.USERPROFILE || '';
  const list = [];
  if (env.SNC_CODEX_BIN) list.push(codexOverride(env.SNC_CODEX_BIN, p));
  if (resources) list.push(p.join(resources, 'codex', exe));
  list.push(...npm(p.join(here, 'node_modules')));
  const delimiter = platform === 'win32' ? ';' : ':';
  for (const folder of String(env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean))
    list.push(p.join(folder, exe), ...npm(platform === 'win32' ? p.join(folder, 'node_modules') : prefixModules(p.dirname(folder), t)));
  list.push(...npm(prefixModules(env.npm_config_prefix || env.NPM_CONFIG_PREFIX, t)));
  if (platform === 'win32') {
    if (env.APPDATA) list.push(...npm(p.join(env.APPDATA, 'npm', 'node_modules')));
    for (const folder of [env.NVM_SYMLINK, env.ProgramFiles && p.join(env.ProgramFiles, 'nodejs')]) if (folder) list.push(...npm(p.join(folder, 'node_modules')));
    if (env.LOCALAPPDATA) list.push(p.join(env.LOCALAPPDATA, 'Programs', 'ChatGPT', 'resources', exe), p.join(env.LOCALAPPDATA, 'Programs', 'Codex', 'resources', exe),
      p.join(env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', exe));
    if (home) list.push(...npm(p.join(home, '.bun', 'install', 'global', 'node_modules')));
  } else {
    if (home) list.push(p.join(home, '.local', 'bin', exe), ...[['.npm-global', 'lib'], ['.local', 'lib'], ['.bun', 'install', 'global']]
      .flatMap(parts => npm(p.join(home, ...parts, 'node_modules'))));
    for (const folder of ['/usr/local/lib/node_modules', '/usr/lib/node_modules', '/opt/homebrew/lib/node_modules']) list.push(...npm(folder));
    list.push('/usr/local/bin/codex', '/opt/homebrew/bin/codex');
    if (platform === 'darwin') list.push('/Applications/ChatGPT.app/Contents/Resources/codex', '/Applications/Codex.app/Contents/Resources/codex');
    else list.push('/usr/lib/chatgpt/resources/codex', '/opt/ChatGPT/resources/codex');
  }
  return [...new Set(list)];
}

// Node version managers keep one npm prefix per version (nvm, fnm, nvm-windows, Node unpacked under ~/.local/opt):
// the newest version's global packages come first.
async function managerCandidates({env = process.env, platform = process.platform, arch = process.arch} = {}) {
  const t = target({platform, arch}), {p} = t;
  const home = env.HOME || env.USERPROFILE || '';
  const roots = platform === 'win32' ? [[env.NVM_HOME, version => p.join(version, 'node_modules')]]
    : [[home && p.join(home, '.nvm', 'versions', 'node'), version => prefixModules(version, t)],
      [home && p.join(home, '.local', 'share', 'fnm', 'node-versions'), version => prefixModules(p.join(version, 'installation'), t)],
      [home && p.join(home, '.local', 'opt'), version => prefixModules(version, t)]];
  const list = [];
  for (const [root, modules] of roots) {
    if (!root) continue;
    const versions = await readdir(root).catch(() => []);
    for (const name of versions.sort((a, b) => b.localeCompare(a, 'en', {numeric: true}))) list.push(...npmCodex(modules(p.join(root, name)), t));
  }
  return list;
}

// Asks the user's own shell where `codex` is (a login, interactive shell reads ~/.profile and ~/.bashrc, where nvm and
// the like put their PATH; an app started from the desktop menu does not have it). The npm Node launcher is mapped
// to its binary.
function shellCodex({env = process.env, platform = process.platform, arch = process.arch} = {}) {
  const t = target({platform, arch}), {p} = t;
  const [file, args] = platform === 'win32' ? ['where.exe', ['codex']] : [env.SHELL || '/bin/sh', ['-lic', 'command -v codex']];
  return new Promise(resolve => execFile(file, args, {timeout: 5000, windowsHide: true, env}, async (_error, stdout) => {
    const list = [];
    for (const line of String(stdout ?? '').split(/\r?\n/u).map(item => item.trim()).filter(item => p.isAbsolute(item))) {
      const real = await realpath(line).catch(() => line);
      if (/\.(?:cmd|ps1)$/iu.test(real)) list.push(...npmCodex(p.join(p.dirname(real), 'node_modules'), t));
      else if (/\.[cm]?js$/u.test(real)) list.push(...npmCodex(p.resolve(real, '..', '..', '..', '..'), t));
      else list.push(real);
    }
    resolve(list);
  }));
}

// A file that runs as Codex: executable and not a Node script (the npm launcher needs `node` on PATH).
async function runnable(candidate) {
  try {
    await access(candidate, constants.X_OK);
    return !/\.[cm]?js$/u.test(await realpath(candidate));
  } catch { return false; }
}

// SNC_CODEX_BIN when it is set and runs; one left over that points nowhere is passed over (nothing to set by hand).
export async function overrideCodex(env = process.env) {
  if (!env.SNC_CODEX_BIN) return null;
  const binary = codexOverride(env.SNC_CODEX_BIN);
  return await runnable(binary) ? binary : null;
}

// Finds Codex on this PC and, with `remember` (a file in the app's data), keeps where it was so the next start does
// not look again: the app sets itself up the first time it runs. SNC_CODEX_BIN always wins; a remembered file that is
// gone (Codex removed or updated to another folder) is looked for again.
export async function findCodex({remember, ...options} = {}) {
  const env = options.env ?? process.env;
  if (env.SNC_CODEX_BIN && await runnable(codexOverride(env.SNC_CODEX_BIN))) return codexOverride(env.SNC_CODEX_BIN);
  if (remember) {
    const kept = await readFile(remember, 'utf8').then(text => JSON.parse(text).path, () => null);
    if (typeof kept === 'string' && await runnable(kept)) return kept;
  }
  let found = null;
  for (const look of [async () => codexCandidates(options), () => managerCandidates(options), () => shellCodex(options)]) {
    for (const candidate of await look()) if (await runnable(candidate)) { found = candidate; break; }
    if (found) break;
  }
  if (found && remember) {
    await mkdir(path.dirname(remember), {recursive: true}).catch(() => {});
    await writeFile(remember, JSON.stringify({path: found, found: new Date().toISOString()}) + '\n').catch(() => {});
  }
  return found;
}

// Codex features that only add tools a work task does not need (and a smaller model may misuse).
export const codexDisabled = ['goals', 'image_generation', 'plugins', 'apps', 'browser_use', 'computer_use', 'tool_suggest', 'skill_search'];

const toml = value => JSON.stringify(String(value));

// The model entry Codex needs for a model it does not know: without it Codex falls back to metadata that offers no
// apply_patch and no plan tool. The instructions are Codex's own (codex-instructions.md, from the open-source Codex
// CLI, Apache-2.0).
export async function codexCatalog({model, contextWindow = 131072}) {
  const instructions = await readFile(path.join(here, 'codex-instructions.md'), 'utf8');
  return {models: [{
    slug: model, display_name: model, description: 'SNC AI API', default_reasoning_level: 'medium',
    supported_reasoning_levels: reasoningEfforts.map(effort => ({effort, description: effort})),
    shell_type: 'unified_exec', visibility: 'list', supported_in_api: true, priority: 1,
    apply_patch_tool_type: 'freeform', truncation_policy: {mode: 'tokens', limit: 10000},
    context_window: contextWindow, input_modalities: ['text'], experimental_supported_tools: [],
    supports_parallel_tool_calls: false, default_reasoning_summary: 'none', support_verbosity: false,
    base_instructions: instructions,
  }]};
}

// On Windows, how Codex sandboxes commands ([windows] in the user's own Codex config, e.g. sandbox = "elevated" set up
// once by the Codex app): the app's Codex home gets the same table, so the sandbox that works on this PC is used
// (with the account mode this came from the user's config; without it Codex may try a sandbox this PC has not set up).
export async function windowsSandboxSettings({env = process.env, platform = process.platform, home = os.homedir()} = {}) {
  if (platform !== 'win32') return '';
  const text = await readFile(path.join(env.CODEX_HOME || path.join(home, '.codex'), 'config.toml'), 'utf8').catch(() => '');
  const lines = text.split(/\r?\n/u), out = [];
  let inside = false;
  for (const line of lines) {
    const header = /^\s*\[([^\]]+)\]\s*(?:#.*)?$/u.exec(line);
    if (header) inside = header[1].trim() === 'windows';
    if (inside) out.push(line);
  }
  return out.length ? out.join('\n').trim() + '\n' : '';
}

// CODEX_HOME/config.toml: the model through the gateway (its address comes per run with -c), no approvals inside
// the workspace-write sandbox (the work folder only, no network), no history file and no update check.
export function codexConfig({model, effort, catalog, developer}) {
  return [
    `model = ${toml(model)}`,
    'model_provider = "snc"',
    `model_catalog_json = ${toml(catalog)}`,
    ...(effort ? [`model_reasoning_effort = ${toml(effort)}`] : []),
    'approval_policy = "never"',
    'sandbox_mode = "workspace-write"',
    'check_for_update_on_startup = false',
    'web_search = "disabled"',
    ...(developer ? [`developer_instructions = ${toml(developer)}`] : []),
    '',
    '[history]',
    'persistence = "none"',
    '',
    '[features]',
    ...codexDisabled.map(name => `${name} = false`),
    '',
    '[agents]',
    'enabled = false',
    '',
    '[tools.update_plan]',
    'enabled = true',
    '',
    // The app's own tools (commands outside the sandbox, the work browser, E2E, the user's API/MCP connections) as an
    // MCP server on the same gateway; its address comes per run with -c, like the model's.
    '[mcp_servers.snc]',
    'url = "http://127.0.0.1:9/mcp"',
    'bearer_token_env_var = "SNC_CODEX_TOKEN"',
    'startup_timeout_sec = 20',
    'tool_timeout_sec = 1800',
    // The tools ask the user themselves (run_command, call_connection) through the app's approval card.
    'default_tools_approval_mode = "approve"',
    '',
    '[model_providers.snc]',
    'name = "SNC AI API"',
    'base_url = "http://127.0.0.1:9/v1"',
    'env_key = "SNC_CODEX_TOKEN"',
    'wire_api = "responses"',
    'request_max_retries = 4',
    'stream_max_retries = 4',
    'stream_idle_timeout_ms = 600000',
    '',
  ].join('\n');
}

const textOf = output => typeof output === 'string' ? output
  : Array.isArray(output) ? output.map(part => part?.text ?? '').join('') : JSON.stringify(output ?? '');

// A Responses request as Codex sent it, for a server without custom or namespace tools: custom tools become functions
// with one string argument "input" (earlier custom calls and outputs become function calls and outputs), and the
// tools of a namespace (an MCP server's, mcp__snc) become functions named namespace__tool. custom: the custom tool
// names; flat: each flattened name with its namespace and tool name.
export function toServerRequest(body) {
  const custom = new Set(), flat = new Map();
  const tools = Array.isArray(body?.tools) ? body.tools.flatMap(tool => {
    if (tool?.type === 'namespace' && Array.isArray(tool.tools)) return tool.tools.map(inner => {
      const name = `${tool.name}__${inner.name}`;
      flat.set(name, {namespace: tool.name, name: inner.name});
      return {...inner, name};
    });
    if (tool?.type !== 'custom') return [tool];
    custom.add(tool.name);
    return [{type: 'function', name: tool.name,
      description: `${tool.description ?? ''}\nPut the whole text in "input" (for apply_patch: from *** Begin Patch to *** End Patch).` +
        (tool.format?.definition ? `\nGrammar of input (lark):\n${tool.format.definition}` : ''),
      parameters: {type: 'object', properties: {input: {type: 'string', description: 'The whole freeform text.'}}, required: ['input'], additionalProperties: false}}];
  }) : body?.tools;
  const input = Array.isArray(body?.input) ? body.input.map(item => {
    if (item?.type === 'function_call' && item.namespace) {
      const {namespace, ...rest} = item;
      const name = `${namespace}__${item.name}`;
      flat.set(name, {namespace, name: item.name});
      return {...rest, name};
    }
    if (item?.type === 'custom_tool_call') {
      custom.add(item.name);
      return {type: 'function_call', call_id: item.call_id, name: item.name, arguments: JSON.stringify({input: item.input ?? ''})};
    }
    if (item?.type === 'custom_tool_call_output') return {type: 'function_call_output', call_id: item.call_id, output: textOf(item.output)};
    return item;
  }) : body?.input;
  // client_metadata is Codex's own bookkeeping (this PC's installation id, thread and window ids): the internal
  // model needs none of it, and a strict server refuses the unknown field.
  const {client_metadata: _metadata, ...rest} = body ?? {};
  return {body: {...rest, ...(tools ? {tools} : {}), ...(input ? {input} : {})}, custom, flat};
}

// Fields of a Responses request a server may not take: when one refuses a request naming one of them, it goes again
// without it (and without it for the rest of the run).
const optionalFields = ['include', 'prompt_cache_key', 'parallel_tool_calls', 'store', 'service_tier', 'text', 'tool_choice', 'reasoning'];
export function refusedFields(detail, body) {
  const text = String(detail ?? '');
  let sent;
  try { sent = JSON.parse(body); } catch { return []; }
  return optionalFields.filter(field => field in sent && new RegExp(`["'\`\\s.(/]${field}["'\`\\s.)/:,]|^${field}\\b`, 'u').test(text));
}
export const withoutFields = (body, fields) => {
  if (!fields.size) return body;
  try { const value = JSON.parse(body); for (const field of fields) delete value[field]; return JSON.stringify(value); } catch { return body; }
};

// The input of a function call made for a custom tool: {"input": "..."} as asked, or the raw text a model sent.
function customInput(argumentsText) {
  try {
    const value = JSON.parse(argumentsText);
    if (typeof value === 'string') return value;
    if (typeof value?.input === 'string') return value.input;
    if (typeof value?.patch === 'string') return value.patch;
  } catch {}
  return String(argumentsText ?? '');
}

// A model's apply_patch text is made strict first (missing Begin/End, diff-style hunk headers, lines without their
// prefix), so a slip in the format does not cost Codex a turn.
// A call of a flattened namespace tool goes back with its namespace.
const fromServerItem = (item, {custom, flat}) => {
  if (item?.type !== 'function_call') return item;
  const nested = flat?.get(item.name);
  if (nested) return {...item, name: nested.name, namespace: nested.namespace};
  if (!custom.has(item.name)) return item;
  const input = customInput(item.arguments);
  return {type: 'custom_tool_call', ...(item.id ? {id: item.id} : {}), call_id: item.call_id, name: item.name,
    input: item.name === 'apply_patch' && item.status !== 'in_progress' && input.trim() ? repairPatch(input) : input, status: item.status ?? 'completed'};
};

// One streamed event from the server, as Codex expects it: calls of custom tools as custom tool calls (their
// argument deltas are dropped; the finished item carries the whole input). null drops the event.
export function fromServerEvent(event, state) {
  const {ids} = state;
  if (!converts(state) || !event || typeof event !== 'object') return event;
  if ((event.type === 'response.output_item.added' || event.type === 'response.output_item.done') && event.item) {
    const item = fromServerItem(event.item, state);
    if (item?.type === 'custom_tool_call' && event.item.id) ids.add(event.item.id);
    return item === event.item ? event : {...event, item};
  }
  if (/^response\.function_call_arguments\.(?:delta|done)$/u.test(event.type) && ids.has(event.item_id)) return null;
  if (event.response && Array.isArray(event.response.output))
    return {...event, response: {...event.response, output: event.response.output.map(item => fromServerItem(item, state))}};
  return event;
}

// Whether the server's answer needs converting back (the request had custom or namespace tools).
const converts = state => Boolean(state.custom?.size || state.flat?.size);

// Server-sent events through fromServerEvent, block by block.
export function sseTransformer(state) {
  let buffer = '';
  const block = text => {
    const data = text.split(/\r?\n/u).filter(line => line.startsWith('data:')).map(line => line.slice(5).replace(/^ /u, '')).join('\n');
    if (!data || data === '[DONE]') return text + '\n\n';
    let event;
    try { event = JSON.parse(data); } catch { return text + '\n\n'; }
    const next = fromServerEvent(event, state);
    if (next === null) return '';
    if (next === event) return text + '\n\n';
    return `event: ${next.type}\ndata: ${JSON.stringify(next)}\n\n`;
  };
  return {
    push(chunk) {
      buffer += chunk;
      let out = '', match;
      while ((match = /\r?\n\r?\n/u.exec(buffer))) {
        out += block(buffer.slice(0, match.index));
        buffer = buffer.slice(match.index + match[0].length);
      }
      return out;
    },
    end() { const rest = buffer.trim() ? block(buffer) : ''; buffer = ''; return rest; },
  };
}

const routes = new Set(['/responses', '/models']);
// SNC_DEBUG_RATE_WAITS=fast (tests only): the model server's brief outages are waited out in under a second.
const defaultWaits = process.env.SNC_DEBUG_RATE_WAITS === 'fast' ? {first: 50, longest: 100, total: 400} : {first: 2000, longest: 60_000, total: 15 * 60_000};
// Reasoning levels: the ones every Responses server takes, and all the app's Codex knows (the command prompt offers
// these; a server that refuses one above high gets high instead, see startCodexGateway).
export const standardEfforts = ['low', 'medium', 'high'];
export const reasoningEfforts = [...standardEfforts, 'xhigh', 'max', 'ultra'];
export const effortOf = body => { try { return JSON.parse(body)?.reasoning?.effort ?? null; } catch { return null; } };
export const withEffort = (body, effort) => {
  try { const value = JSON.parse(body); return value?.reasoning?.effort ? JSON.stringify({...value, reasoning: {...value.reasoning, effort}}) : body; }
  catch { return body; }
};

// The gateway: http://127.0.0.1:<port>/v1 for one run. forward({route, method, headers, body, signal}) sends the
// request to the AI API with the key and returns its fetch Response. onRequest(info) is told of each request.
// A stream that opens with a refusal: the server said 200, then its first event is an error (or a failed response)
// about too many requests or a busy model — GLM does this. Read up to the first real event (64 KB, 30 s at most);
// {busy, text} when refused, else {response} with what was read put back in front of the rest.
const refusal = /\b429\b|too many requests|rate[ _-]?limit|\b(?:1302|1303|1305)\b|concurren|overloaded|server (?:is )?busy|并发|频率|繁忙/iu;
export async function refusedInStream(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const read = [];
  let text = '', verdict = null;
  const deadline = Date.now() + 30_000;
  while (verdict === null && text.length < 64 * 1024 && Date.now() < deadline) {
    const {value, done} = await reader.read();
    if (done) break;
    read.push(value);
    text += decoder.decode(value, {stream: true});
    for (const line of text.split('\n')) {
      const data = /^data:\s*(\{.*\})\s*$/u.exec(line)?.[1];
      if (!data) continue;
      let event;
      try { event = JSON.parse(data); } catch { continue; }
      const type = String(event.type ?? '');
      if (type === 'error' || type === 'response.failed' || (!type && event.error)) {
        const said = JSON.stringify(event.error ?? event.response?.error ?? event);
        verdict = refusal.test(said) ? {busy: true, text: said} : false;
        break;
      }
      if (type && type !== 'response.created' && type !== 'response.in_progress') { verdict = false; break; }
    }
  }
  if (verdict?.busy) { await reader.cancel().catch(() => {}); return verdict; }
  let index = 0;
  const body = new ReadableStream({
    async pull(controller) {
      if (index < read.length) { controller.enqueue(read[index++]); return; }
      let chunk;
      try { chunk = await reader.read(); } catch (error) { controller.error(error); return; }
      if (chunk.done) controller.close(); else controller.enqueue(chunk.value);
    },
    cancel(reason) { return reader.cancel(reason).catch(() => {}); },
  });
  return {busy: false, response: new Response(body, {status: response.status, statusText: response.statusText, headers: response.headers})};
}

// onResult({route, status, ms, error}) is told how each model request ended (the session's debug view lists them).
export async function startCodexGateway({forward, onRequest, onResult, onWait, mcp, waits = defaultWaits}) {
  let clamped = false;
  const dropped = new Set();
  const token = randomBytes(24).toString('base64url');
  const expected = Buffer.from('Bearer ' + token);
  const server = http.createServer(async (request, response) => {
    const fail = (status, message) => {
      if (!response.headersSent) response.writeHead(status, {'content-type': 'application/json'});
      response.end(JSON.stringify({error: {message, type: 'snc_gateway'}}));
    };
    const given = Buffer.from(String(request.headers.authorization ?? ''));
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return fail(401, 'invalid token');
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/mcp') return serveMcp(request, response, mcp, fail);
    const route = url.pathname.replace(/^\/v1(?=\/)/u, '');
    if (!routes.has(route)) return fail(404, 'not available');
    const controller = new AbortController();
    response.on('close', () => { if (!response.writableFinished) controller.abort(); });
    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 64 * 1024 * 1024) return fail(413, 'request too large');
        chunks.push(chunk);
      }
    } catch { return; }
    let body = request.method === 'POST' ? Buffer.concat(chunks).toString('utf8') : undefined;
    const state = {custom: new Set(), flat: new Map(), ids: new Set()};
    if (body && route === '/responses') {
      try {
        const converted = toServerRequest(JSON.parse(body));
        state.custom = converted.custom;
        state.flat = converted.flat;
        body = JSON.stringify(converted.body);
      } catch { return fail(400, 'invalid JSON'); }
    }
    onRequest?.({route, method: request.method, size});
    const asked = Date.now();
    let upstream;
    const once = text => forward({route, method: request.method, body: text, signal: controller.signal,
      headers: {'content-type': 'application/json', accept: String(request.headers.accept ?? 'application/json')}});
    // The model server briefly down (502, 503, 504, no connection): waited out here, so the conversation does not
    // break. The server's Retry-After, else 2 s doubling up to a minute; at most waits.total in all. Stopping the work
    // stops the wait. A 429 is not waited (see below).
    const send = async text => {
      const started = Date.now();
      for (let attempt = 0; ; attempt++) {
        let response, failure;
        try { response = await once(text); } catch (error) { if (controller.signal.aborted) throw error; failure = error; }
        // A 429 (too many at once or too often, a used-up plan window): not asked again — it goes back to Codex at
        // once, the work stops and the user goes on with 다시 이어서 하기.
        if (response?.status === 429) return response;
        // Some servers (GLM) answer 200 and then send the refusal inside the stream before any output: looked at
        // first, and handed back as the 429 it is.
        if (response?.ok && /event-stream/iu.test(response.headers.get('content-type') ?? '')) {
          const looked = await refusedInStream(response);
          if (!looked.busy) return looked.response;
          return new Response(looked.text, {status: 429, headers: {'content-type': 'application/json'}});
        }
        const busy = failure || [502, 503, 504].includes(response.status);
        if (!busy) return response;
        const after = Number(response?.headers.get('retry-after'));
        const wait = Math.min(waits.longest, Number.isFinite(after) && after > 0 ? after * 1000 : waits.first * 2 ** attempt);
        if (Date.now() - started + wait > waits.total) { if (failure) throw failure; return response; }
        await response?.body?.cancel().catch(() => {});
        onWait?.({status: failure ? 'connection' : response.status, seconds: Math.round(wait / 1000), attempt: attempt + 1});
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, wait);
          controller.signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('stopped')); }, {once: true});
        });
      }
    };
    try {
      const responses = Boolean(body) && route === '/responses';
      if (responses) { if (clamped) body = withEffort(body, 'high'); body = withoutFields(body, dropped); }
      upstream = await send(body);
      // A refusal the request can do without (at most three tries): a reasoning level above high (xhigh, max, ultra)
      // goes again at high, an optional field the server names goes again without it — and so for the rest of the run.
      for (let attempt = 0; responses && attempt < 3 && [400, 422].includes(upstream.status); attempt++) {
        const detail = await upstream.text();
        const effort = effortOf(body);
        const fields = refusedFields(detail, body).filter(field => !(field === 'reasoning' && effort && !standardEfforts.includes(effort)));
        if (effort && !standardEfforts.includes(effort) && /effort|reasoning/iu.test(detail)) { clamped = true; body = withEffort(body, 'high'); }
        else if (fields.length) { for (const field of fields) dropped.add(field); body = withoutFields(body, dropped); }
        else { upstream = new Response(detail, {status: upstream.status, headers: upstream.headers}); break; }
        upstream = await send(body);
      }
    } catch (error) {
      onResult?.({route, status: 502, ms: Date.now() - asked, error: String(error?.cause?.code ?? error?.message ?? 'error').slice(0, 200)});
      return fail(502, 'AI API request failed: ' + (error?.cause?.code ?? error?.message ?? 'error'));
    }
    onResult?.({route, status: upstream.status, ms: Date.now() - asked, ...(upstream.headers.get('x-snc-rate-limit') ? {limit: upstream.headers.get('x-snc-rate-limit')} : {})});
    const type = upstream.headers.get('content-type') ?? 'application/json';
    response.writeHead(upstream.status, {'content-type': type, 'cache-control': 'no-cache'});
    if (!upstream.body) return response.end();
    const decoder = new TextDecoder();
    const stream = /event-stream/iu.test(type) && converts(state) ? sseTransformer(state) : null;
    const whole = !stream && converts(state) && /json/iu.test(type);
    let text = '';
    try {
      for await (const chunk of upstream.body) {
        if (stream) { const out = stream.push(decoder.decode(chunk, {stream: true})); if (out) response.write(out); }
        else if (whole) text += decoder.decode(chunk, {stream: true});
        else response.write(chunk);
      }
      if (stream) response.write(stream.push(decoder.decode()) + stream.end());
      if (whole) {
        text += decoder.decode();
        try {
          const value = JSON.parse(text);
          response.write(JSON.stringify(Array.isArray(value.output) ? {...value, output: value.output.map(item => fromServerItem(item, state))} : value));
        } catch { response.write(text); }
      }
    } catch {}
    response.end();
  });
  // A model answer or a tool call (a browser task, E2E) may take many minutes.
  server.requestTimeout = 0;
  server.headersTimeout = 60_000;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return {
    url: `http://127.0.0.1:${server.address().port}/v1`, token,
    close: () => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}

// The command Codex ran, without the shell it wraps it in (bash -lc '…', powershell -Command "…").
// Codex notices that are not about the work and change nothing in it, so the app does not show them:
// - a feature key under an older name in requirements Codex loads (the PC's Codex account or a managed policy, not
//   the app's settings), which Codex repeats on every run ("Using legacy `features` requirement … prefer canonical
//   feature key …") or one it ignores as removed;
// - that it does not know the model, answered by the catalog the app gives it;
// - that it cannot make helper links or reads more input from stdin.
const quiet = /Using legacy `features` requirement|Ignoring removed `features` requirement|model metadata|PATH aliases|Reading additional input/iu;
export const quietCodexNotice = message => quiet.test(String(message ?? ''));

export function shownCommand(command) {
  const text = Array.isArray(command) ? command.join(' ') : String(command ?? '');
  const wrapped = /^(?:\S*[\/\\])?(?:bash|zsh|sh)(?:\.exe)?\s+-l?c\s+(['"])([\s\S]*)\1$/u.exec(text)
    ?? /^(?:\S*[\/\\])?(?:powershell|pwsh)(?:\.exe)?\s+(?:-\w+\s+)*-Command\s+(['"])([\s\S]*)\1$/iu.exec(text);
  if (!wrapped) return text;
  // Inside single quotes a quote is written '\'' or '"'"' (Codex uses the second).
  return wrapped[1] === "'" ? wrapped[2].replace(/'\\''|'"'"'/gu, "'") : wrapped[2].replace(/\\(["\\$`])/gu, '$1');
}

// A command that only looks (reads a file, lists a folder, searches), shown grouped under 탐색함 like Codex does:
// {action, target} or null.
export function exploration(command) {
  const line = command.trim();
  if (/[;&|<>`$]|\n/u.test(line.replace(/\s2>\/dev\/null$/u, '').replace(/\s\|\s*head(?:\s+-n?\s*\d+)?$/u, ''))) return null;
  const words = line.replace(/\s2>\/dev\/null$/u, '').replace(/\s\|\s*head(?:\s+-n?\s*\d+)?$/u, '').match(/'[^']*'|"[^"]*"|\S+/gu) ?? [];
  const unquote = word => word.replace(/^(['"])([\s\S]*)\1$/u, '$2');
  const [program, ...rest] = words.map(unquote);
  // Options that take a value (rg -g '!.git', grep -e x, head -n 5): the value is not a file or a pattern.
  const valued = /^(?:-[gtTemABCf]|--(?:glob|iglob|type|type-not|regexp|max-count|context|before-context|after-context|lines|file|max-depth|maxdepth))$/u;
  const operands = rest.filter((word, index) => !word.startsWith('-') && !valued.test(rest[index - 1] ?? '') && !/^\d+(?:,\d+)?p?$/u.test(word));
  if (/^(?:cat|nl|head|tail|less|bat|type|Get-Content)$/iu.test(program ?? '') || (program === 'sed' && rest.includes('-n')))
    return operands.length ? {action: 'read', target: operands.join(', ')} : null;
  if (/^(?:ls|dir|tree|Get-ChildItem)$/iu.test(program ?? '')) return {action: 'list', target: operands.join(' ') || '.'};
  // find lists files under its first path, as Codex shows it ("목록 .").
  if (program === 'find') return {action: 'list', target: rest.find(word => !word.startsWith('-')) ?? '.'};
  // rg --files lists files; other rg/grep calls search for their pattern.
  if (program === 'rg' && rest.includes('--files')) return {action: 'list', target: operands.join(' ') || '.'};
  if (/^(?:rg|grep|ag|Select-String)$/iu.test(program ?? '')) return {action: 'search', target: operands.join(' ')};
  return null;
}

const mcpVersions = ['2025-11-25', '2025-06-18', '2025-03-26'];

// A small MCP server (JSON-RPC over Streamable HTTP, answered as JSON): tools is [{name, description, inputSchema,
// annotations}], call(name, args) returns the tool's text or throws.
export function mcpResponder({tools, call, name = 'snc', version = '1'}) {
  const sent = new Map();
  async function handle(message) {
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return {jsonrpc: '2.0', id: message?.id ?? null, error: {code: -32600, message: 'invalid request'}};
    if (message.id === undefined || message.id === null) return null;
    const reply = result => ({jsonrpc: '2.0', id: message.id, result});
    if (message.method === 'initialize') {
      const asked = message.params?.protocolVersion;
      return reply({protocolVersion: mcpVersions.includes(asked) ? asked : mcpVersions[0], capabilities: {tools: {listChanged: false}}, serverInfo: {name, version}});
    }
    if (message.method === 'ping') return reply({});
    // No resources: answered empty, so a model that looks for them is not shown an error.
    if (message.method === 'resources/list') return reply({resources: []});
    if (message.method === 'resources/templates/list') return reply({resourceTemplates: []});
    if (message.method === 'tools/list') return reply({tools: tools.map(({name, description, inputSchema, annotations}) => ({name, description, inputSchema, ...(annotations ? {annotations} : {})}))});
    if (message.method === 'tools/call') {
      const tool = tools.find(item => item.name === message.params?.name);
      if (!tool) return {jsonrpc: '2.0', id: message.id, error: {code: -32602, message: 'unknown tool: ' + message.params?.name}};
      const args = message.params?.arguments ?? {};
      if (!args || typeof args !== 'object' || Array.isArray(args)) return {jsonrpc: '2.0', id: message.id, error: {code: -32602, message: 'arguments must be an object'}};
      // The same call sent again (same id, tool and arguments: a client that reconnected and resent it) gets the first
      // call's result, waiting for it if it still runs, so a write never runs twice. Another id is a new call.
      const key = JSON.stringify([message.id, tool.name, args]);
      if (!sent.has(key)) {
        sent.set(key, (async () => {
          try { return {content: [{type: 'text', text: String(await call(tool.name, args))}]}; }
          catch (error) { return {content: [{type: 'text', text: '실패: ' + (error?.message ?? error)}], isError: true}; }
        })());
        for (const old of sent.keys()) { if (sent.size <= 200) break; sent.delete(old); }
      }
      return reply(await sent.get(key));
    }
    return {jsonrpc: '2.0', id: message.id, error: {code: -32601, message: 'method not found: ' + message.method}};
  }
  return async message => Array.isArray(message) ? (await Promise.all(message.map(handle))).filter(Boolean) : handle(message);
}

// stream: a tool call is answered as an event stream that says "still working" every few seconds — a command, an E2E
// run or the user's approval can take minutes, and a client that gives a call 60 s to answer (Claude Code) would
// drop it (the tool then ran for nothing, an approval given later was lost).
export async function serveMcp(request, response, mcp, fail, {stream = false} = {}) {
  if (!mcp) return fail(404, 'not available');
  if (request.method === 'DELETE') { response.writeHead(200); return response.end(); }
  if (request.method !== 'POST') { response.writeHead(405, {allow: 'POST, DELETE'}); return response.end(); }
  // The whole body first, decoded once: a Korean character split across two chunks stays whole, and a request cut off
  // before its end is not valid JSON, so nothing in it runs.
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of request) { size += chunk.length; if (size > 4 * 1024 * 1024) return fail(413, 'request too large'); chunks.push(chunk); }
  } catch { return; }
  let message;
  try { message = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks))); } catch { return fail(400, 'invalid JSON'); }
  if (stream && !Array.isArray(message) && message?.method === 'tools/call' && message.id !== undefined && message.id !== null && /text\/event-stream/iu.test(String(request.headers.accept ?? ''))) {
    response.writeHead(200, {'content-type': 'text/event-stream', 'cache-control': 'no-cache'});
    response.write(': working\n\n');
    const beat = setInterval(() => { if (!response.writableEnded) response.write(': working\n\n'); }, 15000);
    response.on('close', () => clearInterval(beat));
    let result;
    try { result = await mcp(message); }
    catch (error) { result = {jsonrpc: '2.0', id: message.id, error: {code: -32603, message: String(error?.message ?? error).slice(0, 500)}}; }
    finally { clearInterval(beat); }
    if (!response.writableEnded) response.end(`event: message\ndata: ${JSON.stringify(result)}\n\n`);
    return;
  }
  const answer = await mcp(message);
  if (answer === null || (Array.isArray(answer) && !answer.length)) { response.writeHead(202); return response.end(); }
  response.writeHead(200, {'content-type': 'application/json'});
  response.end(JSON.stringify(answer));
}

// ── The conversation as it was at a past point ──
// When a turn began (ms): its first item's own time, else the second after the turn's (seconds, rounded down).
export const turnStarted = turn => {
  const item = (turn?.items ?? []).find(entry => Number.isFinite(entry?.startedAtMs));
  return item ? item.startedAtMs : (Number(turn?.startedAt) + 1) * 1000;
};
// How many of a thread's turns (oldest first) began before a time: the ones the conversation keeps going back to it.
export function turnsKept(turns, before) {
  let kept = 0;
  for (const turn of turns ?? []) { if (turnStarted(turn) < before) kept += 1; else break; }
  return kept;
}
// A Codex thread as it was before a time (ms), the way Codex's own apps go back in a conversation: its app server
// forks the thread through the last turn begun before it (thread/fork). The thread itself stays as it was; what comes
// next goes on in the fork. → {thread, kept, total}: thread is the fork, the same thread when nothing came after that
// time, or null when no turn is kept (the next request starts a new conversation). No model request is made.
export function forkCodexThread({binary, env, thread, before, timeout = 45000}) {
  return new Promise((resolve, reject) => {
    let child;
    try { child = spawn(binary, ['app-server'], {env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']}); }
    catch (error) { reject(error); return; }
    let buffer = '', stderr = '', next = 0, done = false;
    const waiting = new Map();
    const end = (error, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { child.kill(); } catch {}
      if (error) reject(error); else resolve(value);
    };
    const timer = setTimeout(() => end(new Error('Codex 대화를 되돌리는 데 시간이 너무 걸립니다.')), timeout);
    child.on('error', error => end(error));
    child.on('close', () => end(new Error('Codex 앱 서버가 끝났습니다' + (stderr.trim() ? ': ' + stderr.trim().split('\n').at(-1).slice(0, 300) : '.'))));
    child.stdin.on('error', () => {});
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      buffer += chunk;
      for (let index; (index = buffer.indexOf('\n')) >= 0;) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        let message;
        try { message = JSON.parse(line); } catch { continue; }
        const answer = waiting.get(message?.id);
        if (!answer || message.method) continue;
        waiting.delete(message.id);
        if (message.error) answer.reject(new Error(String(message.error.message ?? 'Codex 앱 서버 오류').slice(0, 300))); else answer.resolve(message.result ?? {});
      }
    });
    const call = (method, params) => new Promise((yes, no) => {
      const id = ++next;
      waiting.set(id, {resolve: yes, reject: no});
      child.stdin.write(JSON.stringify({method, id, params}) + '\n');
    });
    void (async () => {
      await call('initialize', {clientInfo: {name: 'snc-workspace', title: 'SNC Workspace', version: '1'}, capabilities: {experimentalApi: true}});
      child.stdin.write(JSON.stringify({method: 'initialized', params: {}}) + '\n');
      const turns = [];
      for (let cursor = null, page = 0; page < 200; page++) {
        const answer = await call('thread/turns/list', {threadId: thread, sortDirection: 'asc', limit: 100, ...(cursor ? {cursor} : {})});
        turns.push(...(answer.data ?? []));
        cursor = answer.nextCursor ?? null;
        if (!cursor || !(answer.data ?? []).length) break;
      }
      const kept = turnsKept(turns, before);
      if (!kept) return {thread: null, kept, total: turns.length};
      if (kept === turns.length) return {thread, kept, total: turns.length};
      const fork = await call('thread/fork', {threadId: thread, lastTurnId: turns[kept - 1].id, excludeTurns: true});
      if (!fork.thread?.id) throw new Error('Codex가 되돌린 대화를 만들지 못했습니다.');
      return {thread: fork.thread.id, kept, total: turns.length};
    })().then(value => end(null, value), error => end(error));
  });
}
