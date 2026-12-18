// The AI API connection behaves like Codex's model providers: transient failures are retried with backoff,
// refused optional fields are dropped, context overflows are named, and <think> text never reaches the answer.
import assert from 'node:assert/strict';
import test from 'node:test';
import {backoffMs, providerRequest, visibleText} from '../model-provider.mjs';

const base = {baseUrl: 'http://127.0.0.1:9/v1', model: 'm', timeoutSeconds: 5, maxOutputTokens: 100, temperature: null,
  maxAttempts: 4, retryDelaySeconds: 1};
const messages = [{role: 'user', content: 'hi'}];
const chatReply = text => Response.json({choices: [{message: {content: text}, finish_reason: 'stop'}], usage: {total_tokens: 3}});
const random = () => 0;
const sse = events => new Response(new ReadableStream({async start(controller) {
  const encoder = new TextEncoder();
  for (const event of events) {
    // The break comes after the earlier events were read (an error discards what is still queued).
    if (event === 'BREAK') { await new Promise(resolve => setTimeout(resolve, 30)); controller.error(new TypeError('terminated')); return; }
    controller.enqueue(encoder.encode(`data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`));
  }
  controller.close();
}}), {headers: {'Content-Type': 'text/event-stream'}});

test('overloaded servers (5xx) and dropped connections are tried again; refused requests are not', async () => {
  let calls = 0;
  const flaky = async () => (++calls < 3 ? new Response('busy', {status: calls === 1 ? 503 : 502}) : chatReply('ok'));
  assert.equal((await providerRequest({...base, wire_api: 'chat'}, '', {messages, fetcher: flaky, random})).content, 'ok');
  assert.equal(calls, 3);
  calls = 0;
  const dropped = async () => {
    if (++calls === 1) throw Object.assign(new TypeError('fetch failed'), {cause: {code: 'ECONNRESET'}});
    return chatReply('again');
  };
  assert.equal((await providerRequest({...base, wire_api: 'chat'}, '', {messages, fetcher: dropped, random})).content, 'again');
  calls = 0;
  const refused = async () => { calls++; return new Response('{"error":{"message":"bad"}}', {status: 400}); };
  assert.equal((await providerRequest({...base, wire_api: 'chat'}, '', {messages, fetcher: refused, random})).error, 'PROVIDER_HTTP_400');
  assert.equal(calls, 1);
  // Out of attempts: the last failure is reported.
  calls = 0;
  const down = async () => { calls++; return new Response('down', {status: 500}); };
  assert.equal((await providerRequest({...base, wire_api: 'chat', maxAttempts: 2}, '', {messages, fetcher: down, random})).error, 'PROVIDER_HTTP_500');
  assert.equal(calls, 2);
  assert.ok(backoffMs(1, random) >= 800 && backoffMs(10, () => 1) <= 36000);
});

test('a context overflow is named, so the caller can shorten the conversation', async () => {
  const fetcher = async () => new Response(JSON.stringify({error: {code: 'context_length_exceeded',
    message: "This model's maximum context length is 8192 tokens."}}), {status: 400});
  assert.equal((await providerRequest({...base, wire_api: 'chat'}, '', {messages, fetcher})).error, 'PROVIDER_CONTEXT_LIMIT');
});

test('optional fields a server refuses are dropped and remembered; max_tokens becomes max_completion_tokens', async () => {
  const sent = [];
  const profile = {...base, baseUrl: 'http://127.0.0.1:9/strict', wire_api: 'chat', reasoningEffort: 'high', temperature: 0.2};
  const strict = async (url, options) => {
    const body = JSON.parse(options.body);
    sent.push(body);
    if ('reasoning_effort' in body) return new Response('{"error":{"message":"Unrecognized request argument supplied: reasoning_effort"}}', {status: 400});
    if ('max_tokens' in body) return new Response('{"error":{"message":"Unsupported parameter: \'max_tokens\' is not supported with this model. Use \'max_completion_tokens\' instead."}}', {status: 400});
    if ('temperature' in body) return new Response('{"error":{"message":"Unsupported value: \'temperature\' does not support 0.2 with this model."}}', {status: 400});
    return chatReply('fine');
  };
  assert.equal((await providerRequest(profile, '', {messages, fetcher: strict})).content, 'fine');
  const last = sent.at(-1);
  assert.equal(last.max_completion_tokens, 100);
  assert.ok(!('max_tokens' in last) && !('reasoning_effort' in last) && !('temperature' in last));
  sent.length = 0;
  assert.equal((await providerRequest(profile, '', {messages, fetcher: strict})).content, 'fine');
  assert.equal(sent.length, 1);
});

test('responses requests carry reasoning effort and a prompt cache key; chat streams ask for usage', async () => {
  let body;
  const capture = async (url, options) => { body = JSON.parse(options.body); return Response.json({output_text: 'ok', usage: {total_tokens: 2}}); };
  await providerRequest({...base, baseUrl: 'http://127.0.0.1:9/open', wire_api: 'responses', reasoningEffort: 'medium'}, '', {messages, fetcher: capture, cacheKey: 'run-1'});
  assert.deepEqual(body.reasoning, {effort: 'medium'});
  assert.equal(body.prompt_cache_key, 'run-1');
  const chat = async (url, options) => { body = JSON.parse(options.body); return sse([{choices: [{delta: {content: 'a'}, finish_reason: 'stop'}]}, {choices: [], usage: {total_tokens: 4}}, '[DONE]']); };
  const result = await providerRequest({...base, baseUrl: 'http://127.0.0.1:9/open', wire_api: 'chat'}, '', {messages, fetcher: chat, onText() {}});
  assert.deepEqual(body.stream_options, {include_usage: true});
  assert.deepEqual([result.content, result.usage.total_tokens], ['a', 4]);
});

test('a stream that breaks before any text is tried again; one that broke after text keeps what arrived', async () => {
  let calls = 0;
  const fetcher = async () => (++calls === 1 ? sse(['BREAK']) : sse([{type: 'response.output_text.delta', delta: 'done'}, {type: 'response.completed', response: {}}]));
  assert.equal((await providerRequest({...base, wire_api: 'responses'}, '', {messages, fetcher, onText() {}, random})).content, 'done');
  assert.equal(calls, 2);
  const partial = async () => sse([{type: 'response.output_text.delta', delta: 'half'}, 'BREAK']);
  const result = await providerRequest({...base, wire_api: 'responses'}, '', {messages, fetcher: partial, onText() {}, random});
  assert.deepEqual([result.error, result.content], ['PROVIDER_STREAM_INTERRUPTED', 'half']);
});

test('<think> text of reasoning models is left out of answers and of what is shown while streaming', async () => {
  assert.equal(visibleText('<think>plan\nsteps</think>\n\n답변'), '답변');
  assert.equal(visibleText('<think>still thinking'), '');
  assert.equal(visibleText('plain'), 'plain');
  const shown = [];
  const fetcher = async () => sse([{choices: [{delta: {content: '<think>hm'}}]}, {choices: [{delta: {content: '</think>안녕'}, finish_reason: 'stop'}]}, '[DONE]']);
  const result = await providerRequest({...base, wire_api: 'chat'}, '', {messages, fetcher, onText: text => shown.push(text)});
  assert.equal(result.content, '안녕');
  assert.ok(shown.every(text => !text.includes('think')));
  assert.equal((await providerRequest({...base, wire_api: 'chat'}, '', {messages, fetcher: async () => chatReply('<think>x</think>ok')})).content, 'ok');
});

test('a first attempt still thinking past thinkSeconds is asked again at once; the next may think as long as it needs', async () => {
  let calls = 0;
  // Thinking text arrives (<think>…) but no answer: the stream stays open until the request is cancelled.
  const thinkingStream = signal => new Response(new ReadableStream({start(controller) {
    const encoder = new TextEncoder();
    const send = () => controller.enqueue(encoder.encode(`data: ${JSON.stringify({choices: [{delta: {content: '<think>hmm '}}]})}\n\n`));
    send();
    const timer = setInterval(send, 50);
    signal.addEventListener('abort', () => { clearInterval(timer); controller.error(signal.reason); });
  }}), {headers: {'Content-Type': 'text/event-stream'}});
  const fetcher = async (url, {signal}) => ++calls === 1 ? thinkingStream(signal)
    : sse([{choices: [{delta: {content: '<think>short</think>답'}}]}, {choices: [{delta: {}, finish_reason: 'stop'}]}, '[DONE]']);
  const started = Date.now();
  const result = await providerRequest({...base, wire_api: 'chat', idleTimeout: true, thinkSeconds: 0.3, maxAttempts: 2}, '',
    {messages, fetcher, random, onText: () => {}});
  assert.equal(result.content, '답');
  assert.equal(calls, 2);
  assert.ok(Date.now() - started < 2000);
});
