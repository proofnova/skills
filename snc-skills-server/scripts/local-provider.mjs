import { spawn } from "node:child_process";
import timers from "node:timers/promises";
import path from "node:path";
import * as tls from 'node:tls';
import { ConsoleProblem as Problem } from "./console-operations.mjs";

// Honor the OS trust store as well as Node's roots; validation stays enabled. Like curl, a server certificate
// added to the store directly (an in-house model server whose CA is not installed) is accepted too.
export const systemTrustEnabled=(()=>{
  if(typeof tls.getCACertificates!=='function'||typeof tls.setDefaultCACertificates!=='function')return false;
  const ca=[...new Set([...tls.getCACertificates('default'),...tls.getCACertificates('system')])];
  tls.setDefaultCACertificates(ca);
  // fetch() keeps its own connection pool; it gets the same roots once it exists.
  const dispatcher=Symbol.for('undici.globalDispatcher.1');
  // Model calls get their own pool without undici's 5-minute header/body limits (a model may queue or reason for
  // longer before it answers); providerRequest times them out by silence and an overall budget itself.
  // Behind a company proxy (NODE_USE_ENV_PROXY) the pool is a proxy agent: the server's TLS settings are its
  // requestTls and the proxy's its proxyTls; connect covers direct connections.
  const trust={ca,allowPartialTrustChain:true},trusted={connect:trust,requestTls:trust,proxyTls:trust};
  const install=()=>{const Agent=globalThis[dispatcher]?.constructor;if(typeof Agent==='function'){
    globalThis[dispatcher]=new Agent(trusted);
    globalThis[Symbol.for('snc.modelDispatcher')]=new Agent({...trusted,headersTimeout:0,bodyTimeout:0});
  }};
  if(globalThis[dispatcher])install();
  else void fetch('http://127.0.0.1:9/',{signal:AbortSignal.timeout(300)}).catch(()=>{}).finally(install);
  return true;
})();

const certificateErrors = new Set([
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN", "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID", "ERR_TLS_CERT_ALTNAME_INVALID", "CERT_REVOKED",
]);

export function check(ok, code = "CONSOLE_INVALID_INPUT", status = 400) {
  if (!ok) throw new Problem(code, status);
}

export function providerUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Problem("CONSOLE_INVALID_URL"); }
  // Plain HTTP is allowed for any host, such as an in-house model server (http://common.llm.snc.com/v1).
  // The API key then travels unencrypted, so it belongs only on a trusted network.
  check(!url.username && !url.password && !url.search && !url.hash && url.hostname &&
    (url.protocol === "https:" || url.protocol === "http:"),
  "CONSOLE_INVALID_URL");
  return url.href.replace(/\/+$/u, "");
}

// Windows CurrentUser DPAPI. The key travels to PowerShell over stdin only.
export function createLocalVault() {
  const volatile = new Map();
  if (process.platform !== "win32") return {
    persistent: false,
    has: ref => volatile.has(ref),
    async seal(key) { const ref = globalThis.crypto.randomUUID(); volatile.clear(); volatile.set(ref, key); return ref; },
    async open(ref) { return volatile.get(ref) ?? ""; },
    clear() { volatile.clear(); },
  };
  async function protect(value, operation) {
    const encrypt = operation === "Protect";
    const input = encrypt ? Buffer.from(value, "utf8").toString("base64") : value;
    const command = "Add-Type -AssemblyName System.Security; " +
      "$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd()); " +
      "$result=[Security.Cryptography.ProtectedData]::" + operation +
      "($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Convert]::ToBase64String($result)";
    const executable = path.join(process.env.SystemRoot || "C:/Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    return new Promise((resolve, reject) => {
      const fail = () => reject(new Problem("CONSOLE_VAULT_UNAVAILABLE", 503));
      const child = spawn(executable, ["-NoProfile", "-NonInteractive", "-Command", command], {
        windowsHide: true, stdio: ["pipe", "pipe", "ignore"],
        signal: AbortSignal.timeout(10000),
      });
      let output = "";
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", chunk => { output += chunk; });
      child.on("error", fail);
      child.stdin.on("error", fail);
      child.on("close", code => {
        const encoded = output.trim();
        if (code !== 0 || !/^[A-Za-z0-9+/=]+$/u.test(encoded)) return fail();
        resolve(encrypt ? encoded : Buffer.from(encoded, "base64").toString("utf8"));
      });
      child.stdin.end(input);
    });
  }
  return { persistent: true, seal: key => protect(key, "Protect"), open: ref => protect(ref, "Unprotect"), clear() {} };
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

const textLimit = 64000;
const outputText = value => value?.output_text ?? value?.output?.filter(item => item.type === "message").flatMap(item =>
  (item.content ?? []).filter(part => part.type === "output_text").map(part => part.text)).join("\n");
const tokenUsage = value => Object.fromEntries(Object.entries(value ?? {}).filter(([name, amount]) =>
  ["prompt_tokens", "completion_tokens", "input_tokens", "output_tokens", "total_tokens"].includes(name) &&
  Number.isSafeInteger(amount) && amount >= 0));

async function readProviderStream(response, wireApi, onText, onChunk) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "", data = [], eventName = "", content = "", usage = {}, bytes = 0;
  let finished = false, incomplete = false, error;
  function append(delta) {
    if (typeof delta !== "string" || !delta) return;
    if (content.length + delta.length > textLimit) incomplete = true;
    const next = (content + delta).slice(0, textLimit);
    if (next !== content) { content = next; onText?.(content); }
  }
  function dispatch() {
    const payload = data.join("\n"), name = eventName;
    data = [];
    eventName = "";
    if (!payload) return;
    if (payload === "[DONE]") { if (wireApi === "chat") finished = true; return; }
    const value = JSON.parse(payload);
    const type = value.type ?? name;
    if (value.error || ["error", "response.failed"].includes(type)) { error = "PROVIDER_STREAM_ERROR"; return; }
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
  }
  if (!error) consume(decoder.decode() + "\n\n");
  if (error || !finished) return { error: error ?? "PROVIDER_STREAM_INTERRUPTED", content };
  if (!content.trim()) return { error: "PROVIDER_EMPTY_OUTPUT" };
  return { content, usage, incomplete };
}

export function providerJobTimeoutMs(profile, maxAttempts = profile.maxAttempts ?? 1) {
  return (maxAttempts * profile.timeoutSeconds + (maxAttempts - 1) * (profile.retryDelaySeconds ?? 5)) * 1000;
}

export async function providerRequest(profile, key, {
  messages, signal, fetcher = fetch, reserveAttempt, onRateLimit, onWait, onText,onDispatch,onResponse,
} = {}) {
  const wireApi = profile.wire_api ?? profile.protocol;
  const endpoint = !messages ? "/models" : wireApi === "responses" ? "/responses" : "/chat/completions";
  const payload = !messages ? undefined : wireApi === "responses"
    ? { model: profile.model, input: messages.map(message => message.role === "assistant"
        ? { type: "message", role: "assistant", content: [{ type: "output_text", text: message.content, annotations: [] }] }
        : Array.isArray(message.content) ? { ...message, content: message.content.map(part => part.type === 'image_url'
          ? { type: 'input_image', image_url: part.image_url.url, detail: 'auto' }
          : { type: 'input_text', text: part.text }) } : message), max_output_tokens: profile.maxOutputTokens, store: false }
    : { model: profile.model, messages, max_tokens: profile.maxOutputTokens, stream: Boolean(onText) };
  if (messages && onText && wireApi === "responses") payload.stream = true;
  if (payload && profile.temperature !== null) payload.temperature = profile.temperature;
  const maxAttempts = messages ? profile.maxAttempts ?? 1 : 1;
  const jobTimeoutMs = providerJobTimeoutMs(profile, maxAttempts);
  const timeout = AbortSignal.timeout(jobTimeoutMs);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const deadline = Date.now() + jobTimeoutMs;
  let attempts = 0;
  let lastRateLimit = null;
  let attemptTimeout;
  let streamedText = "";
  try {
    while (attempts < maxAttempts) {
      requestSignal.throwIfAborted();
      const now = Date.now();
      const next = reserveAttempt?.(now);
      if (next > now) {
        if (!lastRateLimit || next >= deadline) return { error: "PROVIDER_REQUEST_LIMIT", retryAt: next };
        onWait?.(next);
        await timers.setTimeout(next - now, undefined, { signal: requestSignal });
        continue;
      }
      lastRateLimit = null;
      attempts++;
      // A streamed answer times out after timeoutSeconds of silence, not of writing: the timer restarts whenever
      // data arrives, within the overall budget (attempts × timeout).
      const idle = Boolean(messages && onText);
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
      if (idle) arm();
      attemptTimeout = idle ? attemptController.signal : AbortSignal.timeout(profile.timeoutSeconds * 1000);
      onDispatch?.({endpoint,payload,attempt:attempts});
      const response = await fetcher(profile.baseUrl + endpoint, {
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
      onResponse?.({status:response.status,attempt:attempts});
      if (messages && response.status === 429) {
        const now = Date.now();
        const retryAt = Math.max(now + (profile.retryDelaySeconds ?? 5) * 1000,
          retryAfter(response.headers.get("retry-after"), now));
        lastRateLimit = { error: "PROVIDER_HTTP_429", retryAt };
        onRateLimit?.(retryAt);
        const body = await readProviderJson(response, 8192).catch(() => null);
        attemptTimeout = undefined;
        if (["insufficient_quota", "billing_hard_limit_reached"].includes(body?.error?.code)) {
          return { error: "PROVIDER_QUOTA_EXHAUSTED" };
        }
        if (attempts >= maxAttempts || retryAt >= deadline) return lastRateLimit;
        onWait?.(retryAt);
        await timers.setTimeout(Math.max(0, retryAt - Date.now()), undefined, { signal: requestSignal });
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        return { error: "PROVIDER_HTTP_" + response.status };
      }
      if (messages && /^text\/event-stream\b/iu.test(response.headers.get("content-type") ?? "")) {
        try {
          return await readProviderStream(response, wireApi, text => {
            streamedText = text;
            begun = true;
            onText?.(text);
          }, idle ? arm : undefined);
        } finally { clearTimeout(attemptTimer); }
      }
      const value = await readProviderJson(response, 2 * 1024 * 1024);
      if (!value) return { error: "PROVIDER_RESPONSE_LIMIT" };
      if (!messages) return Array.isArray(value.data)
        ? { status: "CONNECTED", modelListed: value.data.some(item => item?.id === profile.model) }
        : { error: "PROVIDER_INVALID_MODELS" };
      const content = wireApi === "responses" ? outputText(value) : value.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) return { error: "PROVIDER_EMPTY_OUTPUT" };
      const incomplete = value.status === "incomplete" || value.choices?.[0]?.finish_reason === "length" || content.length > textLimit;
      return { content: content.slice(0, textLimit), usage: tokenUsage(value.usage), incomplete };
    }
  } catch (error) {
    const partial = streamedText ? { content: streamedText } : {};
    if (signal?.aborted) return { error: "PROVIDER_CANCELLED", ...partial };
    if (timeout.aborted || attemptTimeout?.aborted) return lastRateLimit ?? { error: "PROVIDER_TIMEOUT", ...partial };
    if (streamedText) return { error: "PROVIDER_STREAM_INTERRUPTED", ...partial };
    if (certificateErrors.has(error?.cause?.code ?? error?.code)) return { error: "PROVIDER_TLS_CERTIFICATE_ERROR" };
    return { error: "PROVIDER_CONNECTION_OR_RESPONSE_ERROR" };
  }
}
