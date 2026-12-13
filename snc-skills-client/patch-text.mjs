// A patch in Codex's apply_patch format as models really write it, made strict. Both engines use it: the work
// agent before it applies a patch action, and the Codex gateway before Codex's own apply_patch sees a call.
// What is repaired: a fence around it, a missing *** Begin Patch or *** End Patch, an End/Begin pair between files,
// unified-diff hunk headers (@@ -1,6 +1,8 @@) and empty ones (@@ @@), @@ lines in a new file, new-file lines without
// +, context lines without their leading space, and a *** Move to: the same path. Everything else is left as written.
export function repairPatch(text) {
  let lines = String(text ?? '').replace(/\r\n/gu, '\n').split('\n');
  // A fenced block (```diff … ```) around the patch.
  if (/^\s*```/u.test(lines[0] ?? '')) {
    lines = lines.slice(1);
    const close = lines.findLastIndex(line => /^\s*```\s*$/u.test(line));
    if (close >= 0) lines = lines.slice(0, close);
  }
  const first = lines.findIndex(line => line.trim());
  if (first < 0) return String(text ?? '');
  const body = [];
  let kind = null, path = '';
  // Empty lines count only when more of the same file follows (not those between files or at the end).
  let blanks = 0;
  const push = line => { body.push(...Array(blanks).fill(kind === 'Add' ? '+' : ' ')); blanks = 0; body.push(line); };
  for (const raw of lines.slice(first)) {
    const trimmed = raw.trim();
    const line = /^\*\*\* (?:Begin Patch|End Patch|End of File|(?:Add|Update|Delete) File: |Move to: )/u.test(trimmed) ? trimmed : raw;
    if (line === '*** Begin Patch' || line === '*** End Patch') { blanks = 0; continue; }
    if (!line.trim() && kind && kind !== 'Delete') { blanks++; continue; }
    const file = /^\*\*\* (Add|Update|Delete) File: (.+)$/u.exec(line);
    if (file || /^\*\*\* (?:Move to|End of File)/u.test(line)) blanks = 0;
    if (file) { kind = file[1]; path = file[2].trim(); body.push(`*** ${kind} File: ${path}`); continue; }
    const move = /^\*\*\* Move to: (.+)$/u.exec(line);
    if (move) { if (move[1].trim() !== path) body.push(`*** Move to: ${move[1].trim()}`); continue; }
    if (line === '*** End of File') { body.push(line); continue; }
    if (!kind) { if (line.trim()) body.push(line); continue; }
    if (kind === 'Delete') continue;
    if (kind === 'Add') {
      if (/^@@/u.test(line)) continue;
      push(line.startsWith('+') ? line : '+' + line);
      continue;
    }
    if (/^@@/u.test(line)) {
      // @@ -1,6 +1,8 @@ function login  →  @@ function login; @@ @@ and @@ -1 +1 @@ → @@
      const anchor = line.replace(/^@@\s*(?:-\d+(?:,\d+)?\s+\+\d+(?:,\d+)?\s*@@)?/u, '').replace(/^\s*@@\s*$/u, '').trim();
      push(anchor ? '@@ ' + anchor : '@@');
      continue;
    }
    // Unified-diff file headers inside an update.
    if (/^(?:---|\+\+\+) (?:a\/|b\/|\/dev\/null)/u.test(line)) continue;
    push(/^[ +-]/u.test(line) ? line : ' ' + line);
  }
  return ['*** Begin Patch', ...body, '*** End Patch'].join('\n') + '\n';
}
