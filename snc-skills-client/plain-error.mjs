// System errors in a message (ENOENT, EACCES …, as Node and Git word them) said plainly in Korean, so the user is
// not shown "spawn git ENOENT" or "ENOENT: no such file or directory, open '…'". The rest of the message stays.
const names = {
  ENOENT: '파일이나 폴더를 찾을 수 없습니다(지워졌거나 옮겨졌습니다)',
  ENOTDIR: '폴더가 아닙니다',
  EACCES: '접근 권한이 없습니다',
  EPERM: '이 작업이 허용되지 않습니다(권한 또는 다른 프로그램이 사용 중)',
  EBUSY: '다른 프로그램이 사용 중입니다',
  EEXIST: '이미 있습니다',
  ENOSPC: '디스크 공간이 부족합니다',
  EMFILE: '열린 파일이 너무 많습니다. 잠시 뒤 다시 하세요',
};
const programs = {git: 'Git', codex: 'Codex', node: 'Node.js', python: 'Python', python3: 'Python', npm: 'npm', npx: 'npx', tar: 'tar'};

export function plainError(message) {
  let text = String(message ?? '');
  // spawn <program> ENOENT: a program that is not installed (or not on PATH).
  text = text.replace(/\bspawn\s+(?:"([^"]+)"|(\S+?))\s+ENOENT\b/gu, (_, quoted, bare) => {
    const file = (quoted ?? bare).split(/[\\/]/u).pop().replace(/\.(?:exe|cmd|bat)$/iu, '');
    const name = programs[file.toLowerCase()] ?? file;
    return `${name} 실행 파일을 찾지 못했습니다(설치되어 있지 않거나 PATH에 없습니다)`;
  });
  // CODE: description, operation 'path' [-> 'path']
  text = text.replace(/\b(E[A-Z]{3,8}): [^,\n]+, \w+ '([^']+)'(?: -> '[^']+')?/gu, (whole, code, file) =>
    names[code] ? `${names[code]}: ${file}` : whole);
  // A bare code left at the end ("… failed: ENOENT").
  text = text.replace(/\b(ENOENT|EACCES|EPERM|EBUSY|ENOSPC)\b(?![:\w])/gu, code => names[code]);
  return text;
}
