import { spawn, execFile } from "node:child_process";
import { lstat, readFile, writeFile, realpath, mkdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { check, fields, validId, digest, validatePlan } from "./contracts.mjs";
const runFile = promisify(execFile);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const protectedParts =
  /^(?:\.git|\.config(?:\..*)?|\.env(?:\..*)?|memory|sessions?|credentials|secrets)$/i;
const pathKey = (relative) =>
  process.platform === "win32" ? relative.toLowerCase() : relative;

// Forward only ordinary runtime/OS settings, never the parent's model keys or
// code-injection options. This is credential minimization, not an OS sandbox.
export function childEnvironment(parent = process.env) {
  const names = [
    "PATH",
    "HOME",
    "USERPROFILE",
    "SystemRoot",
    "SYSTEMROOT",
    "WINDIR",
    "ProgramData",
    "TEMP",
    "TMP",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "COMSPEC",
    "PATHEXT",
    "APPDATA",
    "LOCALAPPDATA",
    "HOMEDRIVE",
    "HOMEPATH",
    "JAVA_HOME",
  ];
  return {
    ...Object.fromEntries(
      names
        .filter((name) => typeof parent[name] === "string")
        .map((name) => [name, parent[name]]),
    ),
    POWERSHELL_TELEMETRY_OPTOUT: "1",
    POWERSHELL_UPDATECHECK: "Off",
    DOTNET_CLI_TELEMETRY_OPTOUT: "1",
    DOTNET_SKIP_FIRST_TIME_EXPERIENCE: "1",
  };
}
function beforeEffect(ctx, kind, detail = {}) {
  if (ctx.beforeEffect !== undefined)
    check(
      ctx.beforeEffect(Object.freeze({ kind, ...detail })) === true,
      "EXECUTION_AUTHORITY_CHANGED",
    );
}

export async function localPath(
  root,
  relative,
  { missing = false, directory = false } = {},
) {
  check(
    typeof relative === "string" &&
      relative.length > 0 &&
      relative.length < 1024 &&
      !relative.includes("\\") &&
      !relative.includes(":") &&
      !/[\x00-\x1f]/.test(relative) &&
      !path.posix.isAbsolute(relative),
    "INVALID_LOCAL_PATH",
  );
  const parts = relative.split("/");
  check(
    parts.every(
      (part) =>
        part && part !== "." && part !== ".." && !protectedParts.test(part),
    ),
    "PROTECTED_OR_ESCAPED_PATH",
  );
  if (process.platform === "win32")
    check(
      parts.every(
        (part) =>
          !/[. ]$/.test(part) &&
          !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part),
      ),
      "WINDOWS_PATH_ALIAS",
    );
  let current = root;
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]);
    try {
      const st = await lstat(current);
      check(
        !st.isSymbolicLink() &&
          (st.isDirectory() ||
            (i === parts.length - 1 && st.isFile() && st.nlink === 1)),
        "LINKED_OR_INVALID_PATH",
      );
    } catch (error) {
      if (error.code === "ENOENT" && missing) return path.join(root, ...parts);
      throw error;
    }
  }
  check(
    path.relative(root, await realpath(current)) ===
      relative.split("/").join(path.sep),
    "LINKED_ANCESTOR",
  );
  if (directory)
    check((await lstat(current)).isDirectory(), "DIRECTORY_REQUIRED");
  return current;
}
async function exists(file) {
  try {
    await lstat(file);
    return true;
  } catch (e) {
    if (e.code === "ENOENT") return false;
    throw e;
  }
}

export async function prepare(
  plan,
  registry,
  workspace,
  { beforeEffect: effectCheck } = {},
) {
  plan = structuredClone(plan);
  registry = structuredClone(registry);
  const checked = validatePlan(plan);
  fields(registry, ["schema", "tasks"]);
  check(
    registry.schema === 1 &&
      Array.isArray(registry.tasks) &&
      registry.tasks.length > 0 &&
      registry.tasks.length <= 128,
    "INVALID_REGISTRY",
  );
  const root = await realpath(path.resolve(workspace));
  check((await lstat(root)).isDirectory(), "WORKSPACE_DIRECTORY_REQUIRED");
  beforeEffect({ beforeEffect: effectCheck }, "WORKSPACE_READY", {
    workspace: root,
  });
  const tasks = new Map(),
    files = [];
  const outputs = [];
  for (const task of registry.tasks) {
    fields(task, [
      "id",
      "runtime",
      "script",
      "sha256",
      "args",
      "outputs",
      "resources",
      "effect",
      "retrySafe",
      "maxAttempts",
      "retryCodes",
      "timeoutMs",
    ]);
    check(
      validId(task.id) &&
        !tasks.has(task.id) &&
        ["node", "python", "bash", "powershell"].includes(task.runtime),
      "INVALID_REGISTERED_TASK",
    );
    check(
      /^[a-f0-9]{64}$/.test(task.sha256) &&
        Array.isArray(task.args) &&
        task.args.length <= 64 &&
        task.args.every(
          (arg) =>
            typeof arg === "string" &&
            arg.length <= 2048 &&
            !/[\x00-\x1f]/.test(arg),
        ),
      "INVALID_ARGV",
    );
    check(
      Array.isArray(task.outputs) &&
        task.outputs.length <= 32 &&
        Array.isArray(task.resources) &&
        task.resources.every(validId) &&
        new Set(task.resources).size === task.resources.length,
      "INVALID_OUTPUTS_OR_RESOURCES",
    );
    check(
      ["local", "external"].includes(task.effect) &&
        typeof task.retrySafe === "boolean" &&
        Number.isInteger(task.maxAttempts) &&
        task.maxAttempts >= 1 &&
        task.maxAttempts <= 4 &&
        Array.isArray(task.retryCodes) &&
        task.retryCodes.every((n) => Number.isInteger(n) && n > 0 && n <= 255),
      "INVALID_RETRY",
    );
    check(
      task.maxAttempts === 1 || (task.retrySafe && task.effect === "local"),
      "UNSAFE_RETRY",
    );
    check(
      Number.isInteger(task.timeoutMs) &&
        task.timeoutMs >= 100 &&
        task.timeoutMs <= 3600000,
      "INVALID_TIMEOUT",
    );
    check(
      {
        node: /\.[cm]?js$/,
        python: /\.py$/,
        bash: /\.sh$/,
        powershell: /\.ps1$/,
      }[task.runtime].test(task.script),
      "SCRIPT_RUNTIME_MISMATCH",
    );
    const script = await localPath(root, task.script);
    const st = await lstat(script);
    check(st.isFile() && st.size <= 2 * 1024 * 1024, "INVALID_SCRIPT");
    const hash = digest(await readFile(script));
    check(hash === task.sha256, "SCRIPT_REVISION_MISMATCH");
    files.push([task.script, hash]);
    for (const output of task.outputs) {
      await localPath(root, output, { missing: true });
      const key = pathKey(output);
      check(
        !outputs.some(
          (previous) =>
            key === previous ||
            key.startsWith(previous + "/") ||
            previous.startsWith(key + "/"),
        ),
        "OUTPUT_CONFLICT",
      );
      outputs.push(key);
      check(
        !registry.tasks.some((other) => pathKey(other.script) === key),
        "SOURCE_OVERWRITE",
      );
    }
    tasks.set(task.id, structuredClone(task));
  }
  check(
    checked.plan.steps.every((step) => tasks.has(step.task)),
    "UNKNOWN_REGISTERED_TASK",
  );
  const used = new Set(checked.plan.steps.map((step) => step.task));
  check(used.size === checked.plan.steps.length, "DUPLICATE_TASK_USE");
  return {
    root,
    tasks,
    plan: checked.plan,
    waves: checked.waves,
    fingerprint: digest({
      plan: checked.plan,
      registry,
      workspace: root,
      files,
    }),
  };
}

async function terminate(child) {
  if (!child.pid) return;
  if (process.platform === "win32") {
    check(
      child.exitCode === null && child.signalCode === null,
      "CHILD_STOP_NOT_CONFIRMED",
    );
    await runFile("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], {
      windowsHide: true,
      timeout: 10000,
      env: childEnvironment(),
    });
  } else {
    const groupAlive = () => {
      try {
        process.kill(-child.pid, 0);
        return true;
      } catch (error) {
        if (error.code === "ESRCH") return false;
        throw error;
      }
    };
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
    for (let n = 0; n < 5 && groupAlive(); n++) await delay(50);
    if (groupAlive()) {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
    for (let n = 0; n < 20 && groupAlive(); n++) await delay(100);
    check(!groupAlive(), "CHILD_GROUP_STOP_NOT_CONFIRMED");
  }
  for (
    let n = 0;
    n < 50 && child.exitCode === null && child.signalCode === null;
    n++
  )
    await delay(100);
  check(
    child.exitCode !== null || child.signalCode !== null,
    "CHILD_STOP_NOT_CONFIRMED",
  );
}
function command(task, runtimes) {
  const exe =
    runtimes[task.runtime] ??
    (task.runtime === "node" ? process.execPath : null);
  check(
    typeof exe === "string" && path.isAbsolute(exe),
    "RUNTIME_PATH_REQUIRED",
  );
  check(
    !(task.runtime === "bash" && process.platform === "win32"),
    "USE_NATIVE_LINUX_FOR_BASH",
  );
  const prefix =
    task.runtime === "powershell"
      ? ["-NoLogo", "-NoProfile", "-NonInteractive", "-File"]
      : [];
  return { exe, prefix };
}
async function launch(task, ctx, signal, runtimes) {
  const script = await localPath(ctx.root, task.script);
  check(
    digest(await readFile(script)) === task.sha256,
    "SCRIPT_CHANGED_BEFORE_SPAWN",
  );
  if (signal?.aborted) return { kind: "CANCELLED" };
  const { exe, prefix } = command(task, runtimes);
  beforeEffect(ctx, "SPAWN", {
    taskId: task.id,
    script: task.script,
    scriptHash: task.sha256,
    fingerprint: ctx.fingerprint,
  });
  if (signal?.aborted) return { kind: "CANCELLED" };
  const child = spawn(exe, [...prefix, script, ...task.args], {
    cwd: ctx.root,
    stdio: "ignore",
    shell: false,
    windowsHide: true,
    detached: process.platform !== "win32",
    env: childEnvironment(),
  });
  let kind = "EXIT",
    cancelled;
  const finish = new Promise((resolve) => {
    child.once("error", () => resolve({ kind: "LAUNCH_FAILED" }));
    child.once("exit", (code) => resolve({ kind, code }));
  });
  let resolveStop;
  const stopped = new Promise((resolve) => {
    resolveStop = resolve;
  });
  const stop = (reason) => {
    if (cancelled) return;
    kind = reason;
    cancelled = terminate(child).then(
      () => resolveStop({ kind: reason }),
      () => {
        ctx.stopUnconfirmed = true;
        child.unref();
        resolveStop({ kind: "STOP_UNCONFIRMED" });
      },
    );
  };
  const abort = () => stop("CANCELLED");
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => stop("TIMED_OUT"), task.timeoutMs);
  if (signal?.aborted) abort();
  try {
    const result = await Promise.race([finish, stopped]);
    if (cancelled) {
      await cancelled;
      return await stopped;
    }
    return result;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
async function runStep(step, task, ctx, signal, runtimes) {
  for (const output of task.outputs)
    check(
      !(await exists(await localPath(ctx.root, output, { missing: true }))),
      "OUTPUT_ALREADY_EXISTS",
    );
  for (let attempt = 1; attempt <= task.maxAttempts; attempt++) {
    let result;
    try {
      result = await launch(task, ctx, signal, runtimes);
    } catch {
      result = { kind: "LAUNCH_FAILED" };
    }
    if (result.kind === "EXIT" && result.code === 0) {
      const artifacts = [];
      for (const relative of task.outputs) {
        try {
          const file = await localPath(ctx.root, relative);
          const st = await lstat(file);
          check(st.isFile() && st.size <= 64 * 1024 * 1024, "OUTPUT_TOO_LARGE");
          artifacts.push({
            path: relative,
            bytes: st.size,
            sha256: digest(await readFile(file)),
          });
        } catch {
          return {
            id: step.id,
            status:
              task.effect === "external"
                ? "NEEDS_RECONCILIATION"
                : "MISSING_OUTPUT",
            attempts: attempt,
          };
        }
      }
      return {
        id: step.id,
        status: "EXECUTED",
        attempts: attempt,
        artifacts,
        acceptanceVerified: false,
      };
    }
    if (task.effect === "external")
      return { id: step.id, status: "NEEDS_RECONCILIATION", attempts: attempt };
    if (result.kind === "STOP_UNCONFIRMED")
      return { id: step.id, status: "NEEDS_RECONCILIATION", attempts: attempt };
    if (["CANCELLED", "TIMED_OUT", "LAUNCH_FAILED"].includes(result.kind))
      return { id: step.id, status: result.kind, attempts: attempt };
    const dirty = [];
    for (const output of task.outputs)
      dirty.push(
        await exists(await localPath(ctx.root, output, { missing: true })),
      );
    if (dirty.some(Boolean))
      return { id: step.id, status: "NEEDS_RECONCILIATION", attempts: attempt };
    if (
      !task.retrySafe ||
      !task.retryCodes.includes(result.code) ||
      attempt === task.maxAttempts
    )
      return { id: step.id, status: "FAILED", attempts: attempt };
    await delay(100 * 2 ** (attempt - 1));
  }
}

// A local single-run executor. Durable schedules, distributed leases and crash recovery belong to the watchdog/backend.
export async function executePlan(
  plan,
  registry,
  {
    workspace,
    receiptPath,
    signal,
    runtimes = {},
    beforeEffect: effectCheck,
    onTransition,
  } = {},
) {
  check(
    effectCheck === undefined || typeof effectCheck === "function",
    "INVALID_EFFECT_CHECK",
  );
  check(
    onTransition === undefined || typeof onTransition === "function",
    "INVALID_TRANSITION_HANDLER",
  );
  const transition = async (event) =>
    onTransition?.(Object.freeze(structuredClone(event)));
  const guard = { beforeEffect: effectCheck };
  beforeEffect(guard, "PREPARE", { receiptPath });
  const ctx = await prepare(plan, registry, workspace, {
    beforeEffect: effectCheck,
  });
  ctx.beforeEffect = effectCheck;
  check(typeof receiptPath === "string", "RECEIPT_REQUIRED");
  const receipt = await localPath(ctx.root, receiptPath, { missing: true });
  const sources = new Set(
    [...ctx.tasks.values()].flatMap((task) =>
      [task.script, ...task.outputs].map(pathKey),
    ),
  );
  const receiptKey = pathKey(receiptPath);
  check(
    [...sources].every(
      (source) =>
        source !== receiptKey &&
        !source.startsWith(receiptKey + "/") &&
        !receiptKey.startsWith(source + "/"),
    ),
    "RECEIPT_CONFLICT",
  );
  const parent = path.dirname(receipt);
  beforeEffect(ctx, "RECEIPT_DIRECTORY", { receiptPath });
  await mkdir(parent, { recursive: true });
  if (path.posix.dirname(receiptPath) !== ".")
    await localPath(ctx.root, path.posix.dirname(receiptPath), {
      directory: true,
    });
  const base = {
    schema: 1,
    binding: ctx.plan.binding,
    fingerprint: ctx.fingerprint,
    engine: "native-node",
    llmCalls: 0,
    llmMeasurementScope: "runner-direct-only",
    childLlmCalls: "NOT_INSTRUMENTED",
    durable: false,
  };
  // Exclusive reservation prevents an uncertain prior run from being blindly replayed.
  try {
    beforeEffect(ctx, "RECEIPT_RESERVE", { receiptPath });
    await writeFile(receipt, JSON.stringify({ ...base, status: "RUNNING" }), {
      flag: "wx",
      mode: 0o600,
    });
  } catch {
    throw Error("RUN_RECEIPT_EXISTS_OR_UNWRITABLE_RECONCILE");
  }
  await transition({ kind: "RUN_STARTED", fingerprint: ctx.fingerprint });
  const results = new Map(),
    running = new Map(),
    held = new Set();
  let managementBlocked = false;
  let checkpointQueue = Promise.resolve();
  const checkpoint = () => {
    checkpointQueue = checkpointQueue.then(async () => {
      await localPath(ctx.root, receiptPath);
      beforeEffect(ctx, "RECEIPT_CHECKPOINT", {
        receiptPath,
        fingerprint: ctx.fingerprint,
      });
      await writeFile(
        receipt,
        JSON.stringify({
          ...base,
          status: "RUNNING",
          steps: ctx.plan.steps
            .filter((step) => results.has(step.id))
            .map((step) => results.get(step.id)),
        }) + "\n",
        { mode: 0o600 },
      );
    });
    return checkpointQueue;
  };
  while (results.size < ctx.plan.steps.length) {
    for (const step of ctx.plan.steps) {
      if (results.has(step.id) || running.has(step.id)) continue;
      if (ctx.stopUnconfirmed || managementBlocked) {
        results.set(step.id, {
          id: step.id,
          status: "EXECUTION_BLOCKED",
          attempts: 0,
        });
        continue;
      }
      if (signal?.aborted) {
        results.set(step.id, { id: step.id, status: "CANCELLED", attempts: 0 });
        continue;
      }
      if (
        step.needs.some(
          (id) => results.has(id) && results.get(id).status !== "EXECUTED",
        )
      ) {
        results.set(step.id, {
          id: step.id,
          status: "DEPENDENCY_BLOCKED",
          attempts: 0,
        });
        continue;
      }
      const task = ctx.tasks.get(step.task);
      if (
        !step.needs.every((id) => results.get(id)?.status === "EXECUTED") ||
        running.size >= ctx.plan.maxParallel ||
        task.resources.some((id) => held.has(id))
      )
        continue;
      task.resources.forEach((id) => held.add(id));
      running.set(
        step.id,
        Promise.resolve()
          .then(() =>
            transition({
              kind: "TASK_STARTED",
              stepId: step.id,
              fingerprint: ctx.fingerprint,
            }),
          )
          .then(() => runStep(step, task, ctx, signal, runtimes))
          .catch(() => ({
            id: step.id,
            status: "EXECUTION_ERROR",
            attempts: 0,
          }))
          .then(async (result) => {
            try {
              await transition({
                kind: "TASK_RESULT",
                stepId: step.id,
                fingerprint: ctx.fingerprint,
                result,
              });
            } catch {
              managementBlocked = true;
              result = {
                ...result,
                executionStatus: result.status,
                status: "EXECUTION_BLOCKED",
                managementBlocked: true,
              };
            }
            results.set(step.id, result);
            running.delete(step.id);
            task.resources.forEach((id) => held.delete(id));
            await checkpoint();
          }),
      );
    }
    if (running.size) await Promise.race(running.values());
    else check(results.size === ctx.plan.steps.length, "DISPATCH_STALLED");
  }
  await checkpointQueue;
  const steps = ctx.plan.steps.map((step) => results.get(step.id));
  const result = {
    ...base,
    status: steps.every((step) => step.status === "EXECUTED")
      ? "EXECUTED"
      : "INCOMPLETE",
    steps,
    acceptanceVerified: false,
  };
  try {
    await transition({
      kind: "RUN_FINISHED",
      fingerprint: ctx.fingerprint,
      status: result.status,
    });
  } catch {
    result.status = "INCOMPLETE";
    managementBlocked = true;
  }
  if (managementBlocked) result.managementStatus = "BLOCKED";
  await localPath(ctx.root, receiptPath);
  beforeEffect(ctx, "RECEIPT_FINAL", {
    receiptPath,
    fingerprint: ctx.fingerprint,
  });
  await writeFile(receipt, JSON.stringify(result) + "\n", { mode: 0o600 });
  return result;
}

export async function enginePlan(
  plan,
  registry,
  workspace,
  engine = "native-node",
) {
  check(
    ["native-node", "dagu", "task", "windmill"].includes(engine),
    "UNKNOWN_ENGINE",
  );
  const ctx = await prepare(plan, registry, workspace);
  return {
    status: "EXPORT_ONLY",
    engine,
    fingerprint: ctx.fingerprint,
    waves: ctx.waves,
    registeredTasks: [...ctx.tasks.keys()],
    llmCalls: 0,
    executionVerified: false,
    runtimeStatus: engine === "native-node" ? "AVAILABLE" : "NOT_PROBED",
    durable: false,
  };
}

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  try {
    const args = process.argv.slice(2),
      opts = {};
    const mode = args.shift();
    check(["plan", "run"].includes(mode), "MODE_REQUIRED");
    while (args.length) {
      const key = args.shift();
      check(
        [
          "--plan",
          "--registry",
          "--workspace",
          "--receipt",
          "--engine",
          "--python",
          "--bash",
          "--powershell",
        ].includes(key) &&
          args.length &&
          opts[key] === undefined,
        "INVALID_ARGUMENT",
      );
      opts[key] = args.shift();
    }
    check(
      opts["--plan"] && opts["--registry"] && opts["--workspace"],
      "INPUTS_REQUIRED",
    );
    check(
      mode === "plan" ||
        !opts["--engine"] ||
        opts["--engine"] === "native-node",
      "NON_NATIVE_ENGINE_REQUIRES_EXPLICIT_BACKEND_HANDOFF",
    );
    const root = await realpath(path.resolve(opts["--workspace"]));
    const read = async (relative) => {
      const file = await localPath(root, relative);
      check((await lstat(file)).size <= 262144, "INPUT_LIMIT");
      return JSON.parse(await readFile(file, "utf8"));
    };
    const plan = await read(opts["--plan"]),
      registry = await read(opts["--registry"]);
    const aborter = new AbortController();
    for (const name of ["SIGINT", "SIGTERM"])
      process.once(name, () => aborter.abort());
    const result =
      mode === "plan"
        ? await enginePlan(plan, registry, root, opts["--engine"])
        : await executePlan(plan, registry, {
            workspace: root,
            receiptPath: opts["--receipt"],
            signal: aborter.signal,
            runtimes: {
              python: opts["--python"],
              bash: opts["--bash"],
              powershell: opts["--powershell"],
            },
          });
    process.stdout.write(JSON.stringify(result) + "\n");
    if (result.status === "INCOMPLETE") process.exitCode = 1;
  } catch {
    process.stderr.write(
      "Execution adapter rejected or incomplete; inspect only sanitized receipts and reconcile before retry\n",
    );
    process.exitCode = 1;
  }
}
