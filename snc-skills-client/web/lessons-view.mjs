// 학습 패널: on the 업무·프로젝트·직원 pages, what work for the chosen one taught (lessons.mjs) — saved by Codex while
// it worked, or added by the user. Codex gets them again when work for the same 업무·프로젝트·직원 starts. Each can be
// edited or removed; a new one is added with 학습 추가.
import {announce} from './toast.mjs';

const kinds = {business: '업무', employee: '직원', project: '프로젝트'};
const when = at => { try { return new Date(at).toLocaleDateString('ko-KR', {month: 'short', day: 'numeric'}); } catch { return ''; } };

export function createLessonsPanel({document, post}) {
  const make = (tag, text, className) => { const element = document.createElement(tag); if (text !== undefined && text !== null) element.textContent = text; if (className) element.className = className; return element; };
  const button = (label, onClick, className = 'lessons-button') => { const element = make('button', label, className); element.type = 'button'; element.addEventListener('click', onClick); return element; };
  const panel = make('details', null, 'lessons-panel');
  panel.open = true;
  const summary = make('summary', null, 'lessons-summary');
  const title = make('span', '학습', 'lessons-title');
  const count = make('b', '', 'lessons-count');
  summary.append(title, count);
  const intro = make('p', '', 'lessons-intro');
  const note = make('p', '', 'lessons-note');
  note.setAttribute('role', 'status');
  const list = make('ul', null, 'lessons-list');
  const form = make('form', null, 'lessons-form');
  form.hidden = true;
  const field = make('textarea');
  field.rows = 2;
  field.maxLength = 600;
  field.setAttribute('aria-label', '배운 내용');
  field.placeholder = '예: 테스트는 npm test -- --runInBand로 돌린다. 결제 모듈은 src/pay 아래에 있다.';
  const save = make('button', '저장', 'lessons-button lessons-primary');
  save.type = 'submit';
  form.append(field, save, button('취소', () => { form.hidden = true; field.value = ''; }));
  const add = button('학습 추가', () => { form.hidden = false; field.focus(); }, 'lessons-button lessons-add');
  panel.append(summary, intro, add, form, list, note);

  let target = null, lessons = [], sequence = 0;
  const label = () => target ? `${kinds[target.type] ?? '업무'} 「${target.name ?? target.id}」` : '';
  function draw() {
    count.textContent = lessons.length ? String(lessons.length) : '';
    intro.textContent = `${label()} 작업에서 배운 것입니다. 이 ${({business: '업무로', employee: '직원으로', project: '프로젝트로'})[target?.type] ?? '업무로'} 작업을 시작하면 Codex가 맞는 것을 골라 다시 씁니다.`;
    list.replaceChildren(...lessons.map(item));
    if (!lessons.length) list.append(make('li', '아직 학습이 없습니다. 작업하면서 Codex가 다시 쓸 만한 것(빌드·테스트 방법, 규칙, 문제와 해결, 선호)을 여기에 남깁니다. 직접 추가할 수도 있습니다.', 'lessons-empty'));
  }
  function item(lesson) {
    const row = make('li', null, 'lessons-item');
    const text = make('p', lesson.text, 'lessons-text');
    const meta = make('small', [lesson.by === 'user' ? '직접 추가' : 'Codex가 배움', when(lesson.updated ?? lesson.created),
      lesson.uses ? `${lesson.uses}번 사용` : '', lesson.source?.request ? `「${lesson.source.request.slice(0, 60)}」 작업에서` : ''].filter(Boolean).join(' · '), 'lessons-meta');
    const actions = make('span', null, 'lessons-actions');
    const edit = button('수정', () => {
      const area = make('textarea');
      area.rows = 2; area.maxLength = 600; area.value = lesson.text;
      area.setAttribute('aria-label', '학습 수정');
      const keep = button('저장', async () => {
        try { const saved = await post('/api/lessons/update', {id: lesson.id, text: area.value}); Object.assign(lesson, saved); announce(note, '학습을 고쳤습니다.'); draw(); }
        catch (error) { announce(note, error.message); }
      }, 'lessons-button lessons-primary');
      row.replaceChildren(area, make('span', null, 'lessons-actions'));
      row.lastChild.append(keep, button('취소', draw));
      area.focus();
    });
    const remove = button('삭제', () => {
      // Asked once more in the row.
      actions.replaceChildren(make('span', '지울까요?', 'lessons-confirm'), button('지우기', async () => {
        try { await post('/api/lessons/remove', {id: lesson.id}); lessons = lessons.filter(other => other.id !== lesson.id); announce(note, '학습을 지웠습니다.'); draw(); }
        catch (error) { announce(note, error.message); }
      }, 'lessons-button lessons-danger'), button('취소', draw));
    });
    actions.append(edit, remove);
    row.append(text, meta, actions);
    return row;
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!target) return;
    save.disabled = true;
    try {
      const saved = await post('/api/lessons/add', {text: field.value, scope: target});
      lessons = [saved, ...lessons.filter(lesson => lesson.id !== saved.id)];
      field.value = ''; form.hidden = true;
      announce(note, '학습을 저장했습니다. 다음 작업부터 Codex가 씁니다.');
      draw();
    } catch (error) { announce(note, error.message); }
    finally { save.disabled = false; }
  });
  // Codex saved lessons in a run that just ended: read again when they may be this panel's.
  document.defaultView?.addEventListener('snc-lessons-changed', event => {
    const saved = event.detail?.target;
    if (target && (!saved || (saved.type === target.type && saved.id === target.id))) void reload();
  });
  async function reload() {
    const mine = ++sequence;
    try {
      const result = await post('/api/lessons/list', {scope: target});
      if (mine !== sequence) return;
      lessons = result.lessons ?? [];
      draw();
    } catch (error) { if (mine === sequence) note.textContent = error.message; }
  }
  return {
    element: panel,
    // Shows the lessons of a 업무·직원·프로젝트 ({type, id, name}); null hides the panel.
    async show(next) {
      target = next?.type && next.id ? next : null;
      panel.hidden = !target;
      if (!target) return;
      const mine = ++sequence;
      lessons = [];
      draw();
      if (mine === sequence) await reload();
    },
  };
}
