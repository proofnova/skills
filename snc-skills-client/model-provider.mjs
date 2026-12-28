import timers from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,unlink,writeFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {refusedInStream} from './codex-engine.mjs';

const defaults = {
  baseUrl:"", model:"", wire_api:"responses", timeoutSeconds:90, maxOutputTokens:32768,
  temperature:null, maxRequestsPerMinute:60, maxConcurrentRequests:3, maxAttempts:10, retryDelaySeconds:120, quality:'enhanced', reasoningEffort:'',
  engine:'codex',
  // Codex 전체 허용: Codex runs without its sandbox (network, Git, files outside the work folder) and the app's approval
  // cards are skipped; commands that change the system or cannot be undone are still refused.
  fullAccess:false,
};
// Work tasks are done by Codex CLI or Claude Code (설정 › AI API 연동 › 작업 엔진), both always through the app's
// gateway with this profile (the internal model). 'snc' is still read from older saved settings, as 'codex'.
export const engines=['codex','claude'];
const knownEngines=['snc','codex','claude'];
const engineOf=value=>value==='claude'?'claude':'codex';

// The model a profile uses when its model ID is left empty: one from the server's model list. A model saved before
// stays when the server still lists it; otherwise a Codex model, then a GPT-5 one, then the first text model.
const notTextModel=/embed|rerank|whisper|tts|audio|speech|transcri|dall-?e|image|moderation|ocr|realtime/iu;
export function chooseModel(ids,previous=''){
  const text=[...new Set(ids.filter(id=>typeof id==='string'&&id.trim()&&id.length<=160))].filter(id=>!notTextModel.test(id));
  if(previous&&text.includes(previous))return previous;
  return text.find(id=>/codex/iu.test(id))??text.find(id=>/gpt-5/iu.test(id))??text[0]??'';
}
const reasoningEfforts=['','minimal','low','medium','high','xhigh','max','ultra'];

class Problem extends Error {
  constructor(code,status=400){
    const messages={
      CONSOLE_INVALID_URL:'http:// 또는 https://로 시작하는 주소를 입력하세요 (아이디·비밀번호·? 없이).',
      CONSOLE_INVALID_PROFILE:'모델과 설정 범위를 확인하세요.',
      CONSOLE_PROVIDER_REQUIRED:'설정에서 AI API 연결을 저장하세요.',
      CONSOLE_API_KEY_UNAVAILABLE:'설정에서 AI API 키를 다시 입력하세요.',
      CONSOLE_INVALID_INTEGRATION:'연결의 작업 목록을 확인하세요.',
      CONSOLE_INTEGRATION_PLAN_UNAVAILABLE:'자동 파라미터를 만들지 못했습니다. AI API 설정과 호출 한도를 확인하세요.',
      CONSOLE_MODEL_NOT_FOUND:'모델 ID를 자동으로 찾지 못했습니다. 기본 URL과 API 키를 확인하거나 모델 ID를 직접 입력하세요.',
    };
    super(messages[code]??'AI API 요청을 처리하지 못했습니다.');
    Object.assign(this,{code,status});
  }
}

const certificateErrors = new Set([
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN", "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID", "ERR_TLS_CERT_ALTNAME_INVALID", "CERT_REVOKED",
]);

function check(ok, code = "CONSOLE_INVALID_INPUT", status = 400) {
  if (!ok) throw new Problem(code, status);
}

function providerUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Problem("CONSOLE_INVALID_URL"); }
  // Plain HTTP is allowed for any host, such as an in-house model server (http://common.llm.snc.com/v1).
  // The API key then travels unencrypted, so it belongs only on a trusted network.
  check(!url.username && !url.password && !url.search && !url.hash && url.hostname &&
    (url.protocol === "https:" || url.protocol === "http:"),
  "CONSOLE_INVALID_URL");
  return url.href.replace(/\/+$/u, "");
}

function retryAfter(value, now) {
  if (!value) return 0;
  if (/^\d+$/u.test(value)) {
    const time = now + Number(value) * 1000;
    return Number.isSafeInteger(time) ? time : 0;
  }
  const time = Date.parse(value);
  return Number.isFinite(time) ? Math.max(now, time) : 0;
}

async function readProviderJson(response, limit) {
  const reader = response.body?.getReader();
  check(reader, "CONSOLE_PROVIDER_RESPONSE");
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.length;
      if (bytes > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
}

// Streamed answers time out by silence only where a caller asks (idleTimeout); the app's steps set it per use.
const streamIdleByDefault = false;
const textLimit = 64000;
const outputText = value => value?.output_text ?? value?.output?.filter(item => item.type === "message").flatMap(item =>
  (item.content ?? []).filter(part => part.type === "output_text").map(part => part.text)).join("\n");
const tokenUsage = value => Object.fromEntries(Object.entries(value ?? {}).filter(([name, amount]) =>
  ["prompt_tokens", "completion_tokens", "input_tokens", "output_tokens", "total_tokens"].includes(name) &&
  Number.isSafeInteger(amount) && amount >= 0));
// Reasoning models (Qwen, DeepSeek and others) may write their thinking between <think> tags before the answer;
// only the answer is kept, and nothing is shown while the thinking is still open.
export const visibleText = text => String(text ?? "").replace(/^\s*<think>[\s\S]*?<\/think>\s*/iu, "").replace(/^\s*<think>[\s\S]*$/iu, "");

async function readProviderStream(response, wireApi, onText, onChunk) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "", data = [], eventName = "", content = "", usage = {}, bytes = 0;
  let finished = false, incomplete = false, error;
  function append(delta) {
    if (typeof delta !== "string" || !delta) return;
    if (content.length + delta.length > textLimit) incomplete = true;
    const next = (content + delta).slice(0, textLimit);
    if (next !== content) { content = next; onText?.(visibleText(content)); }
  }
  function dispatch() {
    const payload = data.join("\n"), name = eventName;
    data = [];
    eventName = "";
    if (!payload) return;
    if (payload === "[DONE]") { if (wireApi === "chat") finished = true; return; }
    const value = JSON.parse(payload);
    const type = value.type ?? name;
    if (value.error || ["error", "response.failed"].includes(type)) {
      const detail = JSON.stringify(value.error ?? value.response?.error ?? value).slice(0, 2000);
      error = contextExceeded(detail) ? "PROVIDER_CONTEXT_LIMIT" : "PROVIDER_STREAM_ERROR";
      return;
    }
    if (wireApi === "responses") {
      if (type === "response.output_text.delta") append(value.delta);
      if (["response.completed", "response.incomplete"].includes(type)) {
        if (!content) append(outputText(value.response));
        usage = tokenUsage(value.response?.usage);
        finished = true;
        incomplete ||= type === "response.incomplete";
      }
    } else {
      const choice = value.choices?.[0];
      append(choice?.delta?.content);
      if (choice?.finish_reason) {
        finished = true;
        incomplete ||= choice.finish_reason === "length";
      }
      if (value.usage) usage = tokenUsage(value.usage);
    }
  }
  function consume(text) {
    buffer += text;
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).replace(/\r$/u, "");
      buffer = buffer.slice(newline + 1);
      if (!line) dispatch();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /u, ""));
      else if (line.startsWith("event:")) eventName = line.slice(6).trim();
    }
  }
  for await (const chunk of response.body) {
    onChunk?.();
    bytes += chunk.length;
    if (bytes > 4 * 1024 * 1024) { error = "PROVIDER_RESPONSE_LIMIT"; break; }
    consume(decoder.decode(chunk, { stream: true }));
    if (error) break;
    // A chat stream may end with finish_reason and then only a usage chunk and [DONE]; both are read.
  }
  if (!error) consume(decoder.decode() + "\n\n");
  const answer = visibleText(content);
  if (error || !finished) return { error: error ?? "PROVIDER_STREAM_INTERRUPTED", content: answer, streamed: Boolean(content) };
  if (!answer.trim()) return { error: "PROVIDER_EMPTY_OUTPUT" };
  return { content: answer, usage, incomplete };
}

export function providerJobTimeoutMs(profile, maxAttempts = profile.maxAttempts ?? 1) {
  if (profile.jobTimeoutSeconds) return profile.jobTimeoutSeconds * 1000;
  return (maxAttempts * profile.timeoutSeconds + (maxAttempts - 1) * (profile.retryDelaySeconds ?? 5)) * 1000;
}

// Like Codex's model providers: overloaded servers (5xx, 408), dropped connections and streams that break before any
// text are tried again with exponential backoff (Retry-After honoured); requests the server refuses (400-404, 422) are not.
const transientStatus = new Set([408, 409, 425, 500, 502, 503, 504, 520, 521, 522, 523, 524, 529]);
const transientCodes = new Set(["ECONNRESET", "ECONNREFUSED", "ECONNABORTED", "ETIMEDOUT", "EPIPE", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH",
  "ENOTFOUND", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_CLOSED", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"]);
export const backoffMs = (attempt, random = Math.random) => Math.round(Math.min(30_000, 1000 * 2 ** Math.max(0, attempt - 1)) * (0.8 + 0.4 * random()));
const contextExceeded = text => /context[_ ]length[_ ]exceeded|maximum context length|context (?:window|length) (?:is )?exceeded|exceeds? the (?:model'?s? )?context|too many (?:input )?tokens|prompt is too long|input is too long|reduce the length of the (?:messages|input)/iu.test(text);
// Optional request fields that some OpenAI-compatible servers refuse: after a 400 that names one, the request is sent
// again without them (and without them from then on for that server and model).
const optionalFields = ["reasoning", "reasoning_effort", "prompt_cache_key", "stream_options", "temperature", "max_completion_tokens", "chat_template_kwargs"];
const plainServers = new Map();
// Servers whose chat endpoint refused a routing question: asked with the profile's own endpoint from then on.
const routeServers = new Set();
const fieldRefused = (text, field) => new RegExp(String.raw`\b${field}\b`, "iu").test(text) &&
  /unsupported|unknown|unrecognized|not (?:supported|permitted|allowed)|extra (?:inputs?|fields?)|invalid|does not support|unexpected/iu.test(text);

function requestPayload(profile, messages, { stream, cacheKey }, refused) {
  const wireApi = profile.wire_api ?? profile.protocol;
  const effort = profile.reasoningEffort;
  const payload = wireApi === "responses"
    ? { model: profile.model, input: messages.map(message => message.role === "assistant"
        ? { type: "message", role: "assistant", content: [{ type: "output_text", text: message.content, annotations: [] }] }
        : Array.isArray(message.content) ? { ...message, content: message.content.map(part => part.type === "image_url"
          ? { type: "input_image", image_url: part.image_url.url, detail: "auto" }
          : { type: "input_text", text: part.text }) } : message), max_output_tokens: profile.maxOutputTokens, store: false,
        ...(stream ? { stream: true } : {}), ...(effort ? { reasoning: { effort } } : {}), ...(cacheKey ? { prompt_cache_key: cacheKey } : {}) }
    : { model: profile.model, messages, ...(refused.has("max_tokens") ? { max_completion_tokens: profile.maxOutputTokens } : { max_tokens: profile.maxOutputTokens }),
        stream: Boolean(stream), ...(stream ? { stream_options: { include_usage: true } } : {}), ...(effort ? { reasoning_effort: effort } : {}) };
  if (profile.temperature !== null && profile.temperature !== undefined) payload.temperature = profile.temperature;
  // A short classification asks a reasoning model (Qwen and others behind vLLM or SGLang) not to think first; a server
  // that does not take the field gets the request again without it.
  if (profile.thinking === false && wireApi !== "responses") payload.chat_template_kwargs = { enable_thinking: false };
  for (const field of refused) if (field !== "max_tokens") delete payload[field];
  return payload;
}

// A 429 is waited out, not counted as an attempt: from two seconds, doubling, up to retryDelaySeconds (or longer when
// the provider says so), at most this many times per request.
const rateLimitRetries = 12;
export const rateLimitBackoffMs = (count, capSeconds = 120, random = Math.random) =>
  Math.round(Math.min(capSeconds * 1000, 2000 * 2 ** Math.max(0, count - 1)) * (0.8 + 0.4 * random()));
// A wait the provider names that is longer than this ends the request with its time, instead of holding it.
const longestRateWait = 5 * 60_000;
// "1s", "6m0s", "250ms", "1.5" (seconds), as in x-ratelimit-reset-* headers.
function duration(value) {
  const text = String(value ?? "").trim();
  if (/^\d+(?:\.\d+)?$/u.test(text)) return Number(text) * 1000;
  let total = 0, matched = false;
  for (const [, number, unit] of text.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/gu)) {
    matched = true;
    total += Number(number) * {ms: 1, s: 1000, m: 60_000, h: 3_600_000}[unit];
  }
  return matched ? total : 0;
}
// The provider's own word on its limits: OpenAI-style x-ratelimit-* headers say when the window has no room left.
export function rateHeaders(headers, now = Date.now()) {
  let pause = 0;
  for (const kind of ["requests", "tokens"]) {
    const remaining = headers?.get?.("x-ratelimit-remaining-" + kind);
    if (remaining !== null && remaining !== undefined && Number(remaining) <= 0)
      pause = Math.max(pause, now + Math.max(1000, duration(headers.get("x-ratelimit-reset-" + kind)) || 1000));
  }
  return pause;
}
// What a 429 body says. GLM (Zhipu / Z.ai) answers with codes: 1302 too many requests at once, 1303 too often, 1305
// model busy, 1308/1310 the plan's usage window used up (with the time it resets), 1113 no balance.
export function rateLimitKind(body) {
  const code = String(body?.error?.code ?? body?.code ?? "");
  const text = String(body?.error?.message ?? body?.message ?? body?.msg ?? "");
  if (["insufficient_quota", "billing_hard_limit_reached", "1113"].includes(code) || /insufficient (?:balance|quota)|余额不足/iu.test(text))
    return { kind: "quota" };
  if (["1308", "1310"].includes(code) || /usage limit|使用上限|额度已用/iu.test(text)) {
    const reset = /(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?)/u.exec(text)?.[1];
    return { kind: "usage", reset: reset ?? null };
  }
  if (code === "1302" || /concurren|并发/iu.test(text)) return { kind: "concurrency" };
  return { kind: "rate" };
}

export async function providerRequest(profile, key, {
  messages, signal, fetcher = fetch, reserveAttempt, onRateLimit, onWait, onText, onDispatch, onResponse, cacheKey, random = Math.random,
  acquire, onSuccess,
} = {}) {
  const wireApi = profile.wire_api ?? profile.protocol;
  const endpoint = !messages ? "/models" : wireApi === "responses" ? "/responses" : "/chat/completions";
  const server = profile.baseUrl + " " + profile.model;
  const refused = new Set(plainServers.get(server) ?? []);
  const maxAttempts = messages ? profile.maxAttempts ?? 1 : 1;
  const jobTimeoutMs = providerJobTimeoutMs(profile, maxAttempts);
  // The request's time limit. Time spent waiting for a free slot (other requests to the same server still running)
  // is added to it, so a request is not timed out by work it waited behind.
  const timeoutController = new AbortController();
  const timeout = timeoutController.signal;
  let deadline = Date.now() + jobTimeoutMs, deadlineTimer;
  const armDeadline = () => {
    clearTimeout(deadlineTimer);
    deadlineTimer = setTimeout(() => timeoutController.abort(new DOMException("timeout", "TimeoutError")), Math.max(0, deadline - Date.now()));
  };
  armDeadline();
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let attempts = 0, failures = 0, rateLimits = 0;
  let release = () => {};
  let lastRateLimit = null, lastFailure = null;
  let attemptTimeout;
  let streamedText = "";
  // A transient failure waits (backoff or Retry-After) and tries again while attempts and time remain.
  async function retryLater(failure, retryAt) {
    release();
    lastFailure = failure;
    if (attempts >= maxAttempts || retryAt >= deadline) return false;
    onWait?.(retryAt);
    await timers.setTimeout(Math.max(0, retryAt - Date.now()), undefined, { signal: requestSignal });
    return true;
  }
  try {
    while (attempts < maxAttempts) {
      requestSignal.throwIfAborted();
      // Requests to one server go one slot at a time (acquire); the wait for a slot does not use up the time limit.
      if (acquire && messages) {
        const queued = Date.now();
        release = await acquire(requestSignal, profile.waitInLine === false ? undefined : at => onWait?.(at));
        if (profile.waitInLine !== false) { deadline += Date.now() - queued; armDeadline(); }
      }
      const now = Date.now();
      const next = reserveAttempt?.(now);
      if (next > now) {
        // Over the requests per minute, or the server asked for a pause: wait for it when it falls within the time
        // limit (the user sees when the next request goes), otherwise end with that time.
        release();
        if (next >= deadline) return { error: lastRateLimit?.error ?? "PROVIDER_REQUEST_LIMIT", retryAt: next };
        onWait?.(next);
        await timers.setTimeout(next - now, undefined, { signal: requestSignal });
        continue;
      }
      lastRateLimit = null;
      attempts++;
      const payload = messages ? requestPayload(profile, messages, { stream: Boolean(onText), cacheKey }, refused) : undefined;
      // An idle timeout (profile.idleTimeout, streamed answers only) restarts whenever data arrives, so a slow model
      // that keeps writing (or reasoning) is not cut off; a silent connection still times out.
      const idle = Boolean(messages && onText && (profile.idleTimeout ?? streamIdleByDefault));
      let attemptTimer;
      const attemptController = new AbortController();
      // Before the first text a reasoning model may think in silence for minutes (longer under load): up to ten
      // minutes are allowed for that, then timeoutSeconds of silence between pieces of text.
      let begun = false;
      const arm = () => {
        clearTimeout(attemptTimer);
        attemptTimer = setTimeout(() => attemptController.abort(new DOMException("timeout", "TimeoutError")),
          (begun ? profile.timeoutSeconds : Math.max(profile.timeoutSeconds, 600)) * 1000);
        attemptTimer.unref?.();
      };
      arm();
      // A reasoning model sometimes loops in its thinking for minutes before a short answer; asked again, it usually
      // answers within seconds. With profile.thinkSeconds (work-agent steps), a first attempt that has shown no answer
      // text by then is dropped and asked again at once; the next attempt may think as long as it needs.
      let overthought = false;
      const thinking = profile.thinkSeconds && idle && attempts === 1 ? setTimeout(() => {
        if (begun) return;
        overthought = true;
        attemptController.abort(new DOMException("thinking", "TimeoutError"));
      }, profile.thinkSeconds * 1000) : undefined;
      thinking?.unref?.();
      attemptTimeout = idle ? attemptController.signal : AbortSignal.timeout(profile.timeoutSeconds * 1000);
      if (!idle) clearTimeout(attemptTimer);
      onDispatch?.({ endpoint, payload, attempt: attempts });
      let response;
      try {
        response = await fetcher(profile.baseUrl + endpoint, {
          method: messages ? "POST" : "GET",
          headers: {
            ...(messages ? { "Content-Type": "application/json" } : {}),
            ...(key ? { Authorization: "Bearer " + key } : {}),
          },
          body: payload ? JSON.stringify(payload) : undefined,
          redirect: "error",
          signal: AbortSignal.any([requestSignal, attemptTimeout]),
          ...(globalThis[Symbol.for("snc.modelDispatcher")] ? { dispatcher: globalThis[Symbol.for("snc.modelDispatcher")] } : {}),
        });
      } catch (error) {
        clearTimeout(attemptTimer);
        clearTimeout(thinking);
        if (overthought && !signal?.aborted && !timeout.aborted) {
          if (await retryLater({ error: "PROVIDER_TIMEOUT" }, Date.now())) continue;
          return lastFailure;
        }
        const code = error?.cause?.code ?? error?.code;
        // A connection that could not be made or was dropped before any answer is tried again.
        if (messages && !signal?.aborted && !timeout.aborted && (transientCodes.has(code) || (attemptTimeout?.aborted && !idle))) {
          failures++;
          if (await retryLater({ error: attemptTimeout?.aborted ? "PROVIDER_TIMEOUT" : "PROVIDER_CONNECTION_OR_RESPONSE_ERROR" }, Date.now() + backoffMs(failures, random))) continue;
          return lastFailure;
        }
        throw error;
      }
      onResponse?.({ status: response.status, attempt: attempts });
      if (messages && response.status === 429) {
        const body = await readProviderJson(response, 8192).catch(() => null);
        release();
        attemptTimeout = undefined;
        const limit = rateLimitKind(body);
        if (limit.kind === "quota") return { error: "PROVIDER_QUOTA_EXHAUSTED" };
        const now = Date.now();
        const named = retryAfter(response.headers.get("retry-after"), now);
        // The plan's usage window is used up (GLM 1308/1310): nothing to gain from asking again soon.
        if (limit.kind === "usage") {
          onRateLimit?.(Math.max(named, now + longestRateWait), limit);
          return { error: "PROVIDER_USAGE_LIMIT", retryAt: named || null, reset: limit.reset };
        }
        // Not an attempt: a 429 is waited out (shorter first, then longer) while the time limit allows.
        attempts--;
        rateLimits++;
        // Too many at once: the lane already holds it back until a slot frees, so its own wait stays short.
        const cap = limit.kind === "concurrency" ? Math.min(4, profile.retryDelaySeconds ?? 120) : profile.retryDelaySeconds ?? 120;
        const retryAt = Math.max(now + rateLimitBackoffMs(rateLimits, cap, random), named);
        lastRateLimit = { error: "PROVIDER_HTTP_429", retryAt };
        onRateLimit?.(retryAt, limit);
        if (rateLimits > rateLimitRetries || retryAt >= deadline || retryAt - now > longestRateWait) return lastRateLimit;
        onWait?.(retryAt);
        await timers.setTimeout(Math.max(0, retryAt - Date.now()), undefined, { signal: requestSignal });
        continue;
      }
      if (response.ok) onSuccess?.(rateHeaders(response.headers));
      if (!response.ok) {
        const detail = messages && [400, 413, 422].includes(response.status)
          ? await response.text().then(text => text.slice(0, 16000), () => "") : (await response.body?.cancel(), "");
        if (contextExceeded(detail)) return { error: "PROVIDER_CONTEXT_LIMIT" };
        // An optional field the server does not take: the same request again without it (not counted as an attempt).
        const field = response.status === 400 && [...optionalFields, "max_tokens"].find(name => !refused.has(name) && payload && (name in payload ||
          (name === "reasoning_effort" && "reasoning_effort" in payload)) && fieldRefused(detail, name));
        if (field) {
          refused.add(field);
          plainServers.set(server, [...refused]);
          attempts--;
          continue;
        }
        if (messages && transientStatus.has(response.status)) {
          failures++;
          const now = Date.now();
          const retryAt = Math.max(now + backoffMs(failures, random), retryAfter(response.headers.get("retry-after"), now));
          if (await retryLater({ error: "PROVIDER_HTTP_" + response.status }, retryAt)) continue;
          return lastFailure;
        }
        return { error: "PROVIDER_HTTP_" + response.status };
      }
      if (messages && /^text\/event-stream\b/iu.test(response.headers.get("content-type") ?? "")) {
        let result;
        try {
          result = await readProviderStream(response, wireApi, text => {
            streamedText = text;
            // Thinking (<think>…) shows no text yet; the answer has begun only when there is some.
            if (text) begun = true;
            onText?.(text);
          }, idle ? arm : undefined);
        } catch (error) {
          // The stream broke off before any text: tried again like a dropped connection (Codex's stream retries).
          if (streamedText || signal?.aborted || timeout.aborted) throw error;
          result = { error: "PROVIDER_STREAM_INTERRUPTED", streamed: false };
        } finally { clearTimeout(attemptTimer); clearTimeout(thinking); }
        if (result.error === "PROVIDER_STREAM_INTERRUPTED" && !result.streamed && !streamedText && !signal?.aborted) {
          if (!overthought) failures++;
          if (await retryLater({ error: result.error }, Date.now() + (overthought ? 0 : backoffMs(failures, random)))) continue;
          return lastFailure;
        }
        const { streamed, ...outcome } = result;
        return outcome;
      }
      const value = await readProviderJson(response, 2 * 1024 * 1024);
      if (!value) return { error: "PROVIDER_RESPONSE_LIMIT" };
      if (!messages) return Array.isArray(value.data)
        ? { status: "CONNECTED", modelListed: value.data.some(item => item?.id === profile.model),
          models: value.data.map(item => item?.id).filter(id => typeof id === "string").slice(0, 500) }
        : { error: "PROVIDER_INVALID_MODELS" };
      const raw = wireApi === "responses" ? outputText(value) : value.choices?.[0]?.message?.content;
      const content = typeof raw === "string" ? visibleText(raw) : raw;
      if (typeof content !== "string" || !content.trim()) return { error: "PROVIDER_EMPTY_OUTPUT" };
      const incomplete = value.status === "incomplete" || value.choices?.[0]?.finish_reason === "length" || content.length > textLimit;
      return { content: content.slice(0, textLimit), usage: tokenUsage(value.usage), incomplete };
    }
    return lastFailure ?? lastRateLimit ?? { error: "PROVIDER_REQUEST_LIMIT" };
  } catch (error) {
    release();
    const partial = streamedText ? { content: streamedText } : {};
    if (signal?.aborted) return { error: "PROVIDER_CANCELLED", ...partial };
    if (timeout.aborted || attemptTimeout?.aborted) return lastRateLimit ?? lastFailure ?? { error: "PROVIDER_TIMEOUT", ...partial };
    if (streamedText) return { error: "PROVIDER_STREAM_INTERRUPTED", ...partial };
    if (certificateErrors.has(error?.cause?.code ?? error?.code)) return { error: "PROVIDER_TLS_CERTIFICATE_ERROR" };
    // The cause goes to the app log (no request content or key) so a dropped connection can be told from a bad reply.
    console.warn("[model] " + new Date().toISOString() + " " + (error?.name ?? "Error") + ": " + String(error?.message ?? error).slice(0, 200) +
      (error?.cause ? " · cause " + (error.cause.code ?? "") + " " + String(error.cause.message ?? "").slice(0, 200) : ""));
    return { error: "PROVIDER_CONNECTION_OR_RESPONSE_ERROR" };
  } finally {
    release();
    clearTimeout(deadlineTimer);
  }
}

const validText=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max&&!value.includes('\0');
const inRange=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
function validateProfile(input){
  check(validText(input.baseUrl,2048)&&(input.model===undefined||input.model===''||validText(input.model,160))&&['chat','responses'].includes(input.wire_api)&&
    inRange(input.timeoutSeconds,5,600)&&inRange(input.maxOutputTokens,16,32768)&&inRange(input.maxRequestsPerMinute,1,600)&&
    inRange(input.maxAttempts,1,10)&&inRange(input.retryDelaySeconds,1,300)&&
    (input.maxConcurrentRequests===undefined||inRange(input.maxConcurrentRequests,1,16))&&
    (input.temperature===null||(typeof input.temperature==='number'&&input.temperature>=0&&input.temperature<=2))&&
    typeof input.apiKey==='string'&&input.apiKey.length<=4096&&!/[^\x21-\x7e]/u.test(input.apiKey)&&
    typeof input.clearKey==='boolean'&&!(input.apiKey&&input.clearKey)&&
    (input.quality===undefined||['maximum','enhanced','standard'].includes(input.quality))&&
    (input.reasoningEffort===undefined||reasoningEfforts.includes(input.reasoningEffort))&&
    (input.engine===undefined||knownEngines.includes(input.engine))&&
    (input.fullAccess===undefined||typeof input.fullAccess==='boolean'),'CONSOLE_INVALID_PROFILE');
  const profile=Object.fromEntries(Object.keys(defaults).map(key=>[key,input[key]??defaults[key]]));
  return {...profile,engine:engineOf(input.engine),baseUrl:providerUrl(input.baseUrl.trim()),model:(input.model??'').trim()};
}


export function createModelProvider({directory,canEncrypt=()=>false,encrypt,decrypt,fetcher=fetch}){
  const volatile=new Map(), origins=new Map(), lanes=new Map();
  let queue=Promise.resolve();
  const file=account=>path.join(directory,account+'.json');
  const read=async account=>readFile(file(account),'utf8').then(JSON.parse).catch(error=>{
    if(error.code!=='ENOENT')throw error;
    return {};
  });
  function view(account,saved){
    const {encryptedKey,temporaryKey,...profile}=saved;
    return {...defaults,...profile,engine:engineOf(profile.engine),keyConfigured:Boolean(encryptedKey||volatile.has(account)),
      keyPersistence:canEncrypt()?'SYSTEM':'PROCESS_ONLY'};
  }
  async function store(account,input){
    const previous=await read(account);
    const values=validateProfile(input);
    const canKeep=!input.clearKey&&values.baseUrl===previous.baseUrl;
    const useVault=canEncrypt();
    const encryptedKey=input.apiKey ? useVault ? encrypt(input.apiKey) : undefined
      : canKeep ? previous.encryptedKey : undefined;
    const temporaryKey=input.apiKey ? !useVault : Boolean(canKeep&&previous.temporaryKey);
    // The server's models are listed on every save (shown in 명령 프롬프트 to choose from). No model ID given: one of
    // them is registered (see chooseModel); a typed one is kept even when the list cannot be read.
    let key=input.apiKey;
    if(!key&&canKeep){
      try{key=previous.encryptedKey?decrypt(previous.encryptedKey):volatile.get(account)??'';}
      catch{if(!values.model)throw new Problem('CONSOLE_API_KEY_UNAVAILABLE',409);}
    }
    const listed=await providerRequest({...values,timeoutSeconds:Math.min(30,values.timeoutSeconds)},key??'',{fetcher}).catch(()=>({}));
    const models=Array.isArray(listed.models)?listed.models:undefined;
    const detected=!values.model;
    if(detected){
      values.model=chooseModel(models??[],previous.model);
      check(values.model,'CONSOLE_MODEL_NOT_FOUND',422);
    }
    values.models=models??(values.baseUrl===previous.baseUrl&&Array.isArray(previous.models)?previous.models:[]);
    const temporary=file(account)+'.'+randomUUID()+'.tmp';
    await mkdir(directory,{recursive:true,mode:0o700});
    try{
      await writeFile(temporary,JSON.stringify({...values,encryptedKey,temporaryKey}),{flag:'wx',mode:0o600});
      await rename(temporary,file(account));
    }finally{await unlink(temporary).catch(()=>{});}
    if(input.apiKey&&!useVault)volatile.set(account,input.apiKey);
    else if(input.apiKey||!canKeep)volatile.delete(account);
    return {...view(account,{...values,encryptedKey}),...(detected?{modelDetected:true}:{})};
  }
  // One saved profile field changed in place (the model chosen in 명령 프롬프트, the model list read again).
  async function update(account,change){
    const previous=await read(account);
    const next={...previous,...change};
    const temporary=file(account)+'.'+randomUUID()+'.tmp';
    await mkdir(directory,{recursive:true,mode:0o700});
    try{
      await writeFile(temporary,JSON.stringify(next),{flag:'wx',mode:0o600});
      await rename(temporary,file(account));
    }finally{await unlink(temporary).catch(()=>{});}
    return next;
  }
  // Requests to one server share a lane: at most `limit` at once, started at least `spacing` apart. A 429 halves the
  // limit and widens the spacing; each run of answers without one gives a slot back (as TCP does), so a server that
  // allows few requests at once (GLM answers 429 with code 1302) gets them one after another instead of failing.
  // How many at once a server allowed before it said 1302 (too many at once), kept on this PC for a week, so after a
  // restart the app starts there instead of meeting the 429 again.
  const laneFile=path.join(directory,'.lanes.json');
  let learnedLanes;
  const learned=()=>{if(!learnedLanes){try{learnedLanes=JSON.parse(readFileSync(laneFile,'utf8'));}catch{learnedLanes={};}}return learnedLanes;};
  const rememberLane=(origin,limit)=>{
    learned()[origin]={limit,at:Date.now()};
    void mkdir(directory,{recursive:true,mode:0o700}).then(()=>writeFile(laneFile,JSON.stringify(learnedLanes),{mode:0o600})).catch(()=>{});
  };
  function lane(origin,max){
    let state=lanes.get(origin);
    if(!state){
      state={limit:max,max,active:0,waiting:[],spacing:0,lastStart:0,pause:0,streak:0,cut:0,ceiling:max,ceilingUntil:0,timer:null};
      const kept=learned()[origin];
      if(kept&&Date.now()-kept.at<7*24*3600_000){state.limit=state.ceiling=Math.max(1,Math.min(max,kept.limit));state.ceilingUntil=kept.at+7*24*3600_000;}
      lanes.set(origin,state);
    }
    if(state.max!==max){state.limit=Math.min(max,state.max===state.limit?max:state.limit);state.max=max;}
    return state;
  }
  function pump(state){
    clearTimeout(state.timer);
    state.timer=null;
    while(state.waiting.length&&state.active<state.limit){
      const now=Date.now(),at=Math.max(state.lastStart+state.spacing,state.pause);
      if(at>now){
        state.timer=setTimeout(()=>pump(state),at-now);
        for(const entry of state.waiting)entry.onWait?.(at);
        return;
      }
      const entry=state.waiting.shift();
      state.active++;
      state.lastStart=now;
      entry.start();
    }
  }
  function rateControls(settings,onWait){
    const origin=new URL(settings.baseUrl).origin;
    const state=lane(origin,Math.max(1,Math.min(16,Number(settings.maxConcurrentRequests)||defaults.maxConcurrentRequests)));
    return {
      acquire(signal,waiting){
        return new Promise((resolve,reject)=>{
          const abort=()=>{const index=state.waiting.indexOf(entry);if(index>=0)state.waiting.splice(index,1);pump(state);reject(signal.reason);};
          const entry={onWait:waiting,start(){
            signal?.removeEventListener('abort',abort);
            let done=false;
            resolve(()=>{if(done)return;done=true;state.active--;pump(state);});
          }};
          if(signal?.aborted){reject(signal.reason);return;}
          signal?.addEventListener('abort',abort,{once:true});
          state.waiting.push(entry);
          pump(state);
        });
      },
      onSuccess(pause){
        if(pause){state.pause=Math.max(state.pause,pause);return;}
        if(++state.streak<4)return;
        state.streak=0;
        if(state.limit<(Date.now()<state.ceilingUntil?state.ceiling:state.max))state.limit++;
        state.spacing=state.spacing>500?Math.floor(state.spacing/2):0;
        pump(state);
      },
      reserveAttempt(now){
        for(const [key,state] of origins){
          state.attempts=state.attempts.filter(time=>time>now-60000);
          if(!state.attempts.length&&state.retryAt<=now)origins.delete(key);
        }
        const state=origins.get(origin)??{attempts:[],retryAt:0};
        const oldest=state.attempts.at(-settings.maxRequestsPerMinute);
        const next=Math.max(state.retryAt,oldest===undefined?0:oldest+60000);
        if(next<=now)state.attempts.push(now);
        else onWait?.(next);
        origins.set(origin,state);
        return next;
      },
      onRateLimit(retryAt,limit={}){
        const window=origins.get(origin)??{attempts:[],retryAt:0};
        // A long pause (usage window) stops new requests; a short one (one 429) only holds this lane briefly.
        if(limit.kind==='usage')window.retryAt=Math.max(window.retryAt,retryAt);
        origins.set(origin,window);
        state.streak=0;
        // Several requests refused at once cut the limit (and widen the spacing) once. Too many at once (GLM 1302)
        // only lowers the limit, below the number that was running, and keeps it there for ten minutes; too often
        // also spaces the requests out.
        const now=Date.now();
        if(now-state.cut<2000)return;
        state.cut=now;
        if(limit.kind==='concurrency'){
          state.limit=Math.max(1,Math.min(state.limit-1,state.active));
          state.ceiling=state.limit;
          state.ceilingUntil=now+10*60_000;
          rememberLane(origin,state.limit);
        }else{
          state.limit=Math.max(1,Math.floor(state.limit/2));
          state.spacing=Math.min(15000,Math.max(1000,state.spacing*2));
          state.pause=Math.max(state.pause,Math.min(retryAt,now+state.spacing));
        }
      },
      onWait,
    };
  }
  async function connection(account){
    const saved=await read(account);
    if(!saved.baseUrl||!saved.model)return null;
    const {encryptedKey,temporaryKey,...profile}=saved;
    const settings={...defaults,...profile};
    let key=volatile.get(account)??'';
    if(encryptedKey){
      try{key=decrypt(encryptedKey);}
      catch{throw new Problem('CONSOLE_API_KEY_UNAVAILABLE',409);}
    }
    check(!(encryptedKey||temporaryKey)||key,'CONSOLE_API_KEY_UNAVAILABLE',409);
    const redact=text=>key&&typeof text==='string'?text.replaceAll(key,'[API key redacted]').slice(0,textLimit):text;
    const invoke=async (profile,{messages,signal,onText,onWait,cacheKey}={})=>{
      const result=await providerRequest(profile,key,{fetcher,messages,signal,cacheKey,...rateControls(profile,onWait),
        onText:onText?text=>onText(redact(text)):undefined});
      if(result.content)result.content=redact(result.content);
      return result;
    };
    const {model,timeoutSeconds,maxAttempts,retryDelaySeconds,quality,wire_api,reasoningEffort,fullAccess,maxOutputTokens}=settings;
    const engine=engineOf(settings.engine);
    return {
      descriptor:{model,timeoutSeconds,maxAttempts,retryDelaySeconds,quality},
      // Who does work tasks and how (kept out of descriptor, which goes to the server).
      workEngine:{engine,model,wire_api,reasoningEffort,fullAccess:fullAccess===true,maxOutputTokens:maxOutputTokens??32768},
      // The Codex engine's gateway: one request as Codex made it, sent to this server with this profile's key over the
      // app's own connection, so Codex never holds the key. Only the Responses and model-list routes are forwarded.
      // A model request (/responses) waits its turn in the server's lane with every other request of this app (other
      // Codex sessions, routing questions), and holds its slot until its answer has streamed to the end: a server that
      // allows few requests at once (GLM 1302) or per minute gets them in turn instead of refusing them. A 429 tells
      // the lane (fewer at once, spaced out, or paused until the time the server names).
      forward:async({route,method,headers,body,signal})=>{
        check(route==='/responses'||route==='/models','CONSOLE_INVALID_INPUT');
        const send=()=>fetcher(settings.baseUrl+route,{method,body,signal,redirect:'error',
          headers:{...headers,...(key?{Authorization:'Bearer '+key}:{})},
          ...(globalThis[Symbol.for('snc.modelDispatcher')]?{dispatcher:globalThis[Symbol.for('snc.modelDispatcher')]}:{})});
        if(route!=='/responses')return send();
        const controls=rateControls(settings);
        // At most maxRequestsPerMinute a minute (설정 › AI API 연동), as for the app's other model requests: waited
        // here rather than meeting the server's 429.
        for(;;){
          const now=Date.now(),next=controls.reserveAttempt(now);
          if(next<=now)break;
          await new Promise((resolve,reject)=>{
            const timer=setTimeout(resolve,next-now);
            signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason);},{once:true});
          });
        }
        const release=await controls.acquire(signal);
        let response;
        try{response=await send();}catch(error){release();throw error;}
        if(response.status===429){
          const text=await response.text().catch(()=>'');
          let parsed=null;try{parsed=JSON.parse(text);}catch{}
          const limit=rateLimitKind(parsed);
          const now=Date.now(),named=retryAfter(response.headers.get('retry-after'),now);
          // A used-up plan window or balance is not waited out (the gateway hands it back at once, marked).
          if(limit.kind!=='quota')controls.onRateLimit(limit.kind==='usage'?Math.max(named,now+longestRateWait):Math.max(named,now+2000),limit);
          release();
          const marked=new Headers(response.headers);
          marked.set('x-snc-rate-limit',limit.kind);
          return new Response(text,{status:429,headers:marked});
        }
        if(!response.ok||!response.body){release();return response;}
        // A server that says 200 and then refuses inside the stream (GLM: too many at once, too often): the 429 it is,
        // for the lane as well (fewer at once, spaced out) — not a success that lets more through.
        if(/event-stream/iu.test(response.headers.get('content-type')??'')){
          let looked;
          try{looked=await refusedInStream(response);}catch(error){release();throw error;}
          if(looked.busy){
            let parsed=null;try{parsed=JSON.parse(looked.text);}catch{}
            const limit=rateLimitKind(parsed?.error?parsed:{error:parsed??{message:looked.text}});
            if(limit.kind!=='quota')controls.onRateLimit(limit.kind==='usage'?Date.now()+longestRateWait:Date.now()+2000,limit);
            release();
            return new Response(looked.text,{status:429,headers:{'content-type':'application/json','x-snc-rate-limit':limit.kind}});
          }
          response=looked.response;
        }
        controls.onSuccess(rateHeaders(response.headers));
        let released=false;
        const done=()=>{if(!released){released=true;release();}};
        const reader=response.body.getReader();
        const stream=new ReadableStream({
          async pull(controller){
            try{const {value,done:end}=await reader.read();if(end){done();controller.close();}else controller.enqueue(value);}
            catch(error){done();controller.error(error);}
          },
          cancel(reason){done();return reader.cancel(reason).catch(()=>{});},
        });
        signal?.addEventListener('abort',done,{once:true});
        return new Response(stream,{status:response.status,statusText:response.statusText,headers:response.headers});
      },
      // Checks the connection (설정 › AI API 연동). Answers come from Codex only (work-agent.mjs), never from this module —
      // except the one routing question below.
      test:signal=>invoke(settings,{signal}),
      // 명령 프롬프트: which 업무·직원·프로젝트 a request belongs to, asked only when the SNC rules could not settle it. The
      // question comes from the SNC server (routeQuestion) and the answer goes back to it to be checked against its
      // catalog (routeAnswer). One short request, thinking off (a second, where a reasoning model thinks for 10–30);
      // a server whose chat endpoint refuses it is asked with the profile's own endpoint from then on.
      classify:async({messages,signal})=>{
        const server=settings.baseUrl+' '+settings.model;
        const asked={...settings,maxAttempts:1,timeoutSeconds:Math.min(10,settings.timeoutSeconds||10),
          maxOutputTokens:Math.min(1500,settings.maxOutputTokens||1500),...(reasoningEffort?{reasoningEffort:'low'}:{})};
        let result=routeServers.has(server)?null:await invoke({...asked,wire_api:'chat',thinking:false},{messages,signal}).catch(()=>null);
        if(!routeServers.has(server)&&/^PROVIDER_HTTP_(?:400|404|405|415|422|501)$/u.test(result?.error??''))routeServers.add(server);
        if(routeServers.has(server)&&!result?.content)result=await invoke(asked,{messages,signal}).catch(()=>null);
        return {content:result&&!result.error&&!result.incomplete&&result.content?visibleText(result.content).slice(0,8000):null};
      },
    };
  }
  return {
    async profile(account){return view(account,await read(account));},
    save(account,input){
      const next=queue.catch(()=>{}).then(()=>store(account,input));
      queue=next;
      return next;
    },
    async test(account,signal){
      const selected=await connection(account);
      check(selected,'CONSOLE_PROVIDER_REQUIRED',409);
      const result=await selected.test(signal);
      if(Array.isArray(result.models))queue=queue.catch(()=>{}).then(()=>update(account,{models:result.models}));
      await queue;
      return result;
    },
    // The models of the connected server, read again when asked (refresh) or when none were read yet.
    async models(account,{refresh=false}={}){
      const saved=await read(account);
      if(!saved.baseUrl)return {model:'',models:[]};
      if(refresh||!Array.isArray(saved.models)||!saved.models.length){
        const selected=await connection(account).catch(()=>null);
        const result=selected?await selected.test():{};
        if(Array.isArray(result.models)){
          queue=queue.catch(()=>{}).then(()=>update(account,{models:result.models}));
          await queue;
          return {model:saved.model,models:result.models};
        }
      }
      return {model:saved.model??'',models:Array.isArray(saved.models)?saved.models:[]};
    },
    // The model chosen in 명령 프롬프트: used from the next message on (chat, Codex through the app's API, agents).
    async select(account,model){
      check(validText(model,160),'CONSOLE_INVALID_PROFILE');
      const saved=await read(account);
      check(saved.baseUrl,'CONSOLE_PROVIDER_REQUIRED',409);
      queue=queue.catch(()=>{}).then(()=>update(account,{model:model.trim()}));
      await queue;
      return {model:model.trim(),models:Array.isArray(saved.models)?saved.models:[]};
    },
    connection,
  };
}
