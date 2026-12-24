// 학습한 조작 방법: how to work the company blog's write page and the messenger, learned once by Codex while it does
// the work (CSS selectors of the fields and buttons) and kept by the app, so the next time the app does it by itself
// in the work browser (blog-reader.mjs write / remove / message) in seconds, without asking Codex. When a kept way
// stops working (the pages changed), the job goes back to Codex with what failed, and Codex saves the way that works.
//   knowledge — 지식 블로그: write a post, edit a post, delete a post (a copy of a post posted twice)
//   task      — task 블로그: write a post (task, task-end), delete a post
//   messenger — 메신저: find the person by 사번, open the 1:1 chat with them, send the message there
import {mkdir, readFile, stat} from 'node:fs/promises';
import path from 'node:path';

export const recipeKinds = ['knowledge', 'task', 'messenger'];
export const recipeNames = {knowledge: '지식 블로그 글쓰기·수정·삭제', task: 'task 블로그 글쓰기·삭제', messenger: '메신저 개인 DM 보내기'};

const text = value => typeof value === 'string' && value.trim() && value.length <= 400 ? value.trim() : '';
function step(input, fields, required) {
  if (!input || typeof input !== 'object') return null;
  const out = {};
  for (const key of fields) if (text(input[key])) out[key] = text(input[key]);
  return required.every(need => need.split('|').some(key => out[key])) ? out : null;
}
// A recipe as Codex saved it, checked: only known fields, every step it has complete; null when it is not usable.
export function validRecipe(kind, input) {
  if (!input || typeof input !== 'object') return null;
  // who is needed: without it the app could not tell whose chat is open before it sends (a way kept without it is
  // learned again).
  if (kind === 'messenger') return step(input, ['open', 'search', 'searchButton', 'result', 'name', 'dm', 'who', 'input', 'frame', 'send'], ['search', 'result', 'who', 'input']);
  const page = ['open', 'button', 'title', 'body', 'frame', 'submit'];
  const write = step(input.write, page, ['open|button', 'title', 'body', 'submit']);
  if (!write) return null;
  const out = {write};
  const edit = step(input.edit, page, ['open|button', 'title', 'body', 'submit']);
  if (edit) out.edit = edit;
  const remove = step(input.delete, ['button', 'confirm'], ['button']);
  if (remove) out.delete = remove;
  return out;
}

// What Codex is asked to save, per kind.
const formats = {
  knowledge: '{"write": {"open": "글쓰기 화면 주소({board}는 게시판 주소로 바뀜, 없으면 빈 문자열)", "button": "게시판 목록 화면의 글쓰기 단추 선택자(open이 있으면 빈 문자열)", "title": "제목 칸", "body": "본문 칸(textarea 또는 편집 영역)", "frame": "본문 칸이 iframe 안이면 그 iframe 선택자(아니면 빈 문자열)", "submit": "등록 단추"}, "edit": {"open": "수정 화면 주소({post}는 글 주소로 바뀜)", "button": "글 화면의 수정 단추", "title": "...", "body": "...", "frame": "...", "submit": "저장 단추"}, "delete": {"button": "글 화면의 삭제 단추", "confirm": "삭제 확인 창의 확인 단추(브라우저 기본 확인 창이면 빈 문자열)"}}',
  task: '{"write": {"open": "글쓰기 화면 주소({board}는 게시판 주소로 바뀜, 없으면 빈 문자열)", "button": "게시판 목록 화면의 글쓰기 단추 선택자(open이 있으면 빈 문자열)", "title": "제목 칸", "body": "본문 칸(textarea 또는 편집 영역)", "frame": "본문 칸이 iframe 안이면 그 iframe 선택자(아니면 빈 문자열)", "submit": "등록 단추"}, "delete": {"button": "글 화면의 삭제 단추", "confirm": "삭제 확인 창의 확인 단추(브라우저 기본 확인 창이면 빈 문자열)"}}',
  messenger: '{"open": "사람을 찾는 화면 주소(메신저 주소 그대로면 빈 문자열)", "search": "사람 검색 칸", "searchButton": "검색 단추(Enter로 찾으면 빈 문자열)", "result": "검색 결과의 사람 하나(사번이 글자로 보이는 요소, 단체방·메시지 결과는 빼고)", "name": "그 결과 요소 안에서 사람 이름만 보이는 요소(대화창 위에 사번이 보이면 빈 문자열)", "dm": "사람을 누른 뒤 1:1 대화를 여는 단추(누르면 바로 대화가 열리면 빈 문자열)", "who": "열린 대화창 위쪽에 상대의 사번이나 이름이 보이는 요소", "input": "대화창의 메시지 입력 칸", "frame": "대화창이 iframe 안이면 그 iframe 선택자(아니면 빈 문자열)", "send": "보내기 단추(Enter로 보내면 빈 문자열)"}',
};

// The lines a Codex request gets about one kind: the kept way to use first, or the way to save once it has worked.
export function recipeLines(kind, {recipe, file, failed = ''}) {
  const name = recipeNames[kind];
  const save = `   끝나면 실제로 쓴 조작 방법을 ${file} 에 JSON으로 저장한다(다음부터 앱이 Codex 없이 바로 처리한다). 형식: ${formats[kind]}`;
  if (!recipe) return [`[${name}] 아직 학습한 조작 방법이 없다. 화면을 보고 조작하면서 CSS 선택자를 알아낸다(작업 브라우저에 연결한 Playwright: run_command로 SNC_BROWSER_CDP 주소에 connectOverCDP).`, save];
  return [
    `[${name}] 학습한 조작 방법이 있다. 화면을 다시 살피지 말고 이 선택자대로 Playwright(run_command로 SNC_BROWSER_CDP 주소에 connectOverCDP)로 바로 조작한다: ${JSON.stringify(recipe)}`,
    failed ? `   앱이 이 방법으로 하다가 실패했다: ${failed}. 화면을 다시 보고 맞는 선택자를 찾는다.` : '   선택자가 맞지 않으면 화면을 다시 보고 맞는 선택자를 찾는다.',
    `   방법이 바뀌었으면 고친 방법을 ${file} 에 같은 형식으로 저장한다(바뀌지 않았으면 그대로 둔다).`,
  ];
}

// Where Codex saves each kind, and the kept ones as the app reads them.
export function createRecipes(root) {
  const folder = path.join(root, 'recipes');
  const fileOf = kind => path.join(folder, kind + '.json');
  return {
    folder, fileOf,
    async ready() { await mkdir(folder, {recursive: true, mode: 0o700}); },
    async get(kind) {
      try { return validRecipe(kind, JSON.parse(await readFile(fileOf(kind), 'utf8'))); } catch { return null; }
    },
    async all() {
      const out = {};
      for (const kind of recipeKinds) {
        const recipe = await this.get(kind);
        out[kind] = recipe ? {at: (await stat(fileOf(kind))).mtime.toISOString()} : null;
      }
      return out;
    },
  };
}
