// 학습: what work taught that is worth reusing — how a project builds and is tested, a convention, a cause and its fix,
// what the user prefers. Codex saves a lesson while it works (save_lesson); the user adds, edits and removes them on
// the 업무·프로젝트·직원 pages. When work starts again for the same 업무·프로젝트·직원 or in the same work folder, the
// lessons that fit the request go to Codex with it, so it does not have to find the same thing out again.
//
// Kept on this PC per account (the work and its folders are this PC's), at most 1000.
// A lesson belongs to one place:
// - scope {type: 'business'|'employee'|'project', id, name}: a 업무·직원·프로젝트, used for work for it;
// - folder: a work folder, used for work in it (or in a folder inside it);
// - neither: everywhere (the user's general preferences).
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, readFile, rename, unlink, writeFile} from 'node:fs/promises';
import path from 'node:path';

const kinds = ['business', 'employee', 'project'];
const most = 1000;
const longest = 600;

const clean = text => String(text ?? '').replace(/\s+/gu, ' ').trim();
const same = text => clean(text).toLowerCase().replace(/[.!?。…\s]+$/u, '');
export function validScope(scope) {
  if (!scope) return null;
  if (!kinds.includes(scope.type) || typeof scope.id !== 'string' || !scope.id || scope.id.length > 160) return null;
  return {type: scope.type, id: scope.id, name: clean(scope.name).slice(0, 160) || scope.id};
}
const scopeKey = scope => scope ? scope.type + ':' + scope.id : '';
const inside = (folder, other) => {
  if (!folder || !other) return false;
  const relative = path.relative(folder, other);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};
// Words of a request (Korean and English, 2 letters or more) to find the lessons that fit it.
const words = text => new Set((String(text ?? '').toLowerCase().match(/[\p{L}\p{N}_./-]{2,}/gu) ?? []).slice(0, 400));

export function createLessons({directory, account = () => ''}) {
  const fileOf = () => path.join(directory, 'lessons-' + createHash('sha256').update(String(account())).digest('hex').slice(0, 16) + '.json');
  let queue = Promise.resolve();
  async function read() {
    try {
      const value = JSON.parse(await readFile(fileOf(), 'utf8'));
      return Array.isArray(value?.lessons) ? value.lessons : [];
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }
  async function write(lessons) {
    await mkdir(directory, {recursive: true, mode: 0o700});
    const target = fileOf(), temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify({version: 1, lessons}), {flag: 'wx', mode: 0o600});
      await rename(temporary, target);
    } finally { await unlink(temporary).catch(() => {}); }
  }
  // Changes one after another (Codex may save while the user edits).
  const change = fn => { const next = queue.catch(() => {}).then(async () => { const lessons = await read(); const result = await fn(lessons); await write(lessons); return result; }); queue = next; return next; };
  const shown = lesson => ({id: lesson.id, text: lesson.text, scope: lesson.scope ?? null, folder: lesson.folder ?? null, source: lesson.source ?? null,
    created: lesson.created, updated: lesson.updated ?? lesson.created, uses: lesson.uses ?? 0, usedAt: lesson.usedAt ?? null, by: lesson.by ?? 'codex'});

  return {
    // The lessons of one place: a 업무·직원·프로젝트 (scope), a folder, or (neither) every lesson; newest first.
    async list({scope, folder} = {}) {
      const wanted = validScope(scope);
      const lessons = await read();
      return lessons.filter(lesson => wanted ? scopeKey(lesson.scope) === scopeKey(wanted) : folder ? lesson.folder === folder : true)
        .sort((a, b) => (b.updated ?? b.created) - (a.updated ?? a.created)).map(shown);
    },
    // Saved once: the same text for the same place again only makes the lesson newer.
    async add({text, scope, folder, source, by = 'codex'}) {
      const value = clean(text).slice(0, longest);
      if (value.length < 4) throw new Error('배운 내용을 한두 문장으로 적으세요.');
      const place = validScope(scope);
      const where = place ? null : (typeof folder === 'string' && folder ? folder : null);
      return change(lessons => {
        const existing = lessons.find(lesson => scopeKey(lesson.scope) === scopeKey(place) && (lesson.folder ?? null) === where && same(lesson.text) === same(value));
        const now = Date.now();
        if (existing) { existing.updated = now; return shown(existing); }
        const lesson = {id: randomUUID(), text: value, ...(place ? {scope: place} : {}), ...(where ? {folder: where} : {}), created: now, uses: 0, by: by === 'user' ? 'user' : 'codex',
          ...(source ? {source: {runId: String(source.runId ?? '').slice(0, 80), request: clean(source.request).slice(0, 200)}} : {})};
        lessons.push(lesson);
        // The oldest unused ones go first when there are too many.
        if (lessons.length > most) {
          lessons.sort((a, b) => (b.usedAt ?? b.updated ?? b.created) - (a.usedAt ?? a.updated ?? a.created));
          lessons.length = most;
        }
        return shown(lesson);
      });
    },
    async update({id, text}) {
      const value = clean(text).slice(0, longest);
      if (value.length < 4) throw new Error('배운 내용을 한두 문장으로 적으세요.');
      return change(lessons => {
        const lesson = lessons.find(item => item.id === id);
        if (!lesson) throw new Error('학습을 찾지 못했습니다. 목록을 새로고침하세요.');
        Object.assign(lesson, {text: value, updated: Date.now(), by: 'user'});
        return shown(lesson);
      });
    },
    remove({id}) {
      return change(lessons => {
        const index = lessons.findIndex(item => item.id === id);
        if (index >= 0) lessons.splice(index, 1);
        return {removed: index >= 0};
      });
    },
    // The lessons for work starting now: its 업무·직원·프로젝트's, its folder's (or a folder around it) and the general
    // ones, those sharing words with the request first, then the most recently useful; at most `limit`. They are
    // marked used (so they stay when there are too many).
    relevant({scope, folder, goal, limit = 12}) {
      const place = validScope(scope);
      const asked = words(goal);
      return change(lessons => {
        const fits = lessons.filter(lesson => lesson.scope ? place && scopeKey(lesson.scope) === scopeKey(place)
          : lesson.folder ? inside(lesson.folder, folder) : true);
        const score = lesson => {
          let shared = 0;
          for (const word of words(lesson.text)) if (asked.has(word)) shared++;
          return shared * 10 + (lesson.scope ? 3 : lesson.folder ? 2 : 0) + Math.min(5, lesson.uses ?? 0) * 0.2;
        };
        const chosen = fits.map(lesson => ({lesson, score: score(lesson), at: lesson.usedAt ?? lesson.updated ?? lesson.created}))
          .sort((a, b) => b.score - a.score || b.at - a.at).slice(0, limit).map(item => item.lesson);
        const now = Date.now();
        for (const lesson of chosen) { lesson.uses = (lesson.uses ?? 0) + 1; lesson.usedAt = now; }
        return chosen.map(shown);
      });
    },
  };
}

// The lessons as Codex gets them: one line each, with where they apply.
export function lessonsText(lessons) {
  return lessons.map(lesson => `- ${lesson.text}${lesson.scope ? ` (${({business: '업무', employee: '직원', project: '프로젝트'})[lesson.scope.type]} ${lesson.scope.name})` : lesson.folder ? ' (이 작업 폴더)' : ''}`).join('\n');
}
