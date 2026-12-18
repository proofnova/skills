import assert from 'node:assert/strict';
import test from 'node:test';
import {isEvent, kindOf} from '../web/toast.mjs';

// What pops up at the top: results and errors, not lines saying something is going on.
test('events pop up with how they went; progress lines do not', () => {
  for (const going of ['Pull 하는 중…', 'Codex에 보내는 중', 'Commit 중…', '파일 변경점 확인 중…', '', '  ', null])
    assert.equal(isEvent(going), false, String(going));
  for (const event of ['origin/main에서 Commit 2개를 가져왔습니다.', '이미 최신입니다 (origin/main).', '대기열에 넣었습니다. 지금 작업이 끝나면 이어서 보냅니다.',
    '원격 저장소 인증에 실패했습니다.\nfatal: Authentication failed'])
    assert.equal(isEvent(event), true, event);
  assert.equal(kindOf('origin/main에서 Commit 2개를 가져왔습니다.'), 'success');
  assert.equal(kindOf('이미 최신입니다 (origin/main).'), 'success');
  assert.equal(kindOf('main에 Commit했습니다: 로그인 수정'), 'success');
  assert.equal(kindOf('원격에 이 브랜치에 없는 Commit이 있어 Push가 거부되었습니다.'), 'error');
  assert.equal(kindOf('Commit할 변경이 없습니다.'), 'error');
  assert.equal(kindOf('가져온 Commit과 이 브랜치의 Commit이 충돌했습니다.'), 'error');
  assert.equal(kindOf('브라우저에서 열었습니다.'), 'success');
});
