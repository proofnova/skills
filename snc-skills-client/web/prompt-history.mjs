// 명령 이력: the instructions sent from the command prompt, recalled with ↑ (older) and ↓ (newer) as in a terminal.
// - Kept in this PC's browser storage (the latest 200, a repeated one moves to the end), for every session.
// - ↑ on the first line of the prompt shows the previous instruction; ↓ on the last line the next one, and past the
//   newest the text that was being written before ↑ comes back.
// - Typing in a recalled instruction makes it the text being written (↑ again starts from the newest).
const key = "snc.console.promptHistory";
const limit = 200;

export function createPromptHistory(storage = globalThis.localStorage) {
  let items = [];
  try { items = JSON.parse(storage?.getItem(key) ?? "[]").filter(item => typeof item === "string" && item.trim()).slice(-limit); } catch { items = []; }
  let index = null, draft = "";
  const keep = () => { try { storage?.setItem(key, JSON.stringify(items)); } catch {} };
  return {
    get items() { return [...items]; },
    get browsing() { return index !== null; },
    add(text) {
      const value = String(text ?? "").replace(/\s+$/u, "");
      index = null; draft = "";
      if (!value.trim()) return;
      items = [...items.filter(item => item !== value), value].slice(-limit);
      keep();
    },
    // The text to show for ↑ (-1) or ↓ (+1) from the prompt's current text, or null to leave the key alone.
    move(direction, current) {
      if (index === null) {
        if (direction > 0 || !items.length) return null;
        draft = current;
        index = items.length - 1;
        return items[index];
      }
      const next = index + direction;
      if (next < 0) return null;
      if (next >= items.length) { index = null; return draft; }
      index = next;
      return items[index];
    },
    // The reader typed: what is in the prompt is now the text being written.
    edited() { index = null; },
  };
}

// Whether an arrow key should move through the history: no modifier, nothing selected, and the caret on the first line
// (↑) or the last line (↓), so moving between the lines of a longer instruction still works.
export function historyKey(event, area) {
  if (!["ArrowUp", "ArrowDown"].includes(event.key) || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return 0;
  if (area.selectionStart !== area.selectionEnd) return 0;
  const before = area.value.slice(0, area.selectionStart), after = area.value.slice(area.selectionEnd);
  if (event.key === "ArrowUp") return before.includes("\n") ? 0 : -1;
  return after.includes("\n") ? 0 : 1;
}
