// Mouse swarm (multi-cursor AI agents): several browser agents at once in the SNC work browser. Each agent gets
// its own tab and its own named, colored cursor, so the user can tell them apart, and works through the Desktop
// Agent stages (scope → observe → interact → verify → recovery) in browser-agent.mjs. The swarm opens the tabs,
// starts the agents side by side, keeps a small live picture of each tab and gathers their results.
import {randomUUID} from 'node:crypto';
import {pointerColors} from './agent-browser-pointer.mjs';

export const maxAgents = 4;
const letters = ['A', 'B', 'C', 'D'];

// The tasks as Codex or the work agent give them: strings or {name, task}. At most four, each its own work.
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

const finished = status => status && status !== 'RUNNING';

/** browser(action, input) is the agent browser's request(); browserAgent is createBrowserAgent's result. */
export function createMouseSwarm({browser, browserAgent, thumbEvery = 1500}) {
  const swarms = new Map();
  // Tabs a finished swarm leaves open (to look at) until the next swarm in the same browser.
  const leftTabs = new Map();

  function agentView(agent) {
    let state = {};
    try { state = agent.run ? browserAgent.status({id: agent.run}) : {}; } catch {}
    const steps = state.steps ?? [];
    const last = steps.at(-1);
    return {name: agent.name, color: agent.color, task: agent.task, tab: agent.tab,
      status: agent.error ? 'FAILED' : state.status ?? 'STARTING', phase: state.phase ?? null, steps: steps.length,
      label: last ? `${last.step}. ${last.label}${last.outcome ? ' → ' + last.outcome : ''}` : '',
      thought: last?.thought ?? '', url: last?.url ?? '', result: state.result ?? null, summary: state.summary ?? '',
      verified: state.verified ?? null, evidence: state.evidence ?? '', recoveries: state.recoveries ?? 0,
      error: agent.error ?? state.error ?? null, thumb: agent.thumb ?? null, stamp: agent.stamp ?? 0,
      screen: agent.screen ?? null, cursor: agent.cursor ?? null,
      history: steps.map(step => `${step.step}. ${step.label}${step.outcome ? ' → ' + step.outcome : ''}`)};
  }

  async function watch(swarm) {
    while (!swarm.controller.signal.aborted) {
      const views = swarm.agents.map(agentView);
      // The pictures: running agents' tabs, and each one's tab once more when it finishes.
      await Promise.all(swarm.agents.map(async (agent, index) => {
        const view = views[index];
        if (!agent.tab || (finished(view.status) && agent.final)) return;
        if (finished(view.status)) agent.final = true;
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
      if (views.every(view => finished(view.status)) && swarm.agents.every(agent => agent.final || !agent.tab)) break;
      await new Promise(resolve => setTimeout(resolve, thumbEvery));
    }
    const views = swarm.agents.map(agentView);
    swarm.status = swarm.controller.signal.aborted ? 'STOPPED'
      : views.every(view => view.status === 'FAILED') ? 'FAILED' : 'COMPLETED';
    swarm.finished = Date.now();
    leftTabs.set(swarm.browserId, swarm.agents.map(agent => agent.tab).filter(Boolean));
  }

  return {
    async start({browserId, tasks, connection}) {
      if (typeof browserId !== 'string') throw new Error('멀티 커서 작업 요청을 확인하세요.');
      const list = swarmTasks(tasks);
      if ([...swarms.values()].some(swarm => swarm.status === 'RUNNING' && swarm.browserId === browserId))
        throw new Error('이 브라우저에서 다른 멀티 커서 작업이 진행 중입니다.');
      for (const [id, swarm] of swarms) if (swarm.finished && Date.now() - swarm.finished > 30 * 60 * 1000) swarms.delete(id);
      for (const tab of leftTabs.get(browserId) ?? []) await browser('close-tab', {browserId, tab}).catch(() => {});
      leftTabs.delete(browserId);
      const id = randomUUID();
      const swarm = {id, browserId, status: 'RUNNING', started: Date.now(), controller: new AbortController(),
        agents: list.map(item => ({...item}))};
      swarms.set(id, swarm);
      // Each agent in its own tab, started one after another so the tabs open in order; then they all work at once.
      for (const agent of swarm.agents) {
        try {
          agent.tab = (await browser('open-tab', {browserId})).tab;
          agent.run = browserAgent.start({browserId, tab: agent.tab, goal: agent.task, connection,
            agent: {name: agent.name, color: agent.color}}).id;
        } catch (error) { agent.error = error.message; }
      }
      if (swarm.agents.every(agent => agent.error)) {
        swarm.status = 'FAILED';
        swarm.finished = Date.now();
        throw new Error('멀티 커서 작업을 시작하지 못했습니다: ' + swarm.agents[0].error);
      }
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
      if (swarm?.status === 'RUNNING') {
        for (const agent of swarm.agents) if (agent.run) browserAgent.stop({id: agent.run});
        swarm.controller.abort();
      }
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
    return `## ${agent.name} — ${outcome}${verified}\n할 일: ${agent.task}\n${agent.summary || ''}${agent.recoveries ? `\n복구 ${agent.recoveries}번` : ''}\n단계:\n${agent.history.join('\n')}`;
  });
  return `멀티 커서 작업 ${state.agents.length}개 (${state.status})\n\n` + lines.join('\n\n');
}
