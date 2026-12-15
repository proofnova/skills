import { test } from "node:test";
import assert from "node:assert/strict";
import { fallbackRequirements, findsPlaceholder, parseJsonObject, qualityCallBudget, qualityFooter, runQualityPipeline } from "../scripts/quality-harness.mjs";

const request = "로그인 API를 설계해줘.\n- 실패 5회면 계정을 잠근다\n- 응답은 표로 정리";
const base = [{ role: "system", content: "You are the SNC workspace assistant." }, { role: "user", content: request }];

// Scripted weak model: answers by phase from a queue and records each call.
function scripted(byPhase) {
  const calls = [];
  const call = async (messages, { phase, stream }) => {
    calls.push({ phase, stream, messages });
    const next = byPhase[phase].shift();
    if (!next) throw new Error("unexpected " + phase);
    return typeof next === "string" ? { content: next, usage: { total_tokens: 10 } } : next;
  };
  return { call, calls };
}

test("약한 모델이 JSON을 못 만들어도 규칙 체크리스트로 진행하고 검토 누락을 전체 재작성으로 고친다", async () => {
  const { call, calls } = scripted({
    ANALYZING_REQUIREMENTS: ["요구사항은 로그인 설계입니다.", "여전히 JSON 아님"],
    DRAFTING: ["초안: 로그인 API 설계"],
    REVIEWING: [
      '검토 결과입니다 ```json\n{"results":[{"id":"R1","status":"met"},{"id":"R2","status":"missing","fix":"잠금 규칙 추가"},{"id":"R3","status":"partial","fix":"표 형식",},],"issues":[]}\n```',
      '{"results":[{"id":"R1","status":"met"},{"id":"R2","status":"met"},{"id":"R3","status":"met"}],"issues":[]}',
    ],
    REVISING: ["| 항목 | 내용 |\n|---|---|\n| 로그인 | POST /login |\n| 잠금 | 실패 5회면 계정 잠금 |"],
  });
  const phases = [];
  const result = await runQualityPipeline({ messages: base, call, onPhase: phase => phases.push(phase) });
  assert.equal(result.quality.status, "PASSED");
  assert.equal(result.quality.requirementSource, "FALLBACK");
  assert.deepEqual(result.quality.requirements.map(item => item.text), ["로그인 API를 설계해줘.", "실패 5회면 계정을 잠근다", "응답은 표로 정리"]);
  assert.match(result.content, /실패 5회면 계정 잠금/u);
  assert.ok(!result.content.includes("요구사항 자체 점검"));
  assert.match(qualityFooter(result.quality), /요구사항 자체 점검 3\/3 충족 · 모델 자체 검토이며 실행 검증이 아닙니다/u);
  assert.equal(result.usage.total_tokens, 60);
  assert.deepEqual(phases, ["ANALYZING_REQUIREMENTS", "ANALYZING_REQUIREMENTS", "DRAFTING", "REVIEWING", "REVISING", "REVIEWING"]);
  // The draft and the rewrite carry the checklist; only they stream to the user.
  const draft = calls.find(item => item.phase === "DRAFTING");
  assert.match(draft.messages[0].content, /R2\. 실패 5회면 계정을 잠근다/u);
  assert.deepEqual(calls.filter(item => item.stream).map(item => item.phase), ["DRAFTING", "REVISING"]);
  assert.match(calls.at(-2).messages.at(-1).content, /R2 \(missing\).*잠금 규칙 추가/u);
  assert.ok(result.quality.calls <= qualityCallBudget("enhanced"));
});

test("모델 체크리스트를 쓰고 축약된 수정본은 거부해 이전 전체 답을 유지한다", async () => {
  const draft = "전체 코드\n" + "const a = 1;\n".repeat(30);
  const { call } = scripted({
    ANALYZING_REQUIREMENTS: ['{"deliverable":"코드","requirements":[{"id":"x","text":"전체 코드를 준다","kind":"explicit"},"테스트 포함"],"unknowns":["런타임 버전"]}'],
    DRAFTING: [draft],
    REVIEWING: ['{"results":[{"id":"R1","status":"met"},{"id":"R2","status":"missing","fix":"테스트 추가"}],"issues":[]}'],
    // The abbreviated rewrite is asked for once more with the reason; abbreviated again, the full draft stays.
    REVISING: ["테스트 추가\n// ... existing code\n나머지 코드는 동일", "테스트 추가\n(생략)"],
  });
  const result = await runQualityPipeline({ messages: base, call });
  assert.equal(result.quality.requirementSource, "MODEL");
  assert.deepEqual(result.quality.unknowns, ["런타임 버전"]);
  assert.equal(result.quality.status, "UNRESOLVED");
  assert.equal(result.quality.rounds[0].revision, "REJECTED_PLACEHOLDER");
  assert.equal(result.content, draft);
  assert.match(qualityFooter(result.quality), /R2 누락 · 테스트 포함/u);
});

test("출력 한도에서 잘린 답은 이어 쓰기로 완성하고 기본 모드는 한 번만 호출한다", async () => {
  const { call, calls } = scripted({ DRAFTING: [{ content: "앞부분 ", incomplete: true }, { content: "뒷부분" }] });
  const result = await runQualityPipeline({ messages: base, call, mode: "standard" });
  assert.equal(result.content, "앞부분 뒷부분");
  assert.equal(result.incomplete, false);
  assert.equal(result.quality.status, "SINGLE_PASS");
  assert.equal(calls.length, 2);
  assert.match(calls[1].messages.at(-1).content, /Continue exactly where it stopped/u);
});

test("검토 실패·취소·초안 오류는 받은 답과 상태를 그대로 보존한다", async () => {
  // Without a review the failed table check alone still asks for one rewrite.
  let run = scripted({ ANALYZING_REQUIREMENTS: [{ error: "PROVIDER_HTTP_500" }], DRAFTING: ["답"], REVIEWING: [{ error: "PROVIDER_HTTP_500" }], REVISING: [{ error: "PROVIDER_HTTP_500" }] });
  let result = await runQualityPipeline({ messages: base, call: run.call });
  assert.equal(result.quality.status, "REVIEW_UNAVAILABLE");
  assert.equal(result.content, "답");
  assert.deepEqual(result.quality.rounds[0].checks.map(item => item.id), ["table"]);
  assert.equal(result.quality.rounds[0].revision, "FAILED");
  assert.match(qualityFooter(result.quality), /요구사항 체크리스트 \(자체 검토 미완료\)/u);

  run = scripted({ ANALYZING_REQUIREMENTS: ['{"requirements":["a"]}'], DRAFTING: [{ error: "PROVIDER_CANCELLED", content: "부분" }] });
  result = await runQualityPipeline({ messages: base, call: run.call });
  assert.equal(result.error, "PROVIDER_CANCELLED");
  assert.equal(result.quality.status, "CANCELLED");

  run = scripted({ ANALYZING_REQUIREMENTS: ['{"requirements":["a"]}'], DRAFTING: [{ error: "PROVIDER_TIMEOUT" }] });
  result = await runQualityPipeline({ messages: base, call: run.call });
  assert.equal(result.error, "PROVIDER_TIMEOUT");
  assert.equal(result.content, undefined);
});

test("JSON 추출·규칙 체크리스트·축약 감지는 약한 모델의 흔한 출력을 다룬다", () => {
  assert.deepEqual(parseJsonObject('설명 {"a":{"b":"}"},} 끝'), { a: { b: "}" } });
  assert.equal(parseJsonObject("JSON 없음"), null);
  assert.deepEqual(fallbackRequirements("").map(item => item.text), ["사용자 요청에 답한다"]);
  assert.equal(fallbackRequirements("1. 첫째\n2) 둘째").length, 2);
  assert.ok(findsPlaceholder("// ... existing code"));
  assert.ok(findsPlaceholder("나머지 내용은 동일"));
  assert.ok(!findsPlaceholder("배열을 ...spread로 펼친다"));
});

test("요청과 관계없는 업무 단계 기준은 '해당 없음'으로 통과하고 사용자 요구는 해당 없음이 될 수 없다", async () => {
  const criteria = [{ text: "인수 정리 · Nexus 사용 시 아티팩트 버전·출처·무결성을 대조한다", source: "개발 업무", kind: "assignment" }];
  const { call, calls } = scripted({
    ANALYZING_REQUIREMENTS: ['{"deliverable":"요구사항 문서","requirements":[{"text":"푸시 알림 요구사항을 정리한다","kind":"explicit"}],"unknowns":[]}'],
    DRAFTING: ["# 푸시 알림 요구사항\n- 수신 동의"],
    REVIEWING: ['{"results":[{"id":"R1","status":"met","evidence":"푸시 알림 요구사항"},{"id":"R2","status":"na"}],"issues":[]}'],
  });
  const push = [base[0], { role: "user", content: "모바일 앱 푸시 알림 기능 요구사항을 정리해줘" }];
  const result = await runQualityPipeline({ messages: push, call, criteria });
  assert.equal(result.quality.status, "PASSED");
  assert.ok(!result.content.includes("Nexus"));
  assert.match(qualityFooter(result.quality), /2\/2 충족[\s\S]*R2 해당 없음 · 인수 정리 · Nexus/u);
  // The draft is told to leave out what the request does not involve; the reviewer sees which items are conditional.
  const draft = calls.find(item => item.phase === "DRAFTING");
  assert.match(draft.messages[0].content, /R2\. 인수 정리 · Nexus[^\n]*applies only when relevant/u);
  assert.match(draft.messages[0].content, /Leave out stages, tools and systems the request does not involve/u);
  const reviewed = JSON.parse(calls.find(item => item.phase === "REVIEWING").messages[1].content);
  assert.match(reviewed.checklist[1].text, /\(applies only when relevant\)$/u);
  assert.doesNotMatch(reviewed.checklist[0].text, /applies only when relevant/u);

  const strict = scripted({
    ANALYZING_REQUIREMENTS: ['{"requirements":[{"text":"푸시 알림 요구사항을 정리한다"}]}'],
    DRAFTING: ["초안"], REVIEWING: Array(5).fill('{"results":[{"id":"R1","status":"na"}],"issues":[]}'),
    REVISING: ["수정본", "수정본 2", "수정본 3", "수정본 4"],
  });
  const own = await runQualityPipeline({ messages: push, call: strict.call });
  assert.equal(own.quality.rounds[0].review.results[0].status, "missing");
  assert.notEqual(own.quality.status, "PASSED");
});

test('simple requests take the fast pass; work requests and /꼼꼼히 keep the full loop', async () => {
  const { requestSpeed } = await import('../scripts/quality-harness.mjs');
  for (const text of ['이 업무 단계 알려줘', '담당 직원이 누구야?', '프로젝트 진행 상황 요약해줘', 'what is this project?'])
    assert.equal(requestSpeed(text).quick, true, text);
  for (const text of ['결제 취소 기능의 테스트 시나리오를 설계해줘', 'API 코드 만들어줘', '배포 체크리스트 표로 정리해줘', 'x'.repeat(121), '두 줄\n요청'])
    assert.equal(requestSpeed(text).quick, false, text);
  assert.deepEqual(requestSpeed('/빠르게 결제 취소 시나리오 설계해줘'), { quick: true, prompt: '결제 취소 시나리오 설계해줘' });
  assert.deepEqual(requestSpeed('/꼼꼼히 담당자 알려줘'), { quick: false, prompt: '담당자 알려줘' });
});

test("요청 한도(429)를 받으면 더 호출하지 않고 받은 답으로 끝낸다", async () => {
  // A review refused by the rate limit: the draft goes out, no rewrite is asked for.
  let run = scripted({ ANALYZING_REQUIREMENTS: ['{"requirements":["a"]}'], DRAFTING: ["답"], REVIEWING: [{ error: "PROVIDER_HTTP_429" }] });
  let result = await runQualityPipeline({ messages: base, call: run.call });
  assert.equal(result.quality.status, "RATE_LIMITED");
  assert.equal(result.content, "답");
  assert.deepEqual(run.calls.map(item => item.phase), ["ANALYZING_REQUIREMENTS", "DRAFTING", "REVIEWING"]);
  // Refused before the checklist: one plain answer with the original messages.
  run = scripted({ ANALYZING_REQUIREMENTS: [{ error: "PROVIDER_REQUEST_LIMIT" }], DRAFTING: ["바로 답"] });
  result = await runQualityPipeline({ messages: base, call: run.call });
  assert.equal(result.quality.status, "RATE_LIMITED");
  assert.equal(result.content, "바로 답");
  assert.deepEqual(run.calls[1].messages, base);
  // A used-up plan: nothing more is asked.
  run = scripted({ ANALYZING_REQUIREMENTS: [{ error: "PROVIDER_USAGE_LIMIT" }] });
  result = await runQualityPipeline({ messages: base, call: run.call });
  assert.equal(result.error, "PROVIDER_USAGE_LIMIT");
  assert.equal(run.calls.length, 1);
  // A rewrite refused: the reviewed answer stays.
  run = scripted({ ANALYZING_REQUIREMENTS: ['{"requirements":["a"]}'], DRAFTING: ["초안"],
    REVIEWING: ['{"results":[{"id":"R1","status":"missing","fix":"a 추가"}],"issues":[]}'], REVISING: [{ error: "PROVIDER_HTTP_429" }] });
  result = await runQualityPipeline({ messages: base, call: run.call });
  assert.equal(result.quality.status, "RATE_LIMITED");
  assert.equal(result.content, "초안");
  assert.equal(result.quality.rounds[0].revision, "RATE_LIMITED");
  // Maximum: a draft refused stops drafting; the candidates already written are not reviewed further.
  run = scripted({ ANALYZING_REQUIREMENTS: ['{"requirements":["a"]}'], DRAFTING: ["후보 1", { error: "PROVIDER_HTTP_429" }] });
  result = await runQualityPipeline({ messages: base, call: run.call, mode: "maximum" });
  assert.equal(result.quality.status, "RATE_LIMITED");
  assert.equal(result.content, "후보 1");
  assert.equal(run.calls.length, 3);
});
