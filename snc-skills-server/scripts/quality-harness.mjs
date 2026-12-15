// Multi-pass answer harness: requirements -> draft -> self-review -> full revision.
// It lets a weaker model reach a steadier result by turning one guess into a checked loop.
// Model self-review is a judgement, never execution evidence; deterministic checks
// (quality-checks.mjs) add real evidence and can veto a rewrite that breaks them.
// "maximum" writes several independent drafts, reviews each and merges the best parts first.
import { runChecks } from "./quality-checks.mjs";

export const qualityModes = ["maximum", "enhanced", "standard"];

// Simple requests (a short question about the target, a quick lookup or a one-line ask) get one fast pass instead
// of the checklist, review and rewrite loop: "/빠르게 …" asks for it, "/꼼꼼히 …" or "/자세히 …" for the full loop.
const quickPrefix = /^\s*\/(?:빠르게|빨리|quick|fast)(?=\s|$)\s*/iu;
const thoroughPrefix = /^\s*\/(?:꼼꼼히|꼼꼼하게|자세히|상세히|full)(?=\s|$)\s*/iu;
const substantialWork = /(설계|시나리오|계획|원인|방안|대책|개선|재발|해결|보고서|문서(?:화|로\s*만|를\s*작성)|명세|구현|개발해|코드|스크립트|작성해|만들어|리팩|분석해|검토해|리뷰|비교해|전략|체크리스트|케이스|표로|자세히|상세(?:히|하게)|꼼꼼|빠짐없이|단계별로\s*설명|\b(?:design|implement|write|code|script|analy[sz]e|review|compare|plan|report|spec|detailed)\b)/iu;
/** {quick, prompt}: whether the request takes the fast single pass, and the request without a speed prefix. */
export function requestSpeed(text) {
  const value = String(text ?? "");
  if (quickPrefix.test(value)) return { quick: true, prompt: value.replace(quickPrefix, "") };
  if (thoroughPrefix.test(value)) return { quick: false, prompt: value.replace(thoroughPrefix, "") };
  const trimmed = value.trim();
  return { quick: trimmed.length > 0 && trimmed.length <= 120 && !trimmed.includes("\n") && !substantialWork.test(trimmed) && !trimmed.includes("```"),
    prompt: value };
}
export const defaultQualityMode = "enhanced";
const maxRequirements = 20;
const maxRevisions = 4;
const maxContinuations = 2;
const maxCriteria = 12;
const candidateCount = 3;
const outputLimit = 60000;
// Upper bound of provider calls in one turn, used for job deadlines.
const loopBudget = 2 + (1 + maxContinuations) * (1 + maxRevisions) + 2 * (1 + maxRevisions);
export const qualityCallBudget = mode => mode === "standard" ? 1 + maxContinuations
  : mode === "maximum" ? loopBudget + (candidateCount - 1) * (1 + maxContinuations) + 2 * candidateCount + (1 + maxContinuations)
  : loopBudget;

const requirementPrompt = [
  "You extract a requirement checklist from a user's request before anyone answers it.",
  "List every explicit requirement, constraint (format, language, length, scope, things to keep or avoid) and deliverable.",
  "Add implicit requirements only when the request clearly needs them to be correct or complete. Do not invent new scope.",
  "Write each item as one short, checkable sentence in the user's language.",
  "Return only one JSON object, no prose and no code fence:",
  '{"deliverable":"what the final answer must be","requirements":[{"id":"R1","text":"...","kind":"explicit|constraint|implicit"}],"unknowns":["facts the answer cannot know"]}',
].join("\n");

const answerGuide = [
  "Quality method for this answer:",
  "- Before writing, silently plan how each checklist item below will be satisfied. Do not print the plan.",
  "- Satisfy every checklist item completely. Prefer concrete, specific content over generic advice.",
  "- Give complete code, steps or text. Never leave placeholders such as TODO, '...', or 'rest unchanged'.",
  "- Keep facts you were given separate from assumptions; say which assumptions you made and what cannot be confirmed.",
  "- Answer in the same language as the user's request and match any requested format.",
  "- Check the answer against the checklist before finishing and fix anything missing.",
  "- Items from assigned work or skills apply only where they are relevant to this request. Leave out stages, tools and systems the request does not involve (for example a package repository when nothing is built or published); never add a section just to mention them.",
].join("\n");

const reviewPrompt = [
  "You are a strict reviewer, a senior expert in the request's field. Check the answer against each requirement of the checklist and the user's request.",
  "Mark an item met only when the answer fully satisfies it; partly or vaguely satisfied is partial. An item marked (applies only when relevant) that this request does not involve is na; an answer that leaves it out is correct.",
  "Then review the answer as a whole and report as issues: factual or numerical errors, wrong or unsupported claims, contradictions, logic gaps, edge cases and risks left out, broken or untested code, placeholders, missing parts, generic advice where the request needs specifics, ignored constraints (format, length, language) and anything an expert would send back.",
  "Each issue says where it is and what exactly must change. Do not report taste or style without a concrete reason.",
  "Do not rewrite the answer. Return only one JSON object, no prose and no code fence:",
  "For every item marked met, copy a short exact quote (under 80 characters) from the answer that proves it into evidence.",
  '{"results":[{"id":"R1","status":"met|partial|missing|wrong|na","evidence":"exact quote from the answer","fix":"what must change, empty when met"}],"issues":["other concrete problems"]}',
].join("\n");

const revisePrompt = "A reviewer checked your previous answer against the checklist. Rewrite the complete final answer so every finding below is fixed and everything that was already correct is kept. Output only the final answer for the user, without mentioning the review, and never abbreviate unchanged parts.";

const placeholder = /(?:\.\.\.\s*(?:rest|remaining|unchanged|same|기존|나머지)|(?:rest|remainder) (?:of the (?:code|answer|text) )?(?:is )?(?:unchanged|the same)|(?:나머지|이하|기존)\s*(?:내용|코드|부분)?\s*(?:은|는)?\s*(?:동일|같음|생략|유지)|\/\/\s*\.\.\.\s*existing|\(생략\))/iu;
const statuses = new Set(["met", "partial", "missing", "wrong", "na"]);
// Satisfied: met, or not applicable to this request (only assigned-work and skill criteria can be).
export const satisfied = item => item?.status === "met" || item?.status === "na";

function textOf(message) {
  if (!message) return "";
  return Array.isArray(message.content)
    ? message.content.filter(part => part?.type === "text").map(part => part.text).join("\n")
    : String(message.content ?? "");
}
const clip = (text, max) => text.length > max ? text.slice(0, max) + "\n[truncated]" : text;

// Weak models often wrap JSON in prose or fences; take the first balanced object.
export function parseJsonObject(text) {
  if (typeof text !== "string") return null;
  const unfenced = text.replace(/```(?:json)?/giu, "");
  for (let start = unfenced.indexOf("{"); start >= 0; start = unfenced.indexOf("{", start + 1)) {
    let depth = 0, quoted = false, escaped = false;
    for (let index = start; index < unfenced.length; index++) {
      const char = unfenced[index];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === "\"") quoted = false;
        continue;
      }
      if (char === "\"") quoted = true;
      else if (char === "{") depth++;
      else if (char === "}" && --depth === 0) {
        try {
          const value = JSON.parse(unfenced.slice(start, index + 1).replace(/,\s*([}\]])/gu, "$1"));
          if (value && typeof value === "object" && !Array.isArray(value)) return value;
        } catch { /* try the next opening brace */ }
        break;
      }
    }
  }
  return null;
}

// Deterministic checklist used when the model cannot produce one.
export function fallbackRequirements(request) {
  const lines = String(request ?? "").split(/\r?\n/u).map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/u, "").trim()).filter(Boolean);
  const parts = lines.flatMap(line => line.split(/(?<=[.!?。])\s+|(?<=(?:다|요|줘|세요|하라|할 것)[.!?]?)\s+(?=\S)/u))
    .map(part => part.trim()).filter(part => part.length >= 2);
  const unique = [...new Set(parts)].slice(0, 12);
  const items = unique.length ? unique : [String(request ?? "").trim() || "사용자 요청에 답한다"];
  return items.map((text, index) => ({ id: "R" + (index + 1), text: clip(text, 300), kind: "explicit" }));
}

export function normalizeRequirements(value) {
  const list = Array.isArray(value?.requirements) ? value.requirements : [];
  const items = list.map(item => typeof item === "string" ? { text: item } : item)
    .filter(item => item && typeof item.text === "string" && item.text.trim())
    .slice(0, maxRequirements)
    .map((item, index) => ({ id: "R" + (index + 1), text: clip(item.text.trim(), 300),
      kind: ["explicit", "constraint", "implicit"].includes(item.kind) ? item.kind : "explicit" }));
  if (!items.length) return null;
  const unknowns = Array.isArray(value.unknowns) ? value.unknowns.filter(item => typeof item === "string" && item.trim()).slice(0, 8).map(item => clip(item.trim(), 200)) : [];
  return { deliverable: typeof value.deliverable === "string" ? clip(value.deliverable.trim(), 300) : "", requirements: items, unknowns, source: "MODEL" };
}

const squash = text => String(text).replace(/[\s*_`|>#-]+/gu, " ").trim().toLowerCase();
// A reviewer that marks an item met with a quote the answer does not contain made the evidence up.
export function normalizeReview(value, requirements, answer) {
  if (!value || !Array.isArray(value.results)) return null;
  const byId = new Map(value.results.filter(item => item && typeof item.id === "string").map(item => [item.id.trim().toUpperCase(), item]));
  const results = requirements.map(requirement => {
    const found = byId.get(requirement.id);
    let status = statuses.has(found?.status) ? found.status : "missing";
    // The user's own requirements always apply.
    if (status === "na" && !["assignment", "skill"].includes(requirement.kind)) status = "missing";
    let fix = typeof found?.fix === "string" ? clip(found.fix.trim(), 400) : "";
    const evidence = typeof found?.evidence === "string" ? squash(found.evidence.replace(/^["'“‘]|["'”’]$/gu, "")) : "";
    if (status === "met" && answer !== undefined && evidence.length >= 4 && !squash(answer).includes(evidence)) {
      status = "partial";
      fix = "검토 근거로 든 문구가 답변에 없다. 이 항목을 실제로 충족하도록 보완한다.";
    }
    return { id: requirement.id, status, fix };
  });
  // A reviewer that skipped every item gave no usable judgement.
  if (!requirements.some(requirement => byId.has(requirement.id))) return null;
  const issues = Array.isArray(value.issues) ? value.issues.filter(item => typeof item === "string" && item.trim()).slice(0, 10).map(item => clip(item.trim(), 400)) : [];
  return { results, issues, passed: results.every(satisfied) && !issues.length };
}

export function findsPlaceholder(text) {
  return placeholder.test(text);
}

function addUsage(total, usage) {
  for (const [key, value] of Object.entries(usage ?? {})) if (Number.isSafeInteger(value)) total[key] = (total[key] ?? 0) + value;
}

const statusLabel = { met: "충족", partial: "부분", missing: "누락", wrong: "오류", na: "해당 없음" };
export function qualityFooter(quality) {
  if (quality.mode === "standard" || !quality.requirements?.length) return "";
  const last = quality.rounds.filter(round => round.review).at(-1)?.review;
  const lines = quality.requirements.map(requirement => {
    const result = last?.results.find(item => item.id === requirement.id);
    return "- " + requirement.id + " " + (result ? statusLabel[result.status] : "미검토") + " · " + requirement.text;
  });
  const met = last ? last.results.filter(satisfied).length : 0;
  const head = last ? "요구사항 자체 점검 " + met + "/" + quality.requirements.length + " 충족" : "요구사항 체크리스트 (자체 검토 미완료)";
  const failed = (quality.checks ?? []).filter(check => !check.ok);
  return "\n\n---\n" + head + " · 모델 자체 검토이며 실행 검증이 아닙니다.\n" + lines.join("\n") +
    (last?.issues.length ? "\n- 남은 지적: " + last.issues.join(" / ") : "") +
    (quality.checks?.length ? "\n- 자동 검사 " + (quality.checks.length - failed.length) + "/" + quality.checks.length + " 통과" +
      (failed.length ? " · " + failed.map(check => check.detail).join(" / ") : "") : "");
}

// Acceptance of the routed project assignments and workflow stage checks become checklist items.
export function routeCriteria(route, pipelines = []) {
  const items = [];
  for (const assignment of route?.assignments ?? []) {
    if (typeof assignment.acceptance === "string" && assignment.acceptance.trim())
      items.push({ text: (assignment.stageName ? assignment.stageName + " · " : "") + assignment.acceptance.trim(), source: assignment.employee?.name ?? assignment.stageName ?? "assignment", kind: "assignment" });
  }
  for (const pipeline of pipelines ?? []) for (const stage of pipeline.stages ?? []) for (const check of stage.contract?.checks ?? []) {
    if (typeof check === "string" && check.trim()) items.push({ text: stage.name + " · " + check.trim(), source: pipeline.name, kind: "assignment" });
  }
  const seen = new Set();
  return items.filter(item => !seen.has(item.text) && seen.add(item.text)).slice(0, maxCriteria);
}

// Pass criteria written in a selected skill ("## 통과 기준" / "## Quality gate") become checklist items.
export function skillCriteria(skills = []) {
  const criteria = [];
  for (const skill of skills) {
    const section = /^##\s*(?:통과\s*기준|Quality gate|Acceptance criteria)\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/imu.exec(String(skill?.content ?? ""));
    if (!section) continue;
    for (const line of section[1].split("\n")) {
      const item = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/u.exec(line)?.[1]?.trim();
      if (item && criteria.length < maxCriteria) criteria.push({ text: clip(item, 300), source: String(skill.name ?? skill.id ?? "skill") });
    }
  }
  return criteria;
}

const draftAngles = [
  "",
  "Independent attempt: before answering, silently work out edge cases, failure modes and what an expert reviewer would criticise, then write the answer so none of those criticisms apply.",
  "Independent attempt: make the answer as concrete and directly usable as possible: exact values, complete code, explicit ordered steps and a clear structure.",
];

const synthesisPrompt = "Several independent candidate answers to the request were written and reviewed. Write one final answer that keeps the strongest correct parts of all candidates and fixes every finding listed. Where candidates disagree, follow the request and the checklist, and prefer the version that a careful expert could verify. Output only the final answer for the user, complete and without mentioning candidates or reviews.";

// Higher is better: reviewer findings and failed deterministic checks both cost points.
function scoreOf(review, checks) {
  const failed = checks.filter(check => !check.ok).length;
  if (!review) return -3 * failed - 1000;
  const weight = { met: 2, na: 2, partial: 1, missing: 0, wrong: -2 };
  return review.results.reduce((sum, item) => sum + weight[item.status], 0) - review.issues.length - 3 * failed;
}

/**
 * call(messages, {phase, stream}) -> provider result {content, error, incomplete, usage}
 * onPhase(phase) reports progress; streamed passes call onText through `call`.
 * criteria: extra checklist items (skill pass criteria) as {text, source}.
 * verify({request, answer}) -> [{id, ok, detail}] deterministic checks (default: quality-checks.mjs).
 */
// Review and rewrite passes stop once another rewrite would not fit in this time: with a slow model the reviewed
// answer is delivered instead of waiting many minutes for each further pass.
export const qualityTimeBudgetMs = 20 * 60_000;
// The provider still refusing after its own waits (429, the requests-per-minute limit, a used-up plan or balance):
// more passes would only be refused too, and keep the limit from recovering. The loop ends with the answer it has.
export const rateLimited = error => /^PROVIDER_(?:HTTP_429|REQUEST_LIMIT|USAGE_LIMIT|QUOTA_EXHAUSTED)$/u.test(error ?? "");
const usedUp = error => /^PROVIDER_(?:USAGE_LIMIT|QUOTA_EXHAUSTED)$/u.test(error ?? "");
export async function runQualityPipeline({ messages, call, mode = defaultQualityMode, onPhase = () => {}, criteria = [], verify = runChecks,
  budgetMs = qualityTimeBudgetMs, now = Date.now }) {
  const started = now();
  let draftMs = 0;
  const usage = {};
  const quality = { mode, requirements: [], unknowns: [], requirementSource: null, rounds: [], calls: 0, status: "SINGLE_PASS", checks: [] };
  const system = messages.find(message => message.role === "system");
  const request = textOf(messages.at(-1));
  const userRequest = request.split(/\n\n(?:Client connection results|Workspace files|User-selected registered skill|Registered pipeline skill)/u)[0];
  const check = content => { try { return verify({ request: userRequest, answer: content ?? "" }); } catch { return []; } };
  const failedOf = checks => checks.filter(item => !item.ok);
  async function ask(list, phase, stream) {
    quality.calls++;
    onPhase(phase);
    const result = await call(list, { phase, stream });
    addUsage(usage, result?.usage);
    return result ?? { error: "PROVIDER_EMPTY_OUTPUT" };
  }
  // Ask for the rest when the provider stopped at its output limit.
  async function complete(list, phase, stream = true) {
    let result = await ask(list, phase, stream);
    let content = result.content ?? "";
    for (let count = 0; result.incomplete && !result.error && content && count < maxContinuations; count++) {
      const next = await ask([...list, { role: "assistant", content },
        { role: "user", content: "Your answer was cut off. Continue exactly where it stopped, without repeating anything." }], phase, stream);
      if (next.error || !next.content) { result = { ...result, incomplete: true }; break; }
      content += next.content;
      result = { ...next, content };
    }
    return { ...result, content: content ? content.slice(0, outputLimit) : result.content, incomplete: Boolean(result.incomplete || content.length > outputLimit) };
  }
  const done = (result, status) => {
    quality.status = status;
    if (result?.content) quality.checks = check(result.content);
    // The answer stays clean (it may be saved as a code file); the checklist travels as evidence.
    return { ...result, usage, quality };
  };
  if (!qualityModes.includes(mode) || mode === "standard") return done(await complete(messages, "DRAFTING"), "SINGLE_PASS");

  const extractionInput = [{ role: "system", content: requirementPrompt },
    { role: "user", content: JSON.stringify({ context: clip(textOf(system), 6000), request: clip(request, 24000) }) }];
  let checklist = null, lastRaw = "";
  for (let attempt = 0; attempt < 2 && !checklist; attempt++) {
    const result = await ask(attempt ? [...extractionInput, { role: "assistant", content: lastRaw },
      { role: "user", content: "That was not the required JSON object. Return only the JSON object." }] : extractionInput, "ANALYZING_REQUIREMENTS", false);
    if (result.error === "PROVIDER_CANCELLED") return done(result, "CANCELLED");
    // Limited before anything was written: one plain answer (no checklist, review or rewrite), or none when the plan is used up.
    if (rateLimited(result.error)) return done(usedUp(result.error) ? result : await complete(messages, "DRAFTING"), "RATE_LIMITED");
    if (result.error) break;
    lastRaw = clip(result.content ?? "", 4000);
    checklist = normalizeRequirements(parseJsonObject(result.content));
  }
  checklist ??= { deliverable: "", requirements: fallbackRequirements(userRequest), unknowns: [], source: "FALLBACK" };
  // Skill pass criteria are appended as their own checklist items so the reviewer checks them too.
  const known = new Set(checklist.requirements.map(item => item.text));
  for (const item of criteria) {
    if (checklist.requirements.length >= maxRequirements + maxCriteria) break;
    if (!item?.text || known.has(item.text)) continue;
    known.add(item.text);
    checklist.requirements.push({ id: "R" + (checklist.requirements.length + 1), text: clip(item.text, 300), kind: item.kind === "assignment" ? "assignment" : "skill", source: item.source });
  }
  Object.assign(quality, { requirements: checklist.requirements, unknowns: checklist.unknowns, requirementSource: checklist.source });

  const checklistText = "Requirement checklist (every item must be satisfied):\n" +
    (checklist.deliverable ? "Deliverable: " + checklist.deliverable + "\n" : "") +
    checklist.requirements.map(item => item.id + ". " + item.text + (item.kind === "skill" ? " (pass criterion of skill " + item.source + "; applies only when relevant)"
      : item.kind === "assignment" ? " (acceptance criterion of assigned work " + item.source + "; applies only when relevant: plan how it is met or name the evidence still needed; never claim it was executed)" : "")).join("\n") +
    (checklist.unknowns.length ? "\nCannot be known from the given material (state assumptions instead of guessing): " + checklist.unknowns.join("; ") : "");
  const guidedWith = angle => {
    const extra = "\n\n" + answerGuide + "\n\n" + checklistText + (angle ? "\n\n" + angle : "");
    const list = messages.map(message => message === system ? { ...message, content: message.content + extra } : message);
    if (!system) list.unshift({ role: "system", content: extra.trim() });
    return list;
  };
  const guided = guidedWith("");

  async function review(answer, checks) {
    const failed = failedOf(checks);
    const reviewInput = [{ role: "system", content: reviewPrompt }, { role: "user", content: JSON.stringify({
      request: clip(request, 12000), checklist: checklist.requirements.map(({ id, text, kind }) => ({ id, text: ["assignment", "skill"].includes(kind) ? text + " (applies only when relevant)" : text })),
      ...(failed.length ? { automaticCheckFailures: failed.map(item => item.detail) } : {}),
      answer: clip(answer.content, 40000) }) }];
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await ask(attempt ? [...reviewInput, { role: "user", content: "Return only the JSON object with one result per checklist id." }] : reviewInput, "REVIEWING", false);
      if (result.error) return { error: result.error };
      const parsed = normalizeReview(parseJsonObject(result.content), checklist.requirements, answer.content);
      if (parsed) return { review: parsed };
    }
    return { error: "REVIEW_UNPARSED" };
  }
  // A rewrite must stay complete and must not break more automatic checks than the answer it replaces.
  function judgeRewrite(previous, previousChecks, next) {
    if (next.error || !next.content) return { verdict: "FAILED" };
    if (findsPlaceholder(next.content) && !findsPlaceholder(previous.content)) return { verdict: "REJECTED_PLACEHOLDER" };
    if (next.content.length < previous.content.length * 0.35) return { verdict: "REJECTED_SHORTER" };
    const checks = check(next.content);
    if (failedOf(checks).length > failedOf(previousChecks).length) return { verdict: "REJECTED_REGRESSION" };
    return { verdict: "APPLIED", checks };
  }

  let answer, answerChecks, pending = null;
  if (mode === "maximum") {
    const candidates = [];
    for (let index = 0; index < draftAngles.length; index++) {
      const drafting = now();
      const draft = await complete(guidedWith(draftAngles[index]), "DRAFTING", index === 0);
      draftMs = Math.max(draftMs, now() - drafting);
      if (draft.error === "PROVIDER_CANCELLED") return done(candidates[0]?.answer ?? draft, "CANCELLED");
      if (rateLimited(draft.error)) { quality.limited = true; break; }
      if (draft.error || !draft.content) continue;
      candidates.push({ answer: draft, checks: check(draft.content) });
    }
    if (!candidates.length) return done({ error: quality.limited ? "PROVIDER_HTTP_429" : "PROVIDER_EMPTY_OUTPUT" }, quality.limited ? "RATE_LIMITED" : "DRAFT_FAILED");
    for (const candidate of candidates) {
      if (quality.limited) { candidate.error = "RATE_LIMITED"; candidate.score = scoreOf(undefined, candidate.checks); continue; }
      const result = await review(candidate.answer, candidate.checks);
      if (rateLimited(result.error)) quality.limited = true;
      if (result.error === "PROVIDER_CANCELLED") return done(candidates[0].answer, "CANCELLED");
      Object.assign(candidate, result, { score: scoreOf(result.review, candidate.checks) });
    }
    const ranked = candidates.map((candidate, index) => ({ ...candidate, index })).sort((a, b) => b.score - a.score || a.index - b.index);
    const best = ranked[0];
    quality.candidates = candidates.map(candidate => ({ score: candidate.score, passed: Boolean(candidate.review?.passed) && !failedOf(candidate.checks).length,
      failedChecks: failedOf(candidate.checks).length, reviewError: candidate.error, length: candidate.answer.content.length, chosen: candidate === candidates[best.index] }));
    answer = best.answer; answerChecks = best.checks;
    pending = { review: best.review, error: best.error, checks: best.checks };
    const bestPassed = best.review?.passed && !failedOf(best.checks).length;
    if (!bestPassed && candidates.length > 1 && !quality.limited) {
      const findingsOf = candidate => (candidate.review?.results ?? []).filter(item => !satisfied(item))
        .map(item => item.id + " (" + item.status + ")" + (item.fix ? ": " + item.fix : ""))
        .concat(candidate.review?.issues ?? [], failedOf(candidate.checks).map(item => "Automatic check: " + item.detail));
      const others = ranked.slice(1).map((candidate, rank) => "Candidate " + (rank + 2) + ":\n" + clip(candidate.answer.content, 16000) +
        "\nFindings: " + (findingsOf(candidate).join("; ") || "none"));
      const merged = await complete([...guided, { role: "assistant", content: best.answer.content }, { role: "user", content: synthesisPrompt +
        "\n\nYour answer above is candidate 1. Findings for candidate 1: " + (findingsOf(best).join("; ") || "none") + "\n\n" + others.join("\n\n") }], "REVISING");
      if (merged.error === "PROVIDER_CANCELLED") return done(answer, "CANCELLED");
      const judged = judgeRewrite(answer, answerChecks, merged);
      quality.synthesis = judged.verdict;
      if (judged.verdict === "APPLIED") { answer = merged; answerChecks = judged.checks; pending = null; }
      if (rateLimited(merged.error)) quality.limited = true;
    }
    if (quality.limited) return done(answer, "RATE_LIMITED");
  } else {
    const drafting = now();
    answer = await complete(guided, "DRAFTING");
    draftMs = now() - drafting;
    if (answer.error || !answer.content) return done(answer, answer.error === "PROVIDER_CANCELLED" ? "CANCELLED" : rateLimited(answer.error) ? "RATE_LIMITED" : "DRAFT_FAILED");
    answerChecks = check(answer.content);
  }

  for (let round = 0; round <= maxRevisions; round++) {
    const result = pending ?? { ...(await review(answer, answerChecks)), checks: answerChecks };
    pending = null;
    if (result.error === "PROVIDER_CANCELLED") return done(answer, "CANCELLED");
    const failed = failedOf(result.checks);
    if (rateLimited(result.error)) { quality.rounds.push({ review: null, error: result.error, checks: failed.map(({ id, detail }) => ({ id, detail })) }); return done(answer, "RATE_LIMITED"); }
    const entry = { review: result.review ?? null, ...(result.review ? {} : { error: result.error ?? "REVIEW_UNPARSED" }),
      checks: failed.map(({ id, detail }) => ({ id, detail })) };
    quality.rounds.push(entry);
    // Without a usable review only failed automatic checks can still drive a rewrite.
    if (!result.review && !failed.length) return done(answer, "REVIEW_UNAVAILABLE");
    if (result.review?.passed && !failed.length) return done(answer, "PASSED");
    if (round === maxRevisions) break;
    // A rewrite and its review take about two drafts' time.
    if (now() - started + 2 * draftMs > budgetMs) { entry.revision = "TIME_BUDGET"; return done(answer, "TIME_LIMITED"); }
    const findings = (result.review?.results ?? []).filter(item => !satisfied(item))
      .map(item => item.id + " (" + item.status + "): " + (checklist.requirements.find(r => r.id === item.id)?.text ?? "") + (item.fix ? " -> " + item.fix : ""))
      .concat((result.review?.issues ?? []).map(issue => "Issue: " + issue), failed.map(item => "Automatic check failed: " + item.detail));
    const revised = await complete([...guided, { role: "assistant", content: answer.content },
      { role: "user", content: revisePrompt + "\n\nFindings:\n" + findings.join("\n") }], "REVISING");
    if (revised.error === "PROVIDER_CANCELLED") return done(answer, "CANCELLED");
    if (rateLimited(revised.error)) { entry.revision = "RATE_LIMITED"; return done(answer, "RATE_LIMITED"); }
    // Keep the earlier answer when the rewrite failed, got abbreviated, collapsed or broke checks; the rewrite is asked
    // for once more with the reason before the loop ends.
    let judged = judgeRewrite(answer, answerChecks, revised);
    if (judged.verdict !== "APPLIED" && judged.verdict !== "FAILED" && now() - started + draftMs < budgetMs) {
      const reason = { REJECTED_PLACEHOLDER: "it abbreviated parts with placeholders", REJECTED_SHORTER: "it dropped most of the answer",
        REJECTED_REGRESSION: "it broke automatic checks the earlier answer passed" }[judged.verdict] ?? "it was not usable";
      const retried = await complete([...guided, { role: "assistant", content: answer.content },
        { role: "user", content: revisePrompt + "\n\nYour previous rewrite was not used because " + reason + ". Write the complete answer again.\n\nFindings:\n" + findings.join("\n") }], "REVISING");
      if (retried.error === "PROVIDER_CANCELLED") return done(answer, "CANCELLED");
      const second = judgeRewrite(answer, answerChecks, retried);
      if (second.verdict === "APPLIED") { judged = second; revised.content = retried.content; Object.assign(revised, retried); }
    }
    entry.revision = judged.verdict;
    if (judged.verdict !== "APPLIED") break;
    answer = revised; answerChecks = judged.checks;
  }
  return done(answer, quality.rounds.at(-1)?.review ? "UNRESOLVED" : "REVIEW_UNAVAILABLE");
}
