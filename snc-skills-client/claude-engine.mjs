// Claude Code as the work engine, like Codex: the app's own fixed-version Claude Code (claude-version.json) runs
// every task, always on the app's AI API connection (the internal model) through a gateway on 127.0.0.1. Claude Code
// speaks the Anthropic Messages API; the gateway turns each request into a Responses request for the AI API (sent with
// the profile's key over the app's own connection and lane, like Codex's) and the answer back into Messages events.
// A Claude login on this PC (~/.claude, its account or key) is never used: Claude Code runs with its own config
// folder and the gateway's one-run token as its key.
//
// Claude Code's licence does not allow passing its binary on, so no copy is kept in the repositories: the pinned
// platform package is fetched from the npm registry (SNC_MIRROR_NPM when set, a company mirror) and checked against
// the SHA-512 in claude-version.json before it is unpacked. An operator may also put the package beside the offline
// bundle (snc-skills-server/offline/claude-code-<version>-<platform>.tgz, parts .001 … allowed); it is checked the
// same way.
import {execFile} from 'node:child_process';
import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import {createReadStream, createWriteStream, existsSync, readFileSync} from 'node:fs';
import {access, mkdir, mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {Readable, Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import {effortOf, refusedFields, refusedInStream, serveMcp, standardEfforts, withEffort, withoutFields} from './codex-engine.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const claudePin = JSON.parse(readFileSync(path.join(here, 'claude-version.json'), 'utf8'));
const exe = platform => platform === 'win32' ? 'claude.exe' : 'claude';
const stamp = ({version, platform, arch}) => ({version, platform, arch});
export const claudeKey = ({platform = process.platform, arch = process.arch} = {}) => `${platform}-${arch}`;

// ── The pinned Claude Code ──
// claude/<platform>-<arch> in the app folder (beside codex/), else the data folder when the app folder is read-only.
export function claudeLocations({dataDir, appDir = here, platform = process.platform, arch = process.arch, pin = claudePin} = {}) {
  const folders = [path.join(appDir, 'claude', claudeKey({platform, arch}))];
  if (dataDir) folders.push(path.join(dataDir, `claude-${pin.version}-${platform}-${arch}`));
  return folders.map(folder => ({folder, binary: path.join(folder, exe(platform))}));
}
export async function installedClaude(options = {}) {
  const {platform = process.platform, arch = process.arch, pin = claudePin} = options;
  const want = JSON.stringify(stamp({version: pin.version, platform, arch}));
  for (const {folder, binary} of claudeLocations(options)) {
    try {
      const kept = JSON.parse(await readFile(path.join(folder, 'VERSION'), 'utf8'));
      if (JSON.stringify(stamp(kept)) !== want) continue;
      await access(binary);
      return binary;
    } catch {}
  }
  return null;
}
// SNC_CLAUDE_BIN: a Claude Code to use instead (tests, or one the operator keeps elsewhere); one that is not there is
// passed over.
export async function overrideClaude(env = process.env) {
  const chosen = env.SNC_CLAUDE_BIN;
  if (!chosen) return null;
  return access(chosen).then(() => chosen, () => null);
}
const systemTar = () => process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
// The package an operator put beside the offline bundle, whole or in parts.
export async function offlineClaude({appDir = here, platform = process.platform, arch = process.arch, pin = claudePin} = {}) {
  const file = path.join(appDir, '..', 'snc-skills-server', 'offline', `claude-code-${pin.version}-${platform}-${arch}.tgz`);
  if (await access(file).then(() => true, () => false)) return [file];
  const parts = [];
  for (let index = 1; ; index++) {
    const part = `${file}.${String(index).padStart(3, '0')}`;
    if (!await access(part).then(() => true, () => false)) break;
    parts.push(part);
  }
  return parts.length ? parts : null;
}
export const claudeRegistry = (env = process.env) => String(env.SNC_MIRROR_NPM || 'https://registry.npmjs.org').replace(/\/+$/u, '');
// Checks and unpacks the pinned Claude Code for one platform into dest (replaced only once complete). Returns the binary.
export async function installClaude({dest, platform = process.platform, arch = process.arch, pin = claudePin, fetch: get = fetch,
  files = null, registry = claudeRegistry(), tar = systemTar()}) {
  const key = `${platform}-${arch}`, integrity = pin.packages?.[key];
  if (!integrity) throw new Error(`Claude Code ${pin.version}에는 ${key}용 패키지가 없습니다.`);
  const url = `${registry}/@anthropic-ai/claude-code-${key}/-/claude-code-${key}-${pin.version}.tgz`;
  await mkdir(path.dirname(dest), {recursive: true});
  const work = await mkdtemp(path.join(path.dirname(dest), '.claude-download-'));
  try {
    let source;
    if (files?.length) source = Readable.from((async function* () { for (const file of files) yield* createReadStream(file); })());
    else {
      const response = await get(url);
      if (!response.ok || !response.body) throw new Error(`Claude Code ${pin.version} 내려받기 실패 (HTTP ${response.status}, ${registry})`);
      source = Readable.fromWeb(response.body);
    }
    const archive = path.join(work, 'claude.tgz'), hash = createHash('sha512');
    await pipeline(source, new Transform({transform(chunk, _encoding, done) { hash.update(chunk); done(null, chunk); }}), createWriteStream(archive));
    if ('sha512-' + hash.digest('base64') !== integrity) throw new Error(`${files?.length ? '오프라인' : '내려받은'} Claude Code ${pin.version}의 SHA-512가 claude-version.json과 다릅니다.`);
    const unpacked = path.join(work, 'unpacked');
    await mkdir(unpacked);
    await new Promise((resolve, reject) => execFile(tar, ['-xzf', archive, '-C', unpacked], {windowsHide: true, timeout: 10 * 60 * 1000},
      error => error ? reject(new Error('Claude Code 압축 풀기 실패: ' + error.message)) : resolve()));
    const folder = path.join(unpacked, 'package');
    // The platform package holds the one binary (claude, or claude.exe on Windows).
    const found = [exe(platform), 'claude', 'claude.exe'].find(name => existsSync(path.join(folder, name)));
    if (!found) throw new Error('Claude Code 패키지에 실행 파일이 없습니다.');
    if (found !== exe(platform)) await rename(path.join(folder, found), path.join(folder, exe(platform)));
    await writeFile(path.join(folder, 'VERSION'), JSON.stringify(stamp({version: pin.version, platform, arch})) + '\n');
    await rm(dest, {recursive: true, force: true});
    await rename(folder, dest);
    return path.join(dest, exe(platform));
  } finally {
    await rm(work, {recursive: true, force: true}).catch(() => {});
  }
}
async function writable(folder) {
  try {
    await mkdir(folder, {recursive: true});
    const probe = path.join(folder, `.write-${process.pid}-${Date.now()}`);
    await writeFile(probe, '');
    await rm(probe, {force: true});
    return true;
  } catch { return false; }
}
// Installed once when first needed (one install at a time); the answer is kept for this run of the app, and a failure
// is said (claudeSetup.error) and tried again on the next request.
let preparing = null;
export const claudeSetup = {state: 'idle', error: '', binary: null};
export function prepareClaude({dataDir, fetch: get, ...rest} = {}) {
  if (preparing && claudeSetup.state === 'installing') return preparing;
  if (preparing && claudeSetup.state === 'ready' && claudeSetup.binary && existsSync(claudeSetup.binary)) return preparing;
  claudeSetup.state = 'installing';
  preparing = (async () => {
    const found = await installedClaude({dataDir, ...rest});
    if (found) return Object.assign(claudeSetup, {state: 'ready', binary: found, error: ''}).binary;
    const {platform = process.platform, arch = process.arch} = rest;
    const files = await offlineClaude(rest);
    const [own, data] = claudeLocations({dataDir, ...rest});
    const dest = await writable(path.dirname(own.folder)) ? own.folder : data?.folder;
    if (!dest) throw new Error('Claude Code를 설치할 폴더가 없습니다.');
    const binary = await installClaude({dest, platform, arch, files, ...(rest.pin ? {pin: rest.pin} : {}), ...(rest.registry ? {registry: rest.registry} : {}), ...(get ? {fetch: get} : {})});
    return Object.assign(claudeSetup, {state: 'ready', binary, error: ''}).binary;
  })().catch(error => { Object.assign(claudeSetup, {state: 'failed', error: error.message}); return null; });
  return preparing;
}
// Claude Code's own folder (CLAUDE_CONFIG_DIR: its settings and the conversations, projects/<folder>/<session>.jsonl)
// at claude/home in the app folder (moves with it), else the data folder.
export async function claudeHome({dataHome, appDir = here} = {}) {
  const own = path.join(appDir, 'claude', 'home');
  if (await writable(own)) return own;
  await mkdir(dataHome, {recursive: true, mode: 0o700});
  return dataHome;
}
// The environment Claude Code runs with: nothing of a Claude login or key on this PC, the gateway as its API, no
// updates, telemetry or other traffic, and no retries of its own (a 429 stops the work for 다시 이어서 하기).
export function claudeEnvironment(base, {home, url, token, model}) {
  const env = {...base};
  // (Git Bash's place on Windows is kept: Claude Code's shell there.)
  for (const name of Object.keys(env)) if (/^(?:ANTHROPIC_|CLAUDE_CODE_(?!GIT_BASH_PATH$)|CLAUDE_CONFIG_DIR$|CLAUDECODE$|AWS_BEARER_TOKEN_BEDROCK$)/u.test(name)) delete env[name];
  return {...env, CLAUDE_CONFIG_DIR: home, ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: token,
    ANTHROPIC_MODEL: model, ANTHROPIC_SMALL_FAST_MODEL: model, ANTHROPIC_DEFAULT_OPUS_MODEL: model, ANTHROPIC_DEFAULT_SONNET_MODEL: model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: model, CLAUDE_CODE_SUBAGENT_MODEL: model,
    // (The app's tools can take long — a command, an E2E run, the user's approval: half an hour, as for Codex.)
    MCP_TOOL_TIMEOUT: '1800000',
    CLAUDE_CODE_MAX_RETRIES: '0', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1',
    DISABLE_ERROR_REPORTING: '1', DISABLE_BUG_COMMAND: '1', CLAUDE_CODE_IDE_SKIP_AUTO_INSTALL: '1', CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: '1'};
}

// ── Messages ⇄ Responses ──
const textOfBlocks = content => typeof content === 'string' ? content
  : Array.isArray(content) ? content.filter(block => block?.type === 'text').map(block => block.text ?? '').join('\n') : '';
const imagePart = block => block?.source?.type === 'base64' ? {type: 'input_image', image_url: `data:${block.source.media_type};base64,${block.source.data}`}
  : block?.source?.type === 'url' ? {type: 'input_image', image_url: block.source.url} : null;
// Schemas as a Responses server takes them (no $schema or other JSON Schema meta keys).
const cleanSchema = value => {
  if (Array.isArray(value)) return value.map(cleanSchema);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !['$schema', '$id', '$comment'].includes(key)).map(([key, inner]) => [key, cleanSchema(inner)]));
};
// One Messages request (as Claude Code sends it) as a Responses request for the AI API's model.
export function toResponsesRequest(body, {model, effort = '', maxOutputTokens = 32768} = {}) {
  const input = [];
  for (const message of Array.isArray(body?.messages) ? body.messages : []) {
    const blocks = typeof message.content === 'string' ? [{type: 'text', text: message.content}] : Array.isArray(message.content) ? message.content : [];
    if (message.role === 'assistant') {
      let text = '';
      const flush = () => { if (text.trim()) input.push({role: 'assistant', content: [{type: 'output_text', text}]}); text = ''; };
      for (const block of blocks) {
        if (block?.type === 'text') text += (text ? '\n' : '') + (block.text ?? '');
        else if (block?.type === 'tool_use') { flush(); input.push({type: 'function_call', call_id: block.id, name: block.name, arguments: JSON.stringify(block.input ?? {})}); }
      }
      flush();
      continue;
    }
    let parts = [];
    const flush = () => { if (parts.length) input.push({role: 'user', content: parts}); parts = []; };
    for (const block of blocks) {
      if (block?.type === 'text' && block.text) parts.push({type: 'input_text', text: block.text});
      else if (block?.type === 'image') { const part = imagePart(block); if (part) parts.push(part); }
      else if (block?.type === 'document') parts.push({type: 'input_text', text: `[첨부 문서: ${block.title ?? block.source?.media_type ?? '문서'} — 이 모델에는 문서를 보낼 수 없습니다]`});
      else if (block?.type === 'tool_result') {
        flush();
        const content = typeof block.content === 'string' ? block.content : textOfBlocks(block.content);
        const images = Array.isArray(block.content) ? block.content.filter(item => item?.type === 'image').length : 0;
        input.push({type: 'function_call_output', call_id: block.tool_use_id,
          output: (block.is_error ? '[오류] ' : '') + (content || (images ? `(이미지 ${images}개)` : '(출력 없음)'))});
      }
    }
    flush();
  }
  const system = typeof body?.system === 'string' ? body.system : textOfBlocks(body?.system);
  const tools = (Array.isArray(body?.tools) ? body.tools : []).filter(tool => tool?.name && tool.input_schema)
    .map(tool => ({type: 'function', name: tool.name, description: String(tool.description ?? '').slice(0, 16000), parameters: cleanSchema(tool.input_schema)}));
  const choice = body?.tool_choice;
  const toolChoice = !tools.length ? undefined : choice?.type === 'any' ? 'required' : choice?.type === 'tool' ? {type: 'function', name: choice.name}
    : choice?.type === 'none' ? 'none' : 'auto';
  return {model, ...(system ? {instructions: system} : {}), input, ...(tools.length ? {tools, tool_choice: toolChoice} : {}),
    max_output_tokens: Math.min(Number(body?.max_tokens) || maxOutputTokens, maxOutputTokens),
    ...(typeof body?.temperature === 'number' && !effort ? {temperature: body.temperature} : {}),
    ...(effort ? {reasoning: {effort}} : {}), store: false, stream: true};
}

// Responses events → Messages stream events. push(event) returns the Messages events it makes; end() the closing ones.
export function messagesStream({model, id = 'msg_' + randomBytes(12).toString('hex')} = {}) {
  let started = false, index = -1, open = null, done = false, tools = 0, output = 0, input = 0, stop = null;
  const blocks = new Map();
  const out = [];
  const start = () => { if (!started) { started = true; out.push({type: 'message_start', message: {id, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: {input_tokens: 0, output_tokens: 0}}}); } };
  const close = () => { if (open !== null) { out.push({type: 'content_block_stop', index: open.index}); open = null; } };
  const begin = (key, block) => { start(); close(); open = {key, index: ++index, kind: block.type, sent: false}; blocks.set(key, open); out.push({type: 'content_block_start', index: open.index, content_block: block}); return open; };
  const textBlock = key => (open?.key === key && open.kind === 'text') ? open : begin(key, {type: 'text', text: ''});
  const finish = () => {
    if (done) return;
    done = true;
    start(); close();
    out.push({type: 'message_delta', delta: {stop_reason: stop ?? (tools ? 'tool_use' : 'end_turn'), stop_sequence: null}, usage: {input_tokens: input, output_tokens: output}});
    out.push({type: 'message_stop'});
  };
  function push(event) {
    out.length = 0;
    const type = String(event?.type ?? '');
    if (type === 'response.created' || type === 'response.in_progress') start();
    else if (type === 'response.output_item.added' && event.item?.type === 'function_call') {
      tools++;
      begin(event.item.id ?? event.item.call_id, {type: 'tool_use', id: event.item.call_id ?? event.item.id, name: event.item.name, input: {}});
    } else if (type === 'response.output_text.delta' && event.delta) {
      const block = textBlock(event.item_id ?? 'text' + (event.output_index ?? 0));
      block.sent = true;
      out.push({type: 'content_block_delta', index: block.index, delta: {type: 'text_delta', text: event.delta}});
    } else if (type === 'response.function_call_arguments.delta' && event.delta) {
      const block = blocks.get(event.item_id);
      if (block && open === block) { block.sent = true; out.push({type: 'content_block_delta', index: block.index, delta: {type: 'input_json_delta', partial_json: event.delta}}); }
    } else if (type === 'response.output_item.done') {
      const item = event.item ?? {};
      if (item.type === 'function_call') {
        let block = blocks.get(item.id ?? item.call_id);
        if (!block) { tools++; block = begin(item.id ?? item.call_id, {type: 'tool_use', id: item.call_id ?? item.id, name: item.name, input: {}}); }
        if (!block.sent && open === block) out.push({type: 'content_block_delta', index: block.index, delta: {type: 'input_json_delta', partial_json: String(item.arguments || '{}')}});
        if (open === block) close();
      } else if (item.type === 'message') {
        const key = item.id ?? 'text' + (event.output_index ?? 0);
        const known = blocks.get(key);
        if (!known?.sent) {
          const text = (Array.isArray(item.content) ? item.content : []).filter(part => part?.type === 'output_text').map(part => part.text ?? '').join('');
          if (text) { const block = textBlock(key); block.sent = true; out.push({type: 'content_block_delta', index: block.index, delta: {type: 'text_delta', text}}); }
        }
        if (open?.key === key) close();
      }
    } else if (type === 'response.completed' || type === 'response.incomplete') {
      const usage = event.response?.usage ?? {};
      input = Number(usage.input_tokens) || 0;
      output = Number(usage.output_tokens) || 0;
      if (type === 'response.incomplete' || event.response?.incomplete_details?.reason === 'max_output_tokens') stop = 'max_tokens';
      finish();
    } else if (type === 'response.failed' || type === 'error') {
      const error = event.response?.error ?? event.error ?? event;
      out.push({type: 'error', error: {type: 'api_error', message: String(error?.message ?? JSON.stringify(error)).slice(0, 2000)}});
      done = true;
    }
    return [...out];
  }
  return {push, end() { out.length = 0; if (!done) finish(); return [...out]; }, get failed() { return done && !started; }, get ended() { return done; }};
}
// A finished Messages response made from the stream's events (for a request that did not ask to stream).
export function collectMessage(events) {
  let message = null;
  const content = [];
  const partial = new Map();
  for (const event of events) {
    if (event.type === 'message_start') message = {...event.message};
    else if (event.type === 'content_block_start') content[event.index] = {...event.content_block};
    else if (event.type === 'content_block_delta') {
      const block = content[event.index];
      if (event.delta.type === 'text_delta') block.text += event.delta.text;
      else if (event.delta.type === 'input_json_delta') partial.set(event.index, (partial.get(event.index) ?? '') + event.delta.partial_json);
    } else if (event.type === 'message_delta') Object.assign(message ??= {}, {stop_reason: event.delta.stop_reason, usage: event.usage});
  }
  for (const [index, text] of partial) { try { content[index].input = JSON.parse(text || '{}'); } catch { content[index].input = {}; } }
  return {...message, content: content.filter(Boolean)};
}

// ── The gateway ──
// http://127.0.0.1:<port> for one run: /v1/messages (the model, through forward), /v1/messages/count_tokens (an
// estimate), /mcp (the app's tools). onResult({route, status, ms}) is told how each model request ended.
const defaultWaits = process.env.SNC_DEBUG_RATE_WAITS === 'fast' ? {first: 50, longest: 100, total: 400} : {first: 2000, longest: 60_000, total: 15 * 60_000};
const anthropicError = (status, type, message) => ({status, body: JSON.stringify({type: 'error', error: {type, message}})});
export async function startClaudeGateway({forward, mcp, model, effort = '', maxOutputTokens = 32768, onResult, onWait, waits = defaultWaits}) {
  const token = 'sk-snc-' + randomBytes(24).toString('base64url');
  const accepted = [Buffer.from(token), Buffer.from('Bearer ' + token)];
  const dropped = new Set();
  // A reasoning level above high (xhigh, max, ultra) the server refused: high for the rest of the run, as Codex's gateway does.
  let clamped = false;
  const server = http.createServer(async (request, response) => {
    const send = ({status, body}, headers = {}) => {
      if (!response.headersSent) response.writeHead(status, {'content-type': 'application/json', ...headers});
      response.end(body);
    };
    const given = Buffer.from(String(request.headers['x-api-key'] ?? request.headers.authorization ?? ''));
    if (!accepted.some(value => value.length === given.length && timingSafeEqual(value, given))) return send(anthropicError(401, 'authentication_error', 'invalid token'));
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/mcp') return serveMcp(request, response, mcp, (status, message) => send({status, body: JSON.stringify({error: {message}})}), {stream: true});
    if (request.method !== 'POST' || !['/v1/messages', '/v1/messages/count_tokens'].includes(url.pathname)) return send(anthropicError(404, 'not_found_error', 'not available'));
    const chunks = [];
    let size = 0;
    try { for await (const chunk of request) { size += chunk.length; if (size > 64 * 1024 * 1024) return send(anthropicError(413, 'request_too_large', 'request too large')); chunks.push(chunk); } }
    catch { return; }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(anthropicError(400, 'invalid_request_error', 'invalid JSON')); }
    // Token counts: an estimate (about four characters a token) — Claude Code uses it only to judge context size.
    if (url.pathname === '/v1/messages/count_tokens') return send({status: 200, body: JSON.stringify({input_tokens: Math.ceil(JSON.stringify(body).length / 4)})});
    const controller = new AbortController();
    response.on('close', () => { if (!response.writableFinished) controller.abort(); });
    const asked = Date.now();
    let text = JSON.stringify(toResponsesRequest(body, {model, effort, maxOutputTokens}));
    if (clamped) text = withEffort(text, 'high');
    const once = payload => forward({route: '/responses', method: 'POST', body: payload, signal: controller.signal,
      headers: {'content-type': 'application/json', accept: 'text/event-stream'}});
    // A 429 goes back at once (no retries: the work stops for 다시 이어서 하기); brief outages (502/503/504, no
    // connection) are waited out like Codex's gateway does; a field the server refuses goes again without it.
    let upstream;
    try {
      for (let attempt = 0, refusals = 0; ; attempt++) {
        let failure = null;
        try { upstream = await once(withoutFields(text, dropped)); } catch (error) { if (controller.signal.aborted) return; failure = error; upstream = null; }
        if (upstream?.status === 429) break;
        if (upstream?.ok && /event-stream/iu.test(upstream.headers.get('content-type') ?? '')) {
          const looked = await refusedInStream(upstream);
          if (looked.busy) { upstream = new Response(looked.text, {status: 429, headers: {'content-type': 'application/json'}}); break; }
          upstream = looked.response;
          break;
        }
        if (upstream && [400, 422].includes(upstream.status) && refusals < 3) {
          const detail = await upstream.text();
          const level = effortOf(text);
          if (level && !standardEfforts.includes(level) && /effort|reasoning/iu.test(detail)) { refusals++; clamped = true; text = withEffort(text, 'high'); attempt--; continue; }
          const fields = refusedFields(detail, text).filter(field => !dropped.has(field));
          if (fields.length) { refusals++; for (const field of fields) dropped.add(field); attempt--; continue; }
          upstream = new Response(detail, {status: upstream.status, headers: upstream.headers});
          break;
        }
        if (!failure && ![502, 503, 504].includes(upstream.status)) break;
        const after = Number(upstream?.headers.get('retry-after'));
        const wait = Math.min(waits.longest, Number.isFinite(after) && after > 0 ? after * 1000 : waits.first * 2 ** attempt);
        if (Date.now() - asked + wait > waits.total) { if (failure) throw failure; break; }
        await upstream?.body?.cancel().catch(() => {});
        onWait?.({status: failure ? 'connection' : upstream.status, seconds: Math.round(wait / 1000), attempt: attempt + 1});
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, wait);
          controller.signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('stopped')); }, {once: true});
        });
      }
    } catch (error) {
      onResult?.({route: '/responses', status: 502, ms: Date.now() - asked, error: String(error?.cause?.code ?? error?.message ?? 'error').slice(0, 200)});
      return send(anthropicError(502, 'api_error', 'AI API request failed: ' + (error?.cause?.code ?? error?.message ?? 'error')), {'x-should-retry': 'false'});
    }
    onResult?.({route: '/responses', status: upstream.status, ms: Date.now() - asked, ...(upstream.headers.get('x-snc-rate-limit') ? {limit: upstream.headers.get('x-snc-rate-limit')} : {})});
    if (!upstream.ok) {
      const detail = (await upstream.text().catch(() => '')).slice(0, 4000);
      const type = upstream.status === 429 ? 'rate_limit_error' : upstream.status === 401 || upstream.status === 403 ? 'authentication_error' : upstream.status >= 500 ? 'api_error' : 'invalid_request_error';
      return send(anthropicError(upstream.status, type, `${upstream.status} ${detail}`), {'x-should-retry': 'false'});
    }
    const converter = messagesStream({model: body.model || model});
    const stream = body.stream === true;
    const collected = [];
    const emit = events => {
      for (const event of events) {
        if (stream) {
          if (!response.headersSent) response.writeHead(200, {'content-type': 'text/event-stream', 'cache-control': 'no-cache'});
          response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
        } else collected.push(event);
      }
    };
    const kind = upstream.headers.get('content-type') ?? '';
    try {
      if (/event-stream/iu.test(kind)) {
        const decoder = new TextDecoder();
        let buffer = '';
        const block = raw => {
          const data = raw.split(/\r?\n/u).filter(line => line.startsWith('data:')).map(line => line.slice(5).replace(/^ /u, '')).join('\n');
          if (!data || data === '[DONE]') return;
          try { emit(converter.push(JSON.parse(data))); } catch {}
        };
        for await (const chunk of upstream.body) {
          buffer += decoder.decode(chunk, {stream: true});
          for (let match; (match = /\r?\n\r?\n/u.exec(buffer));) { block(buffer.slice(0, match.index)); buffer = buffer.slice(match.index + match[0].length); }
        }
        if (buffer.trim()) block(buffer);
        // Ended without its end (response.completed): the connection dropped mid-answer. Said so — the half that
        // came is not the answer, and the app waits and goes on with the same conversation.
        if (!converter.ended) throw new Error('stream disconnected before completion');
      } else {
        // A server that answered with the whole response at once: its output items as events.
        const whole = JSON.parse(await upstream.text());
        emit(converter.push({type: 'response.created'}));
        for (const [index, item] of (whole.output ?? []).entries()) emit(converter.push({type: 'response.output_item.done', output_index: index, item}));
        emit(converter.push({type: 'response.completed', response: whole}));
      }
      emit(converter.end());
    } catch (error) {
      if (controller.signal.aborted) return;
      const why = String(error?.message ?? 'error');
      emit([{type: 'error', error: {type: 'api_error', message: 'AI API stream disconnected before completion' + (/stream disconnected/u.test(why) ? '' : ': ' + why)}}]);
    }
    if (stream) { if (!response.headersSent) response.writeHead(200, {'content-type': 'text/event-stream'}); return response.end(); }
    const failed = collected.find(event => event.type === 'error');
    if (failed) return send({status: 500, body: JSON.stringify(failed)}, {'x-should-retry': 'false'});
    send({status: 200, body: JSON.stringify(collectMessage(collected))});
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return {url: `http://127.0.0.1:${server.address().port}`, token,
    close: () => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()); })};
}

// ── The conversation as it was at a past point ──
// The last thing Claude Code said before a time (ms), in a session's record (projects/<folder>/<session>.jsonl): the
// message a resume goes back to (--resume <session> --resume-session-at <uuid> --fork-session: the session itself
// stays as it was, and what comes next goes on in a copy that ends there). null: nothing was said before it.
export function claudeMessageBefore(text, before) {
  let found = null, latest = -Infinity;
  for (const line of String(text ?? '').split('\n')) {
    if (!line.includes('"assistant"')) continue;
    let item;
    try { item = JSON.parse(line); } catch { continue; }
    if (item?.type !== 'assistant' || typeof item.uuid !== 'string' || item.isSidechain) continue;
    const at = Date.parse(item.timestamp ?? '');
    if (Number.isFinite(at) && at < before && at >= latest) { latest = at; found = item.uuid; }
  }
  return found;
}
