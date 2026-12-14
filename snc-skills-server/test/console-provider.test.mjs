import test from "node:test";
import assert from "node:assert/strict";
import {providerRequest} from "../scripts/local-provider.mjs";

test('Responses uses input_image for a current visual attachment and preserves text history', async () => {
  const settings = { baseUrl: 'https://example.invalid/v1', wire_api: 'responses', model: 'test',
    timeoutSeconds: 5, maxOutputTokens: 32, temperature: null };
  const url = 'data:image/png;base64,AA==';
  const messages = [{ role: 'user', content: 'Previous request' }, { role: 'assistant', content: 'Previous answer' },
    { role: 'user', content: [{ type: 'text', text: 'Inspect this image' }, { type: 'image_url', image_url: { url } }] }];
  let outgoing;
  const result = await providerRequest(settings, '', { messages, fetcher: async (endpoint, options) => {
    outgoing = { endpoint, payload: JSON.parse(options.body) };
    return Response.json({ output_text: 'Fixture response' });
  } });
  assert.equal(result.content, 'Fixture response');
  assert.equal(outgoing.endpoint, 'https://example.invalid/v1/responses');
  assert.deepEqual(outgoing.payload.input[0], messages[0]);
  assert.equal(outgoing.payload.input[1].content[0].type, 'output_text');
  assert.deepEqual(outgoing.payload.input[2].content, [{ type: 'input_text', text: 'Inspect this image' },
    { type: 'input_image', image_url: url, detail: 'auto' }]);
});

test("a long provider cooldown, exhausted quota and uncertain delivery never resend automatically", async () => {
  const settings = { baseUrl: "https://example.invalid/v1", protocol: "chat", model: "test",
    timeoutSeconds: 5, maxOutputTokens: 32, temperature: null, maxAttempts: 3, retryDelaySeconds: 1 };
  const messages = [{ role: "user", content: "test" }];
  for (const [response, error] of [
    [() => new Response("{}", { status: 429, headers: { "Retry-After": "20" } }), "PROVIDER_HTTP_429"],
    [() => new Response('{"error":{"code":"insufficient_quota"}}', { status: 429 }), "PROVIDER_QUOTA_EXHAUSTED"],
    [() => { throw new TypeError("connection dropped"); }, "PROVIDER_CONNECTION_OR_RESPONSE_ERROR"],
    [() => { throw new TypeError("fetch failed", { cause: { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" } }); },
      "PROVIDER_TLS_CERTIFICATE_ERROR"],
  ]) {
    let count = 0;
    const result = await providerRequest(settings, "", { messages, fetcher: async () => {
      count++;
      return response();
    } });
    assert.equal(result.error, error);
    assert.equal(count, 1);
  }
});

test("ten attempts can each wait two minutes even when a single request times out sooner", { timeout: 5000 }, async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date("2026-01-01T00:00:00Z") });
  const settings = { baseUrl: "https://example.invalid/v1", protocol: "chat", model: "test",
    timeoutSeconds: 90, maxOutputTokens: 32, temperature: null, maxAttempts: 10, retryDelaySeconds: 120 };
  const sent = [];
  let nextWait;
  const waiting = () => new Promise(resolve => { nextWait = resolve; });
  let wait = waiting();
  const job = providerRequest(settings, "", {
    messages: [{ role: "user", content: "test" }],
    fetcher: async () => { sent.push(Date.now()); return new Response("{}", { status: 429 }); },
    onWait: at => nextWait(at),
  });
  for (let index = 0; index < 9; index++) {
    assert.equal((await wait) - sent[index], 120000);
    wait = waiting();
    t.mock.timers.tick(120000);
  }
  assert.equal((await job).error, "PROVIDER_HTTP_429");
  assert.equal(sent.length, 10);
  assert.ok(sent.slice(1).every((time, index) => time - sent[index] === 120000));
});

test("a streamed answer that keeps arriving is not cut at the timeout; a silent one is", { timeout: 60000 }, async () => {
  const settings = { baseUrl: "http://127.0.0.1:9/v1", model: "m", wire_api: "responses", timeoutSeconds: 2, maxOutputTokens: 100,
    temperature: null, maxAttempts: 4, retryDelaySeconds: 1 };
  const stream = (pause, lead = 600) => async (endpoint, options) => new Response(new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      // 6 deltas 0.6 s apart (3.6 s: past the 2 s timeout, inside the 4 × 2 + 3 s budget), or a long silence.
      for (let index = 0; index < 6; index++) {
        await new Promise(resolve => setTimeout(resolve, index === 0 ? lead : index === 3 ? pause : 600));
        if (options.signal?.aborted) { controller.error(options.signal.reason); return; }
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "response.output_text.delta", delta: String(index) })}\n\n`));
      }
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "response.completed", response: {} })}\n\n`));
      controller.close();
    },
  }), { headers: { "Content-Type": "text/event-stream" } });
  const messages = [{ role: "user", content: "hi" }];
  assert.equal((await providerRequest(settings, "", { messages, fetcher: stream(600), onText() {} })).content, "012345");
  // A reasoning model may think in silence before the first text.
  assert.equal((await providerRequest(settings, "", { messages, fetcher: stream(600, 3000), onText() {} })).content, "012345");
  assert.equal((await providerRequest(settings, "", { messages, fetcher: stream(3000), onText() {} })).error, "PROVIDER_TIMEOUT");
});

test("model calls use the model connection pool (no 5-minute header limit) when the app set one", async () => {
  const pool = { name: "model pool" };
  globalThis[Symbol.for("snc.modelDispatcher")] = pool;
  try {
    let used;
    const settings = { baseUrl: "http://127.0.0.1:9/v1", model: "m", wire_api: "chat", timeoutSeconds: 5, maxOutputTokens: 10, temperature: null };
    await providerRequest(settings, "", { messages: [{ role: "user", content: "hi" }], fetcher: async (url, options) => {
      used = options.dispatcher;
      return Response.json({ choices: [{ message: { content: "ok" } }] });
    } });
    assert.equal(used, pool);
  } finally { delete globalThis[Symbol.for("snc.modelDispatcher")]; }
});
