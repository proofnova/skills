import { createHash } from "node:crypto";

export const digest = (value) =>
  createHash("sha256")
    .update(
      typeof value === "string" || Buffer.isBuffer(value)
        ? value
        : JSON.stringify(value),
    )
    .digest("hex");
export const validId = (value) =>
  typeof value === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value);
export function check(condition, code) {
  if (!condition) throw Object.assign(new Error(code), { code });
}
export async function readJson(stream, limit = 131072) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    check(bytes <= limit, "INPUT_LIMIT");
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export function fields(value, allowed) {
  check(
    value &&
      Object.getPrototypeOf(value) === Object.prototype &&
      Object.keys(value).every((key) => allowed.includes(key)),
    "INVALID_FIELDS",
  );
}
function ids(value, min = 0) {
  check(
    Array.isArray(value) &&
      value.length >= min &&
      value.length <= 128 &&
      value.every(validId) &&
      new Set(value).size === value.length,
    "INVALID_IDS",
  );
}
function text(value) {
  return (
    typeof value === "string" &&
    value.trim() &&
    value.length <= 8192 &&
    !value.includes("\0")
  );
}
export function binding(value) {
  fields(value, ["commandId", "contractHash"]);
  check(
    validId(value.commandId) && /^[a-f0-9]{64}$/.test(value.contractHash),
    "INVALID_BINDING",
  );
}

// Validates a model/coordinator candidate. Does not perform natural-language inference or grant execution rights.
export function interpretIntent(input) {
  fields(input, ["request", "binding", "candidate"]);
  binding(input.binding);
  check(
    text(input.request) && digest(input.request) === input.binding.contractHash,
    "REQUEST_HASH_MISMATCH",
  );
  const candidate = input.candidate;
  fields(candidate, [
    "objective",
    "mode",
    "requirements",
    "assumptions",
    "ambiguities",
    "constraints",
  ]);
  check(
    text(candidate.objective) &&
      ["direct", "formal", "complex"].includes(candidate.mode),
    "INVALID_INTENT",
  );
  check(
    Array.isArray(candidate.requirements) &&
      candidate.requirements.length > 0 &&
      candidate.requirements.length <= 128,
    "INVALID_REQUIREMENTS",
  );
  const seen = new Set();
  for (const item of candidate.requirements) {
    fields(item, ["id", "quote", "acceptance"]);
    check(
      validId(item.id) &&
        !seen.has(item.id) &&
        text(item.quote) &&
        input.request.includes(item.quote),
      "UNSOURCED_REQUIREMENT",
    );
    seen.add(item.id);
    check(
      Array.isArray(item.acceptance) &&
        item.acceptance.length > 0 &&
        item.acceptance.every(text),
      "INVALID_ACCEPTANCE",
    );
  }
  for (const key of ["assumptions", "ambiguities", "constraints"])
    check(
      Array.isArray(candidate[key]) &&
        candidate[key].length <= 64 &&
        candidate[key].every(text),
      "INVALID_INTENT_LIST",
    );
  return {
    status: candidate.ambiguities.length
      ? "CANDIDATE_WITH_AMBIGUITIES"
      : "SCHEMA_VALIDATED_CANDIDATE",
    binding: input.binding,
    requestHash: digest(input.request),
    candidate: structuredClone(candidate),
    authorizesActions: false,
    semanticVerification: "EXISTING_REQUIREMENT_OWNER_REQUIRED",
  };
}

export function validatePlan(plan) {
  fields(plan, ["schema", "binding", "requirements", "steps", "maxParallel"]);
  binding(plan.binding);
  check(
    plan.schema === 1 &&
      Number.isInteger(plan.maxParallel) &&
      plan.maxParallel >= 1 &&
      plan.maxParallel <= 8,
    "INVALID_PLAN",
  );
  ids(plan.requirements, 1);
  check(
    Array.isArray(plan.steps) &&
      plan.steps.length > 0 &&
      plan.steps.length <= 128,
    "INVALID_STEPS",
  );
  const map = new Map();
  for (const step of plan.steps) {
    fields(step, ["id", "task", "needs", "requirements"]);
    check(
      validId(step.id) && validId(step.task) && !map.has(step.id),
      "INVALID_STEP",
    );
    ids(step.needs);
    ids(step.requirements, 1);
    check(
      step.requirements.every((id) => plan.requirements.includes(id)),
      "UNKNOWN_REQUIREMENT",
    );
    map.set(step.id, step);
  }
  check(
    plan.requirements.every((id) =>
      plan.steps.some((step) => step.requirements.includes(id)),
    ),
    "REQUIREMENT_COVERAGE_GAP",
  );
  check(
    plan.steps.every((step) =>
      step.needs.every((id) => map.has(id) && id !== step.id),
    ),
    "MISSING_DEPENDENCY",
  );
  const done = new Set();
  const waves = [];
  while (done.size < map.size) {
    const wave = plan.steps
      .filter(
        (step) => !done.has(step.id) && step.needs.every((id) => done.has(id)),
      )
      .map((step) => step.id);
    check(wave.length, "CYCLIC_PLAN");
    waves.push(wave);
    wave.forEach((id) => done.add(id));
  }
  return { plan: structuredClone(plan), waves };
}

// Accepts the existing requirement owner's reviewed contract; this local transform cannot attest to that review.
export function specifyWork(input) {
  fields(input, ["binding", "mode", "requirements", "steps", "maxParallel"]);
  check(
    ["change", "new", "complex", "none"].includes(input.mode),
    "INVALID_SPEC_MODE",
  );
  const plan = {
    schema: 1,
    binding: input.binding,
    requirements: input.requirements,
    steps: input.steps,
    maxParallel: input.maxParallel,
  };
  const checked = validatePlan(plan);
  return {
    status: "PLANNED",
    method:
      input.mode === "change"
        ? "OPENSPEC_CHANGE_DELTA"
        : input.mode === "new"
          ? "SPEC_KIT_ACCEPTANCE"
          : input.mode === "complex"
            ? "TASKMASTER_BMAD_DEPENDENCIES"
            : "EXISTING_DIRECT_PLAN",
    ...checked,
    planHash: digest(plan),
    executionVerified: false,
    authorizesActions: false,
  };
}
