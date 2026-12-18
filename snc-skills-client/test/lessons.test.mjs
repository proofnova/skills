import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createLessons, lessonsText} from '../lessons.mjs';

// 학습: lessons belong to a 업무·직원·프로젝트, a work folder or everywhere, and the ones for work starting now are
// those of its place, those that share words with the request first.
test('lessons are kept per 업무·직원·프로젝트, folder or everywhere and come back for work there', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'snc-lessons-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  let who = 'account-a';
  const lessons = createLessons({directory, account: () => who});
  const pay = {type: 'business', id: 'pay', name: '결제 업무'}, kim = {type: 'employee', id: 'kim', name: '김 대리'};
  const project = path.join(directory, 'work', 'app');
  await lessons.add({text: '결제 테스트는 npm run test:pay로 돌린다.', scope: pay, source: {runId: 'r1', request: '결제 테스트'}});
  await lessons.add({text: '김 대리는 보고서를 표로 받길 원한다.', scope: kim});
  await lessons.add({text: '이 저장소의 빌드는 make build다.', folder: project});
  await lessons.add({text: '답은 한국어로, 짧게.', by: 'user'});
  // Saved twice: one lesson, newer.
  const again = await lessons.add({text: '결제 테스트는 npm run test:pay로 돌린다', scope: pay});
  assert.equal((await lessons.list({scope: pay})).length, 1);
  assert.equal((await lessons.list({scope: pay}))[0].id, again.id);
  await assert.rejects(lessons.add({text: ' ', scope: pay}), /한두 문장/u);
  // Work for 결제 업무 in a folder inside the project: its own, the folder's and the general one — not 김 대리's.
  const fit = await lessons.relevant({scope: pay, folder: path.join(project, 'src'), goal: '결제 테스트 고쳐줘'});
  assert.deepEqual(fit.map(lesson => lesson.text), ['결제 테스트는 npm run test:pay로 돌린다.', '이 저장소의 빌드는 make build다.', '답은 한국어로, 짧게.']);
  assert.equal(fit[0].uses, 1);
  assert.match(lessonsText(fit), /^- 결제 테스트는 npm run test:pay로 돌린다\. \(업무 결제 업무\)\n- 이 저장소의 빌드는 make build다\. \(이 작업 폴더\)\n- 답은 한국어로, 짧게\.$/u);
  // Another folder, no target: only the general lesson.
  assert.deepEqual((await lessons.relevant({folder: path.join(directory, 'other'), goal: 'x'})).map(lesson => lesson.text), ['답은 한국어로, 짧게.']);
  // Edited and removed by the user.
  const kims = await lessons.list({scope: kim});
  assert.equal((await lessons.update({id: kims[0].id, text: '김 대리는 보고서를 표와 한 줄 요약으로 받는다.'})).by, 'user');
  assert.deepEqual((await lessons.remove({id: kims[0].id})), {removed: true});
  assert.equal((await lessons.list({scope: kim})).length, 0);
  await assert.rejects(lessons.update({id: 'none', text: '아무거나 고친다'}), /찾지 못했습니다/u);
  // Another account sees none of them.
  who = 'account-b';
  assert.equal((await lessons.list({})).length, 0);
  // At most `limit`.
  for (let i = 0; i < 15; i++) await lessons.add({text: `규칙 ${i}번은 이렇다.`});
  assert.equal((await lessons.relevant({goal: 'x', limit: 12})).length, 12);
});
