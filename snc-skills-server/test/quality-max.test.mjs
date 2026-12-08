import { test } from "node:test";
import assert from "node:assert/strict";
import { qualityCallBudget, routeCriteria, runQualityPipeline, skillCriteria } from "../scripts/quality-harness.mjs";
import { codeBlocks, runChecks } from "../scripts/quality-checks.mjs";

const request = "로그인 잠금 정책을 표로 정리하고 검증 코드도 줘";
const base = [{ role: "system", content: "You are the SNC workspace assistant." }, { role: "user", content: request }];
const table = "| 항목 | 값 |\n|---|---|\n| 잠금 | 5회 실패 |";
const code = "```js\nexport function locked(count) {\n  return count >= 5;\n}\n```";

function scripted(byPhase) {
  const calls = [];
  const call = async (messages, { phase, stream }) => {
    calls.push({ phase, stream, messages });
    const next = byPhase[phase].shift();
    if (next === undefined) throw new Error("unexpected " + phase);
    return typeof next === "string" ? { content: next, usage: { total_tokens: 1 } } : next;
  };
  return { call, calls };
}

const checklist = '{"requirements":["잠금 정책을 표로 정리한다","검증 코드를 준다"]}';
const review = (...statuses) => JSON.stringify({ results: statuses.map((status, index) => ({ id: "R" + (index + 1), status, fix: status === "met" ? "" : "보완" })), issues: [] });

test("자동 검사는 실행 없이 코드·JSON·표·언어·미완성 표시를 판정한다", () => {
  const failed = (req, answer) => runChecks({ request: req, answer }).filter(item => !item.ok).map(item => item.id);
  assert.deepEqual(failed("코드", code), []);
  assert.deepEqual(failed("코드", "```js\nconst x = await load();\nexport default x;\n```"), []);
  assert.deepEqual(failed("코드", "```javascript\nfunction (){\n```"), ["javascript"]);
  assert.deepEqual(failed("JSON 줘", "```json\n{\"a\":1,}\n```"), ["json"]);
  assert.deepEqual(failed("결과를 JSON으로 줘", "a는 1입니다"), ["json-output"]);
  assert.deepEqual(failed("표로 정리", "| a | b |\n| 1 | 2 |"), ["table"]);
  assert.deepEqual(failed("표로 정리", table), []);
  // A database table is not a request for a Markdown table.
  assert.deepEqual(failed("orders 테이블에서 매출 SQL을 작성해줘", "SELECT 1;"), []);
  assert.deepEqual(failed("결과를 테이블로 정리해줘", "정리 결과"), ["table"]);
  assert.deepEqual(failed("설명해줘", "This answer is written fully in English although the request was Korean, which the user did not ask for."), ["language"]);
  assert.deepEqual(failed("영어로 설명해줘", "This answer is written fully in English because the request asked for English output, which is fine."), []);
  assert.deepEqual(failed("설명", "```js\nconst a = 1;"), ["fences"]);
  assert.deepEqual(failed("함수를 만들어줘", "```js\n" + [1, 2, 3].map(index => "export const message" + index + " = \"This English text inside code is not prose and must not count\";\n").join("") + "```"), []);
  assert.deepEqual(failed("설명", "TODO: 나중에 채움"), ["placeholder"]);
  assert.deepEqual(failed("TODO 목록 만들어줘", "TODO: 우유 사기"), []);
  assert.equal(codeBlocks("~~~python\nprint(1)\n~~~").blocks[0].language, "python");
});

test("선택한 스킬의 통과 기준이 체크리스트 항목이 되고 검토 대상이 된다", async () => {
  const criteria = skillCriteria([{ name: "원인 분석", content: "# 원인\n\n## 통과 기준\n\n- 재현 입력이 기록됐다\n- 상관과 원인이 분리됐다\n\n## 실패·재개\n\n- 무시" }, { name: "없음", content: "# x" }]);
  assert.deepEqual(criteria, [{ text: "재현 입력이 기록됐다", source: "원인 분석" }, { text: "상관과 원인이 분리됐다", source: "원인 분석" }]);
  const { call, calls } = scripted({
    ANALYZING_REQUIREMENTS: [checklist],
    DRAFTING: [table + "\n\n" + code],
    REVIEWING: [review("met", "met", "met", "met")],
  });
  const result = await runQualityPipeline({ messages: base, call, criteria });
  assert.equal(result.quality.status, "PASSED");
  assert.deepEqual(result.quality.requirements.map(item => item.kind), ["explicit", "explicit", "skill", "skill"]);
  assert.match(calls[1].messages[0].content, /R3\. 재현 입력이 기록됐다 \(pass criterion of skill 원인 분석; applies only when relevant\)/u);
  assert.ok(result.quality.checks.length >= 2 && result.quality.checks.every(item => item.ok));
});

test("답변에 없는 문구를 근거로 든 충족 판정은 부분 충족으로 낮춘다", async () => {
  const { call } = scripted({
    ANALYZING_REQUIREMENTS: [checklist],
    DRAFTING: [table + "\n\n" + code],
    REVIEWING: ['{"results":[{"id":"R1","status":"met","evidence":"| 잠금 | 5회 실패 |"},{"id":"R2","status":"met","evidence":"function verifyLock(user)"}],"issues":[]}',
      '{"results":[{"id":"R1","status":"met","evidence":"\\"5회 실패\\""},{"id":"R2","status":"met","evidence":"return count >= 5"}],"issues":[]}'],
    REVISING: [table + "\n\n검증 코드:\n\n" + code],
  });
  const result = await runQualityPipeline({ messages: base, call });
  assert.deepEqual(result.quality.rounds[0].review.results.map(item => item.status), ["met", "partial"]);
  assert.equal(result.quality.status, "PASSED");
});

test("자동 검사를 깨뜨리는 수정본은 모델 검토가 통과여도 거부한다", async () => {
  const { call } = scripted({
    ANALYZING_REQUIREMENTS: [checklist],
    DRAFTING: [table + "\n\n설명이 부족함\n\n" + code],
    REVIEWING: [review("met", "partial")],
    // Asked once more after the broken rewrite; broken again, the earlier answer stays.
    REVISING: [table + "\n\n자세한 설명을 추가한 수정본\n\n```js\nexport function locked(count) {\n  return count >= ;\n}\n```",
      table + "\n\n다시 쓴 수정본\n\n```js\nexport function locked(count) {\n  return count >= ;\n}\n```"],
  });
  const result = await runQualityPipeline({ messages: base, call });
  assert.equal(result.quality.rounds[0].revision, "REJECTED_REGRESSION");
  assert.match(result.content, /설명이 부족함/u);
  assert.equal(result.quality.status, "UNRESOLVED");
});

test("최고 품질 모드는 독립 초안 3개를 검토해 통합하고 통합본을 다시 검토한다", async () => {
  const { call, calls } = scripted({
    ANALYZING_REQUIREMENTS: [checklist],
    DRAFTING: ["표 없이 코드만\n\n" + code, table + "\n\n코드는 생략", { error: "PROVIDER_HTTP_500" }],
    REVIEWING: [review("missing", "met"), review("met", "missing"), review("met", "met")],
    REVISING: [table + "\n\n" + code],
  });
  const phases = [];
  const result = await runQualityPipeline({ messages: base, call, mode: "maximum", onPhase: phase => phases.push(phase) });
  assert.equal(result.quality.status, "PASSED");
  assert.equal(result.content, table + "\n\n" + code);
  assert.equal(result.quality.synthesis, "APPLIED");
  assert.equal(result.quality.candidates.length, 2);
  assert.deepEqual(phases, ["ANALYZING_REQUIREMENTS", "DRAFTING", "DRAFTING", "DRAFTING", "REVIEWING", "REVIEWING", "REVISING", "REVIEWING"]);
  // Only the first draft streams; the other drafts take a different angle.
  assert.deepEqual(calls.filter(item => item.phase === "DRAFTING").map(item => item.stream), [true, false, false]);
  assert.match(calls[2].messages[0].content, /edge cases/u);
  const synthesis = calls.find(item => item.phase === "REVISING").messages.at(-1).content;
  assert.match(synthesis, /Candidate 2:/u);
  assert.match(synthesis, /Automatic check: 표를 요청했지만/u);
  assert.ok(result.quality.calls <= qualityCallBudget("maximum"));
});

test("최고 품질 모드에서 이미 통과한 초안은 통합 없이 바로 끝낸다", async () => {
  const { call } = scripted({
    ANALYZING_REQUIREMENTS: [checklist],
    DRAFTING: ["코드만\n\n" + code, table + "\n\n" + code, table],
    REVIEWING: [review("missing", "met"), review("met", "met"), review("met", "missing")],
  });
  const result = await runQualityPipeline({ messages: base, call, mode: "maximum" });
  assert.equal(result.quality.status, "PASSED");
  assert.equal(result.content, table + "\n\n" + code);
  assert.equal(result.quality.synthesis, undefined);
  assert.deepEqual(result.quality.candidates.map(item => item.chosen), [false, true, false]);
  assert.equal(result.quality.calls, 7);
});

test("프로젝트 배정의 완료 기준과 업무 단계 검사가 실행 주장 없이 계획할 항목으로 체크리스트에 들어간다", async () => {
  const route = { assignments: [{ stageName: "요구·완료 조건", acceptance: "사실과 가정을 구분한다", employee: { name: "서윤" } }, { stageName: "구현", acceptance: "  " }] };
  const pipelines = [{ name: "개발 업무", stages: [{ name: "요구사항", contract: { checks: ["필수 요구마다 시험 방법이 있다", "필수 요구마다 시험 방법이 있다"] } }] }];
  const criteria = routeCriteria(route, pipelines);
  assert.deepEqual(criteria.map(item => item.text), ["요구·완료 조건 · 사실과 가정을 구분한다", "요구사항 · 필수 요구마다 시험 방법이 있다"]);
  const { call, calls } = scripted({ ANALYZING_REQUIREMENTS: [checklist], DRAFTING: [table + "\n\n" + code], REVIEWING: [review("met", "met", "met", "met")] });
  const result = await runQualityPipeline({ messages: base, call, criteria });
  assert.deepEqual(result.quality.requirements.slice(2).map(item => [item.kind, item.source]), [["assignment", "서윤"], ["assignment", "개발 업무"]]);
  assert.match(calls[1].messages[0].content, /R3\. 요구·완료 조건 · 사실과 가정을 구분한다 \(acceptance criterion of assigned work 서윤; applies only when relevant: .*never claim it was executed\)/u);
});

test("Python은 실행 없이 구문만, SQL과 기타 언어는 닫히지 않은 괄호·문자열을 검사한다", () => {
  const failed = answer => runChecks({ request: "코드", answer }).filter(item => !item.ok).map(item => item.id);
  assert.deepEqual(failed("```sql\nSELECT a FROM t WHERE (a = 'it''s'); -- (주석\n```"), []);
  assert.deepEqual(failed("```sql\nSELECT count(* FROM t;\n```"), ["sql"]);
  assert.deepEqual(failed("```rust\nfn f<'a>(x: &'a str) -> &'a str { x }\n```"), []);
  assert.deepEqual(failed("```css\n.a { background: url(http://x/y.png); }\n```"), []);
  assert.deepEqual(failed("```ts\nconst s = `v=${1}`;\nfunction f(): void {\n```"), ["brackets"]);
  const python = runChecks({ request: "코드", answer: "```python\ndef f(x)\n    return x\n```" }).find(item => item.id === "python");
  // Python may be missing on the machine; then the check is skipped rather than guessed.
  if (python) {
    assert.equal(python.ok, false);
    assert.deepEqual(failed("```python\nimport os\ndef f(x):\n    return os.path.join(x, 'a')\n```"), []);
  }
});

test("느린 모델은 검토 뒤 다시 쓰기가 시간 한도를 넘으면 검토한 답변을 전달한다", async () => {
  // A draft of 10 minutes: one more rewrite and review (about 20 minutes) would pass the 20-minute budget.
  let clock = 0;
  const slow = (minutes, value) => () => { clock += minutes * 60_000; return value; };
  const queue = { ANALYZING_REQUIREMENTS: [slow(0.5, checklist)], DRAFTING: [slow(10, table + "\n\n" + code)], REVIEWING: [slow(1, review("met", "partial"))] };
  const calls = [];
  const call = async (messages, { phase }) => { calls.push(phase); const next = queue[phase].shift(); return { content: next() }; };
  const result = await runQualityPipeline({ messages: base, call, mode: "enhanced", now: () => clock });
  assert.equal(result.quality.status, "TIME_LIMITED");
  assert.equal(result.quality.rounds[0].revision, "TIME_BUDGET");
  assert.deepEqual(calls, ["ANALYZING_REQUIREMENTS", "DRAFTING", "REVIEWING"]);
  // A fast model still gets its rewrite.
  clock = 0;
  const fast = { ANALYZING_REQUIREMENTS: [slow(0.1, checklist)], DRAFTING: [slow(0.5, table + "\n\n" + code)],
    REVIEWING: [slow(0.2, review("met", "partial")), slow(0.2, review("met", "met"))], REVISING: [slow(0.5, table + "\n\n" + code + "\n보완")] };
  const quick = await runQualityPipeline({ messages: base, mode: "enhanced", now: () => clock,
    call: async (messages, { phase }) => ({ content: fast[phase].shift()() }) });
  assert.equal(quick.quality.status, "PASSED");
});
