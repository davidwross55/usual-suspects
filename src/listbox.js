/*
 * Keyboard logic for the desktop menus of the Top connections sentence (src/menu.js draws them). DOM-free, so it is
 * tested in Node (test/listbox.test.mjs). The native <select> stays the source of truth; this only decides what a key
 * does.
 *
 * state: { open, active (option index or -1), buffer (type-ahead letters), at (ms of the last letter) }
 * opts: { labels: [text], disabled: [bool], selected: index, now: ms }
 * Returns { state, action }, action one of: null | 'open' | 'close' | 'select' (pick state.active) | 'tab'
 * (close without a change and let the browser move focus) | 'ignore' (not ours: the browser handles the key).
 */
export const TYPEAHEAD_MS = 500;

/* The next enabled index from `from` in direction `dir` (no wrap); `from` itself if nothing is enabled that way. */
export function step(from, dir, disabled) {
  for (let i = from + dir; i >= 0 && i < disabled.length; i += dir) if (!disabled[i]) return i;
  return from;
}
const first = (disabled) => step(-1, 1, disabled);
const last = (disabled) => step(disabled.length, -1, disabled);

/* Type-ahead: the first enabled option starting with buffer (case-insensitive), searching from start, wrapping. */
export function typeahead(buffer, labels, start, disabled) {
  const q = buffer.toLowerCase();
  const n = labels.length;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (!disabled[i] && labels[i].toLowerCase().startsWith(q)) return i;
  }
  return -1;
}

export function closedState() {
  return { open: false, active: -1, buffer: '', at: 0 };
}

export function menuKey(state, key, { labels, disabled, selected, now = 0 }) {
  if (!state.open) {
    if (key === 'Enter' || key === ' ' || key === 'ArrowDown' || key === 'ArrowUp') {
      return { state: { ...closedState(), open: true, active: selected }, action: 'open' };
    }
    return { state, action: 'ignore' };
  }
  const go = (active) => ({ state: { ...state, active, buffer: '' }, action: null });
  switch (key) {
    case 'ArrowDown':
      return go(state.active < 0 ? first(disabled) : step(state.active, 1, disabled));
    case 'ArrowUp':
      return go(state.active < 0 ? last(disabled) : step(state.active, -1, disabled));
    case 'Home':
      return go(first(disabled));
    case 'End':
      return go(last(disabled));
    case 'Enter':
    case ' ':
      /* a space while typing a name ("all t…") is a letter, not a pick */
      if (key === ' ' && state.buffer && now - state.at < TYPEAHEAD_MS) break;
      return { state: closedState(), action: state.active >= 0 && !disabled[state.active] ? 'select' : 'close' };
    case 'Escape':
      return { state: closedState(), action: 'close' };
    case 'Tab':
      return { state: closedState(), action: 'tab' };
  }
  if (key.length === 1) {
    const buffer = (now - state.at < TYPEAHEAD_MS ? state.buffer : '') + key;
    /* a repeated single letter cycles through the options with that letter */
    const cycle = buffer.length > 1 && [...buffer].every((c) => c === buffer[0]);
    const q = cycle ? buffer[0] : buffer;
    const from = cycle || buffer.length === 1 ? state.active + 1 : Math.max(state.active, 0);
    const hit = typeahead(q, labels, from, disabled);
    return { state: { ...state, buffer, at: now, active: hit >= 0 ? hit : state.active }, action: null };
  }
  return { state, action: 'ignore' };
}
