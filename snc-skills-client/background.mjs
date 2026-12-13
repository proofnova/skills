// Work the app does in the background (the agent's commands, tests and builds, Codex, the local knowledge index)
// must not take the PC away from the user: it runs below normal priority, and the index's model uses a few CPU
// threads instead of every core.
import os from 'node:os';

// Below normal priority for a started process; what it starts inherits it (Linux, macOS and Windows alike).
export function gentle(child) {
  try { if (child?.pid) os.setPriority(child.pid, 10); } catch {}
  return child;
}

// CPU threads for background computation: a quarter of the cores, between 2 and 4.
export function backgroundThreads(cores = os.availableParallelism?.() ?? os.cpus().length) {
  return Math.max(2, Math.min(4, Math.floor(cores / 4)));
}

// Environment for a background Python process: Python 3.13+ (os.cpu_count, which llama.cpp and OpenViking size their
// thread pools by) and the usual math libraries see only backgroundThreads() CPUs.
export function backgroundPythonEnv(threads = backgroundThreads()) {
  const count = String(threads);
  return {PYTHON_CPU_COUNT: count, OMP_NUM_THREADS: count, OPENBLAS_NUM_THREADS: count, MKL_NUM_THREADS: count, NUMEXPR_NUM_THREADS: count};
}
