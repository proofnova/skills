// A long session opens with its last part only: the newest turns are read (/api/console/session with {limit}) and
// drawn, and older ones are read and drawn a page at a time as the conversation is scrolled up to its top.
//
// The session's own turns come from the console in pages: an answer to {limit, before} carries turnsBefore (how many
// older turns were left out). A server or Client from before paging ignores the limit and answers every turn without
// turnsBefore: the session is then whole, and only drawing is done a page at a time.
// Work runs (the conversation with Codex or Claude Code) are read the same way: /api/work-agent/list with {limit,
// before} answers the newest runs and runsBefore (how many older ones were left out). Monitoring lookups are read
// whole. All are shown among the turns by their time.

// Turns read and drawn when a session opens, and added each time the conversation is scrolled to its top.
export const turnPage = 20;
// Work runs read when a session opens, and each time the conversation is scrolled to its top (a run has many steps).
export const runPage = 5;
// Steps of one long run drawn at first (its newest), and how many more each time its older ones are asked for.
export const stepPage = 60;

const olderCount = session => Number.isSafeInteger(session?.turnsBefore) && session.turnsBefore > 0 ? session.turnsBefore : 0;

// The newest page read again (opening a session read before, a finished answer, coming back to the page) joined to
// the turns already read: the older pages read before stay. A session read whole replaces what was read.
export function withNewest(loaded, next) {
  if (!next || !loaded || loaded.id !== next.id || !olderCount(next) || !next.turns?.length) return next;
  const at = (loaded.turns ?? []).findIndex(turn => turn.id === next.turns[0].id);
  // at < 0: more new turns than a page came meanwhile (the older ones read before no longer join up).
  if (at <= 0) return next;
  return { ...next, turns: [...loaded.turns.slice(0, at), ...next.turns], turnsBefore: Math.max(0, next.turnsBefore - at) };
}

// A page of older turns (read with {limit, before: the oldest turn read}) put before the turns read so far.
export function withOlder(loaded, page) {
  if (!page || page.id !== loaded.id) return loaded;
  // A server that ignored the page answered the whole session.
  if (!Number.isSafeInteger(page.turnsBefore)) return { ...loaded, turns: page.turns ?? [], turnsBefore: 0 };
  const known = new Set(loaded.turns.map(turn => turn.id));
  return { ...loaded, turns: [...page.turns.filter(turn => !known.has(turn.id)), ...loaded.turns], turnsBefore: page.turnsBefore };
}

// items: the session's turns with its work runs and lookups, oldest first (by `started`); chat(item): a turn of the
// session itself; item.work: a work run (both are read in pages). While older turns or runs are still unread, what
// is older than the oldest one read of that kind waits with them: it may belong between items not read yet.
function known(items, { turnsBefore, runsBefore = 0, chat }) {
  if (!turnsBefore && !runsBefore) return items;
  let from = -Infinity;
  const oldestTurn = turnsBefore ? items.find(chat)?.started : undefined, oldestRun = runsBefore ? items.find(item => item.work)?.started : undefined;
  if (oldestTurn !== undefined) from = Math.max(from, oldestTurn);
  if (oldestRun !== undefined) from = Math.max(from, oldestRun);
  return from === -Infinity ? items : items.filter(item => item.started >= from);
}

// What is drawn: from `from` (a start time, kept once the session is open, so new turns at the bottom do not push the
// top away) or, before that (from null), the newest `size`. hidden: how many there are above it, read or not.
export function pageView(items, { from = null, size = turnPage, turnsBefore = 0, runsBefore = 0, chat }) {
  const list = known(items, { turnsBefore, runsBefore, chat });
  let start = from === null ? Math.max(0, list.length - size) : list.findIndex(item => item.started >= from);
  if (start < 0) start = list.length;
  return { turns: list.slice(start), start, hidden: start + items.length - list.length + turnsBefore + runsBefore };
}

// The start kept once a session is open: everything when it fits in a page (a short session is drawn whole, as
// always), else the newest page's first.
export function pinnedStart(items, { size = turnPage, turnsBefore = 0, runsBefore = 0, chat }) {
  const list = known(items, { turnsBefore, runsBefore, chat });
  return list.length <= size && !turnsBefore && !runsBefore ? -Infinity : list[Math.max(0, list.length - size)]?.started ?? -Infinity;
}

// Scrolled to the top: the start one page earlier. fetch: older turns must be read first (fewer than a page is left
// above among those read); called again once they are read (read: true), it never asks again.
export function earlierStart(items, { from = null, size = turnPage, turnsBefore = 0, runsBefore = 0, chat, read = false }) {
  const list = known(items, { turnsBefore, runsBefore, chat });
  const { start } = pageView(items, { from, size, turnsBefore, runsBefore, chat });
  if (start < size && (turnsBefore || runsBefore) && !read) return { fetch: true, from };
  if (start <= size && !turnsBefore && !runsBefore) return { fetch: false, from: -Infinity };
  return { fetch: false, from: list[Math.max(0, start - size)]?.started ?? from };
}
