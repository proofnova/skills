// Mouse swarm (multi-cursor AI agents): several Codex agents at once in the SNC work browser. Each agent gets its
// own tab and its own named, colored cursor, so the user can tell them apart, and is a Codex of its own with only the
// browser tools of its tab (runAgent, from the work agent). The swarm opens the tabs, starts the agents side by side,
// keeps a small live picture of each tab, checks each one's evidence on its page and gathers their results.
import {randomUUID} from 'node:crypto';
import {pointerColors} from './agent-browser-pointer.mjs';

export const maxAgents = 4;
const letters = ['A', 'B', 'C', 'D'];

// The tasks as Codex gives them: strings or {name, task}. At most four, each its own work.
export function swarmTasks(value) {
  const list = (Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\n+/u) : [])
    .map(item => typeof item === 'string' ? {task: item} : item && typeof item === 'object'
      ? {name: item.name ?? item.agent ?? item.title, task: item.task ?? item.goal ?? item.instruction ?? item.text} : null)
    .filter(item => item && typeof item.task === 'string' && item.task.trim());
  if (!list.length) throw new Error('멀티 커서 작업에 나눌 일을 하나 이상 지정하세요.');
  if (list.length > maxAgents) throw new Error(`멀티 커서 작업은 한 번에 ${maxAgents}개까지입니다. 나머지는 다음 묶음으로 보내세요.`);
  return list.map((item, index) => ({
    name: String(item.name ?? '').replace(/\s+/gu, ' ').trim().slice(0, 24) || '에이전트 ' + letters[index],
    color: pointerColors[index % pointerColors.length],
    task: item.task.trim().slice(0, 4000),
  }));
}

// Whether the text an agent gives as evidence is on its page (spacing, quotes and case aside).
const plain = text => String(text ?? '').normalize('NFC').toLowerCase().replace(/["'“”‘’`]/gu, '').replace(/\s+/gu, ' ').trim();
export function evidenceOnPage(evidence, page) {
  const wanted = plain(evidence);
  if (!wanted || !page) return false;
  const shown = plain([page.text, page.title, page.url, ...(page.elements ?? []).map(item => item?.name)].join('\n'));
  return shown.includes(wanted);
}

// The agent's last answer as {result, summary, evidence}: JSON (bare or fenced) or, failing that, its words.
export function agentResult(text) {
  const body = String(text ?? '').trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/u.exec(body)?.[1];
  for (const candidate of [fenced, body, /\{[\s\S]*\}/u.exec(body)?.[0]]) {
    if (!candidate) continue;
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === 'object' && !Array.isArray(value))
        return {result: ['pass', 'fail', 'info'].includes(value.result) ? value.result : 'info', summary: String(value.summary ?? '').slice(0, 4000),
          evidence: String(value.evidence ?? '').slice(0, 400)};
    } catch {}
  }
  return {result: 'info', summary: body.slice(0, 4000), evidence: ''};
}

const finished = status => status && status !== 'RUNNING' && status !== 'STARTING';

/**
 * browser(action, input) is the agent browser's request(). start's runAgent({browserId, tab, agent, task, signal,
 * onStep, onPhase}) runs one agent (a Codex of its own) and resolves with its last answer's text.
 */
export function createMouseSwarm({browser, thumbEvery = 1500}) {
  const swarms = new Map();
  // Tabs a finished swarm leaves open (to look at) until the next swarm in the same browser.
  const leftTabs = new Map();

  function agentView(agent) {
    const steps = agent.steps;
    const last = steps.at(-1);
    const line = step => `${step.step}. ${step.label}${step.outcome ? ' → ' + step.outcome : ''}`;
    return {name: agent.name, color: agent.color, task: agent.task, tab: agent.tab,
      status: agent.status, phase: agent.status === 'RUNNING' ? agent.phase : null, steps: steps.length,
      label: last ? line(last) : '', thought: agent.thought ?? '', url: last?.url ?? '', result: agent.result ?? null, summary: agent.summary ?? '',
      verified: agent.verified ?? null, evidence: agent.evidence ?? '', recoveries: steps.filter(step => step.failed).length,
      error: agent.error ?? null, thumb: agent.thumb ?? null, stamp: agent.stamp ?? 0,
      screen: agent.screen ?? null, cursor: agent.cursor ?? null, history: steps.map(line)};
  }

  async function runOne(swarm, agent, runAgent) {
    agent.status = 'RUNNING';
    agent.phase = 'THINKING';
    try {
      const text = await runAgent({browserId: swarm.browserId, tab: agent.tab, agent: {name: agent.name, color: agent.color}, task: agent.task,
        signal: swarm.controller.signal,
        onStep: step => { agent.steps.push({step: agent.steps.length + 1, ...step}); return agent.steps.at(-1); },
        onPhase: (phase, thought) => { agent.phase = phase; if (thought) agent.thought = String(thought).slice(0, 400); }});
      if (swarm.controller.signal.aborted) { agent.status = 'STOPPED'; return; }
      Object.assign(agent, agentResult(text));
      // A pass counts as checked only when its evidence is on the agent's page now.
      if (agent.result === 'pass') {
        const page = await browser('inspect', {browserId: swarm.browserId, tab: agent.tab}).catch(() => null);
        agent.verified = evidenceOnPage(agent.evidence, page);
      }
      agent.status = 'COMPLETED';
    } catch (error) {
      agent.status = swarm.controller.signal.aborted ? 'STOPPED' : 'FAILED';
      agent.error = error.message;
    }
  }

  async function watch(swarm) {
    for (;;) {
      // The pictures: running agents' tabs, and each one's tab once more when it finishes.
      await Promise.all(swarm.agents.map(async agent => {
        if (!agent.tab || (finished(agent.status) && agent.final)) return;
        if (finished(agent.status)) agent.final = true;
        try {
          const shot = await browser('thumb', {browserId: swarm.browserId, tab: agent.tab});
          if (shot?.thumb) {
            agent.thumb = 'data:image/jpeg;base64,' + shot.thumb;
            agent.stamp = Date.now();
            agent.screen = shot.width > 0 && shot.height > 0 ? {width: shot.width, height: shot.height} : null;
            agent.cursor = agent.screen && shot.cursor ? {x: Math.min(1, Math.max(0, shot.cursor.x / shot.width)),
              y: Math.min(1, Math.max(0, shot.cursor.y / shot.height))} : null;
          }
        } catch {}
      }));
      if (swarm.agents.every(agent => finished(agent.status) && (agent.final || !agent.tab))) break;
      await new Promise(resolve => setTimeout(resolve, thumbEvery));
    }
    swarm.status = swarm.controller.signal.aborted ? 'STOPPED'
      : swarm.agents.every(agent => agent.status === 'FAILED') ? 'FAILED' : 'COMPLETED';
    swarm.finished = Date.now();
    leftTabs.set(swarm.browserId, swarm.agents.map(agent => agent.tab).filter(Boolean));
  }

  return {
    async start({browserId, tasks, runAgent}) {
      if (typeof browserId !== 'string' || typeof runAgent !== 'function') throw new Error('멀티 커서 작업 요청을 확인하세요.');
      const list = swarmTasks(tasks);
      if ([...swarms.values()].some(swarm => swarm.status === 'RUNNING' && swarm.browserId === browserId))
        throw new Error('이 브라우저에서 다른 멀티 커서 작업이 진행 중입니다.');
      for (const [id, swarm] of swarms) if (swarm.finished && Date.now() - swarm.finished > 30 * 60 * 1000) swarms.delete(id);
      for (const tab of leftTabs.get(browserId) ?? []) await browser('close-tab', {browserId, tab}).catch(() => {});
      leftTabs.delete(browserId);
      const id = randomUUID();
      const swarm = {id, browserId, status: 'RUNNING', started: Date.now(), controller: new AbortController(),
        agents: list.map(item => ({...item, status: 'STARTING', steps: []}))};
      swarms.set(id, swarm);
      // Each agent in its own tab, opened in order; then they all work at once.
      for (const agent of swarm.agents) {
        try { agent.tab = (await browser('open-tab', {browserId})).tab; }
        catch (error) { agent.status = 'FAILED'; agent.error = error.message; }
      }
      if (swarm.agents.every(agent => agent.status === 'FAILED')) {
        swarm.status = 'FAILED';
        swarm.finished = Date.now();
        throw new Error('멀티 커서 작업을 시작하지 못했습니다: ' + swarm.agents[0].error);
      }
      for (const agent of swarm.agents) if (agent.tab) void runOne(swarm, agent, runAgent);
      void watch(swarm);
      return {id};
    },
    status({id}) {
      const swarm = swarms.get(id);
      if (!swarm) throw new Error('멀티 커서 작업을 찾지 못했습니다.');
      return {id, browserId: swarm.browserId, status: swarm.status, started: swarm.started, finished: swarm.finished ?? null,
        agents: swarm.agents.map(agentView)};
    },
    stop({id}) {
      const swarm = swarms.get(id);
      if (swarm?.status === 'RUNNING') swarm.controller.abort();
      return {stopped: true};
    },
  };
}

// The swarm's result as one report: each agent's outcome, its evidence and its steps.
export function swarmReport(state) {
  const marks = {pass: '통과', fail: '실패', info: '정보'};
  const lines = state.agents.map(agent => {
    const outcome = agent.status === 'FAILED' ? '실패: ' + (agent.error ?? '') : agent.status === 'STOPPED' ? '중지됨'
      : marks[agent.result] ?? agent.result ?? agent.status;
    const verified = agent.result === 'pass' ? (agent.verified ? ` · 화면 근거 확인: "${agent.evidence}"` : ' · 화면 근거 미확인') : '';
    return `## ${agent.name} — ${outcome}${verified}\n할 일: ${agent.task}\n${agent.summary || ''}${agent.recoveries ? `\n실패 후 다시 시도 ${agent.recoveries}번` : ''}\n단계:\n${agent.history.join('\n')}`;
  });
  return `멀티 커서 작업 ${state.agents.length}개 (${state.status})\n\n` + lines.join('\n\n');
}
