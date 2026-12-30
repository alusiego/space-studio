// What this browser remembers: edit keys for designs it created, a recent list and an unsaved draft.
// Browser storage can be missing or full, so every access is wrapped.
const KEYS = 'space-studio:keys';
const RECENT = 'space-studio:recent';
const DRAFT = 'space-studio:draft:';

function read(name, fallback) {
  try { return JSON.parse(localStorage.getItem(name)) ?? fallback; } catch { return fallback; }
}
function write(name, value) {
  try { localStorage.setItem(name, JSON.stringify(value)); return true; } catch { return false; }
}

export function editKey(id) { return read(KEYS, {})[id] || null; }
export function rememberKey(id, key) { const all = read(KEYS, {}); all[id] = key; write(KEYS, all); }

export function recentDesigns() { return read(RECENT, []); }
export function rememberRecent(entry) {
  const list = read(RECENT, []).filter(d => d.id !== entry.id);
  list.unshift(entry);
  write(RECENT, list.slice(0, 12));
}

export function saveDraft(slot, design) { write(DRAFT + slot, { at: Date.now(), design }); }
export function loadDraft(slot) { return read(DRAFT + slot, null); }
export function clearDraft(slot) { try { localStorage.removeItem(DRAFT + slot); } catch { /* ignore */ } }
