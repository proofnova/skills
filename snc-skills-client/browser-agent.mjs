// A browser task or test from the command prompt: the configured model reads the page (address, title,
// visible text, numbered controls) and answers with one JSON action at a time; the app carries it out in
// the work browser. JSON in plain text works with both wire_api chat and responses, without tool calls.
import {randomUUID} from 'node:crypto';

const maxSteps = 15;
const keep = 6;
const instructions = `You operate a real web browser for the user to finish a task or run a test.
Each turn you get the current page: URL, title, visible text and numbered interactive elements.
Answer with exactly one JSON object and nothing else:
{"thought":"what you are doing and why, one short Korean sentence",
 "action":"navigate|click|type|press|scroll|back|wait|done",
 "url":"https://... (navigate)", "id":3 (click/type), "text":"... (type)", "submit":true (type: press Enter after),
 "key":"Enter|Tab|Escape|ArrowDown|ArrowUp|PageDown|PageUp (press)", "direction":"down|up (scroll)",
 "result":"pass|fail|info (done)", "summary":"Korean summary for done: what was checked, what happened, and the outcome",
 "evidence":"for done: a short piece of text copied exactly from the current page that shows the result"}
Rules: use only element numbers from the latest page; elements are listed on-screen first, and where:"below" ones are further down (clicking scrolls to them). One action per answer. Check the page after each action.
For a test, verify what the user asked and finish with done and result pass or fail with evidence from the page.
Never type passwords, payment or personal data; stop with done and explain if they are needed.
Do every part of the task, in order. When it says to open, enter or click a result or link (열어, 들어가, 클릭), click that
link (a search result title, not a widget or ad) and read the page it opens before you answer about it.
Before done, check that each requested step was carried out; if one was not, do it first.
Finish with done as soon as the task is complete or cannot continue.
Work like the SNC Desktop Agent: stay within the task (scope), read the page before each action (observe), one meaningful
input at a time (interact), finish only with evidence the page shows (verify), and when an action fails, read the page
again and try another way instead of repeating it (recovery).
If the page is about:blank and the task gives no address, navigate to the address the task implies or finish with done asking for it.`;

const labels = {navigate:'이동',click:'클릭',type:'입력',press:'키 입력',scroll:'스크롤',back:'뒤로',wait:'대기',done:'완료'};

// Real models wrap the JSON in reasoning (<think>…</think>), prose or code fences and use other names for the
// same things; each balanced {...} is tried and the fields are normalized.
const aliases = {goto:'navigate',open:'navigate',visit:'navigate',go:'navigate',load:'navigate',
  fill:'type',input:'type',enter:'type',write:'type',type_text:'type',search:'type',
  tap:'click',press_button:'click',select:'click',choose:'click',
  key:'press',keypress:'press',hotkey:'press',
  scroll_down:'scroll',scroll_up:'scroll',go_back:'back',
  finish:'done',complete:'done',completed:'done',stop:'done',end:'done',answer:'done',report:'done',
  이동:'navigate',클릭:'click',입력:'type',완료:'done',스크롤:'scroll',대기:'wait'};
export function objects(text) {
  const found = [];
  for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{',start+1)) {
    let depth = 0, quote = false, escaped = false;
    for (let index = start; index < text.length; index++) {
      const char = text[index];
      if (quote) { if (escaped) escaped = false; else if (char === '\\') escaped = true; else if (char === '"') quote = false; continue; }
      if (char === '"') quote = true;
      else if (char === '{') depth++;
      else if (char === '}' && --depth === 0) { found.push(text.slice(start,index+1)); break; }
    }
  }
  return found;
}
export function parseAction(text) {
  if (typeof text !== 'string') return null;
  const body = text.replace(/<think>[\s\S]*?<\/think>/giu,'').replace(/<think>[\s\S]*$/iu,'');
  for (const candidate of objects(body)) {
    let value;
    try { value = JSON.parse(candidate); } catch { continue; }
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const raw = String(value.action ?? value.type ?? value.command ?? '').trim().toLowerCase().replace(/[\s-]+/gu,'_');
    const action = Object.hasOwn(labels,raw) ? raw : aliases[raw];
    if (!action) continue;
    const id = Number(value.id ?? value.element ?? value.element_id ?? value.index ?? value.ref ?? value.target);
    return {...value, action,
      ...(Number.isInteger(id) && id > 0 ? {id} : {}),
      ...(value.text ?? value.value ?? value.input ?? value.content ?? value.query) !== undefined
        ? {text:String(value.text ?? value.value ?? value.input ?? value.content ?? value.query)} : {},
      ...(value.url ?? value.href ?? value.link) ? {url:String(value.url ?? value.href ?? value.link)} : {},
      ...(value.key ?? value.keys) ? {key:String(value.key ?? value.keys)} : {},
      direction: value.direction ?? (raw === 'scroll_up' ? 'up' : 'down'),
      summary: value.summary ?? value.message ?? value.answer};
  }
  return null;
}

export function describeAction(action) {
  const name = labels[action.action];
  if (action.action === 'navigate') return `${name} · ${action.url}`;
  if (action.action === 'click') return `${name} · ${action.id}번 요소`;
  if (action.action === 'type') return `${name} · ${action.id}번 요소에 "${String(action.text ?? '').slice(0,60)}"${action.submit ? ' 후 Enter' : ''}`;
  if (action.action === 'press') return `${name} · ${action.key}`;
  if (action.action === 'scroll') return `${name} · ${action.direction === 'up' ? '위로' : '아래로'}`;
  return name;
}

// Verify (snc-desktop-verify): a pass names text the page really shows. Spacing and case do not count.
const plain = text => String(text ?? '').replace(/\s+/gu,' ').trim().toLowerCase();
export function evidenceOnPage(evidence,page) {
  const wanted = plain(evidence).replace(/^["'“”‘’]+|["'“”‘’]+$/gu,'');
  if (wanted.length < 2) return false;
  return [page?.text,page?.title,page?.url,...(page?.elements ?? []).map(item=>item.name)].some(text=>plain(text).includes(wanted));
}
const agentOf = run => run.agent ? {name:run.agent.name,color:run.agent.color} : undefined;
const tabOf = run => run.tab ? {tab:run.tab} : {};

const pageMessage = page => JSON.stringify({url:page.url,title:page.title,scroll:page.scroll,text:page.text,elements:page.elements});

/** browser(action,input) is the agent browser's request(); each run gets connection(), the configured model or null. */
export function createBrowserAgent({browser}) {
  const runs = new Map();

  async function loop(run) {
    const {browserId} = run;
    const history = [];
    let failures = 0;
    try {
      const model = await run.connection();
      if (!model) throw new Error('설정에서 AI API를 먼저 등록하세요.');
      for (let step = 1; step <= maxSteps; step++) {
        if (run.controller.signal.aborted) { run.status = 'STOPPED'; return; }
        run.phase = 'READING';
        // Right after a navigation the tab can be missing from the list for a moment; read again shortly.
        let page;
        for (let attempt = 0; ; attempt++) {
          try { page = await browser('inspect',{browserId,...tabOf(run)}); break; }
          catch (error) { if (attempt >= 6 || run.controller.signal.aborted) throw error; await new Promise(resolve=>setTimeout(resolve,500)); }
        }
        if (page?.removed) throw new Error('작업 브라우저가 닫혔습니다.');
        // Older turns are summarized so the conversation stays small on long tasks.
        const earlier = history.slice(0,-keep).map(item=>`${item.step}. ${item.label} → ${item.outcome}`);
        const messages = [{role:'system',content:instructions},
          {role:'user',content:'Task: '+run.goal+(earlier.length ? '\nEarlier steps:\n'+earlier.join('\n') : '')}];
        for (const item of history.slice(-keep)) messages.push({role:'assistant',content:item.raw},{role:'user',content:'Result: '+item.outcome});
        // Recovery (snc-desktop-recovery): after failed actions the next turn is told to change course.
        if (failures >= 2) messages.push({role:'user',content:`Recovery: the last ${failures} actions failed. Read the page below again, then choose a different element, scroll, go back or navigate; do not repeat the failed action.`});
        messages.push({role:'user',content:'Current page:\n'+pageMessage(page)});
        run.phase = 'THINKING';
        // One browser step is a short answer: fewer retries and a shorter wait than a full answer.
        const ask = list => (model.step ?? model.send)({messages:list,signal:run.controller.signal});
        let reply = await ask(messages);
        let action = parseAction(reply.content);
        // An unreadable answer is asked again once. So is an empty one (a reasoning model can spend its whole output
        // on thinking about a long page), with a reminder to keep it short.
        if (!action && !reply.error) {
          reply = await ask([...messages,{role:'assistant',content:String(reply.content ?? '').slice(0,4000)},
            {role:'user',content:'Answer with only the JSON object described above, for example {"thought":"...","action":"click","id":3}.'}]);
          action = parseAction(reply.content);
        } else if (!action && reply.error === 'PROVIDER_EMPTY_OUTPUT' && !run.controller.signal.aborted) {
          reply = await ask([...messages,{role:'user',content:'Your last answer was empty. Decide quickly and answer with only the JSON object, for example {"thought":"...","action":"click","id":3}.'}]);
          action = parseAction(reply.content);
        }
        if (run.controller.signal.aborted) { run.status = 'STOPPED'; return; }
        if (!action) throw new Error(reply.error ? 'AI API 요청이 실패했습니다: '+reply.error
          : 'AI 응답에서 브라우저 동작을 읽지 못했습니다. 받은 응답: '+String(reply.content ?? '').replace(/\s+/gu,' ').slice(0,200));
        const entry = {step,thought:String(action.thought ?? '').slice(0,300),label:describeAction(action),url:page.url,title:page.title};
        run.steps.push(entry);
        if (action.action === 'done') {
          const result = ['pass','fail'].includes(action.result) ? action.result : 'info';
          const evidence = String(action.evidence ?? '').trim().slice(0,300);
          if (result === 'pass') {
            run.verified = evidenceOnPage(evidence,page);
            // A pass without evidence on the page is sent back once to check the page.
            if (!run.verified && !run.verifyAsked && step < maxSteps) {
              run.verifyAsked = true;
              entry.outcome = '검증 필요';
              history.push({step,label:entry.label,raw:JSON.stringify(action),
                outcome:`Verification failed: the evidence ${evidence ? JSON.stringify(evidence)+' is not on the current page' : 'is missing'}. Check the page: if the task is done, answer done again with evidence copied exactly from the page text; otherwise continue the task.`});
              continue;
            }
            if (run.verified) run.evidence = evidence;
          }
          run.result = result;
          run.summary = String(action.summary ?? action.thought ?? '').slice(0,4000);
          entry.outcome = '완료';
          run.status = 'COMPLETED';
          return;
        }
        run.phase = 'ACTING';
        try {
          await browser('act',{browserId,...tabOf(run),agent:agentOf(run),kind:action.action,id:action.id,text:action.text,submit:Boolean(action.submit),
            key:action.key,direction:action.direction,url:action.url});
          entry.outcome = '성공';
          failures = 0;
        } catch (error) {
          entry.outcome = '실패: '+error.message;
          failures++;
          if (failures >= 2) run.recoveries = (run.recoveries ?? 0) + 1;
          if (failures >= 4) throw new Error(`동작이 ${failures}번 연속 실패해 멈췄습니다: ${error.message}`);
        }
        history.push({step,label:entry.label,raw:JSON.stringify(action),outcome:entry.outcome});
      }
      run.result = 'info';
      run.summary = `최대 ${maxSteps}단계까지 진행했습니다. 남은 작업을 나눠서 다시 지시하세요.`;
      run.status = 'COMPLETED';
    } catch (error) {
      if (run.controller.signal.aborted) { run.status = 'STOPPED'; return; }
      run.status = 'FAILED';
      run.error = error.message;
    } finally {
      run.phase = null;
      run.finished = Date.now();
      try {
        if (run.tab) {
          const shot = await browser('thumb',{browserId,tab:run.tab});
          if (shot?.thumb) run.capture = 'data:image/jpeg;base64,'+shot.thumb;
        } else {
          const frame = await browser('frame',{browserId});
          if (frame?.frame) run.capture = 'data:image/jpeg;base64,'+frame.frame;
        }
      } catch {}
    }
  }

  return {
    // tab and agent ({name,color}): one agent of a swarm, in its own tab with its own cursor. Agents in different
    // tabs run side by side; on the tab the preview follows, one task at a time.
    start({browserId,goal,connection,tab,agent}) {
      if (typeof browserId !== 'string' || typeof goal !== 'string' || !goal.trim() || goal.length > 4000)
        throw new Error('브라우저 작업 요청을 확인하세요.');
      if (tab !== undefined && typeof tab !== 'string') throw new Error('브라우저 작업 요청을 확인하세요.');
      if ([...runs.values()].some(run=>run.status === 'RUNNING' && run.browserId === browserId && (run.tab ?? null) === (tab ?? null)))
        throw new Error('다른 브라우저 작업이 진행 중입니다.');
      for (const [id,run] of runs) if (run.finished && Date.now()-run.finished > 30*60*1000) runs.delete(id);
      const id = randomUUID();
      const run = {id,browserId,connection,goal:goal.trim(),status:'RUNNING',phase:'READING',steps:[],controller:new AbortController(),started:Date.now(),
        ...(tab ? {tab} : {}),...(agent?.name ? {agent:{name:String(agent.name).slice(0,40),color:agent.color}} : {})};
      runs.set(id,run);
      void loop(run);
      return {id};
    },
    status({id}) {
      const run = runs.get(id);
      if (!run) throw new Error('브라우저 작업을 찾지 못했습니다.');
      const {controller,browserId,connection,...visible} = run;
      return visible;
    },
    stop({id}) {
      const run = runs.get(id);
      if (run?.status === 'RUNNING') run.controller.abort();
      return {stopped:true};
    },
  };
}
