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
 "result":"pass|fail|info (done)", "summary":"Korean summary for done: what was checked, what happened, and the outcome"}
Rules: use only element numbers from the latest page. One action per answer. Check the page after each action.
For a test, verify what the user asked and finish with done and result pass or fail with evidence from the page.
Never type passwords, payment or personal data; stop with done and explain if they are needed.
Finish with done as soon as the task is complete or cannot continue.`;

const labels = {navigate:'이동',click:'클릭',type:'입력',press:'키 입력',scroll:'스크롤',back:'뒤로',wait:'대기',done:'완료'};

export function parseAction(text) {
  if (typeof text !== 'string') return null;
  const body = text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/iu,'$1');
  const start = body.indexOf('{'), end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let value;
  try { value = JSON.parse(body.slice(start,end+1)); } catch { return null; }
  if (!value || typeof value !== 'object' || !Object.hasOwn(labels,value.action)) return null;
  return value;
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

const pageMessage = page => JSON.stringify({url:page.url,title:page.title,text:page.text,elements:page.elements});

/** browser(action,input) is the agent browser's request(); each run gets connection(), the configured model or null. */
export function createBrowserAgent({browser}) {
  const runs = new Map();

  async function loop(run) {
    const {browserId} = run;
    const history = [];
    try {
      const model = await run.connection();
      if (!model) throw new Error('설정에서 AI API를 먼저 등록하세요.');
      for (let step = 1; step <= maxSteps; step++) {
        if (run.controller.signal.aborted) { run.status = 'STOPPED'; return; }
        run.phase = 'READING';
        const page = await browser('inspect',{browserId});
        if (page?.removed) throw new Error('작업 브라우저가 닫혔습니다.');
        // Older turns are summarized so the conversation stays small on long tasks.
        const earlier = history.slice(0,-keep).map(item=>`${item.step}. ${item.label} → ${item.outcome}`);
        const messages = [{role:'system',content:instructions},
          {role:'user',content:'Task: '+run.goal+(earlier.length ? '\nEarlier steps:\n'+earlier.join('\n') : '')}];
        for (const item of history.slice(-keep)) messages.push({role:'assistant',content:item.raw},{role:'user',content:'Result: '+item.outcome});
        messages.push({role:'user',content:'Current page:\n'+pageMessage(page)});
        run.phase = 'THINKING';
        let reply = await model.send({messages,signal:run.controller.signal});
        let action = parseAction(reply.content);
        if (!action && !reply.error) {
          reply = await model.send({messages:[...messages,{role:'assistant',content:String(reply.content ?? '')},
            {role:'user',content:'Answer with only the JSON object described above.'}],signal:run.controller.signal});
          action = parseAction(reply.content);
        }
        if (run.controller.signal.aborted) { run.status = 'STOPPED'; return; }
        if (!action) throw new Error(reply.error ? 'AI API 요청이 실패했습니다: '+reply.error : 'AI 응답에서 브라우저 동작을 읽지 못했습니다.');
        const entry = {step,thought:String(action.thought ?? '').slice(0,300),label:describeAction(action),url:page.url,title:page.title};
        run.steps.push(entry);
        if (action.action === 'done') {
          run.result = ['pass','fail'].includes(action.result) ? action.result : 'info';
          run.summary = String(action.summary ?? action.thought ?? '').slice(0,4000);
          entry.outcome = '완료';
          run.status = 'COMPLETED';
          return;
        }
        run.phase = 'ACTING';
        try {
          await browser('act',{browserId,kind:action.action,id:action.id,text:action.text,submit:Boolean(action.submit),
            key:action.key,direction:action.direction,url:action.url});
          entry.outcome = '성공';
        } catch (error) { entry.outcome = '실패: '+error.message; }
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
        const frame = await browser('frame',{browserId});
        if (frame?.frame) run.capture = 'data:image/jpeg;base64,'+frame.frame;
      } catch {}
    }
  }

  return {
    start({browserId,goal,connection}) {
      if (typeof browserId !== 'string' || typeof goal !== 'string' || !goal.trim() || goal.length > 4000)
        throw new Error('브라우저 작업 요청을 확인하세요.');
      if ([...runs.values()].some(run=>run.status === 'RUNNING')) throw new Error('다른 브라우저 작업이 진행 중입니다.');
      for (const [id,run] of runs) if (run.finished && Date.now()-run.finished > 30*60*1000) runs.delete(id);
      const id = randomUUID();
      const run = {id,browserId,connection,goal:goal.trim(),status:'RUNNING',phase:'READING',steps:[],controller:new AbortController(),started:Date.now()};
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
