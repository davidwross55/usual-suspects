/* Keyboard navigation of the Top connections menus (src/listbox.js) and a selection becoming the URL hash
   (src/pairings.js applyChoice). Plain node:assert. */
import assert from 'node:assert/strict';
import { menuKey, closedState, step, typeahead, TYPEAHEAD_MS } from '../src/listbox.js';
import { PAIRINGS, connectionWindows, applyChoice, parseTopParams } from '../src/pairings.js';

const pairing = { labels: PAIRINGS.map((p) => p.phrase), disabled: [false, false, false, false], selected: 2 };
const eras = connectionWindows(2026);
const era = { labels: eras.map((w) => w.phrase), disabled: eras.map(() => false), selected: 0 };

/* run keys from a closed menu; returns the final state and every action */
function run(keys, opts, t0 = 0) {
  let st = closedState();
  const actions = [];
  keys.forEach((k, i) => {
    const r = menuKey(st, k, { ...opts, now: t0 + i * 100 });
    st = r.state;
    actions.push(r.action);
  });
  return { st, actions };
}

/* opening: Enter, Space, ArrowDown, ArrowUp open with the current value active; other keys are not ours */
for (const k of ['Enter', ' ', 'ArrowDown', 'ArrowUp']) {
  const { st, actions } = run([k], pairing);
  assert.deepEqual([st.open, st.active, actions[0]], [true, 2, 'open'], k + ' opens on the selected option');
}
assert.equal(run(['x'], pairing).actions[0], 'ignore');
assert.equal(run(['Tab'], pairing).actions[0], 'ignore', 'Tab on a closed trigger moves focus as usual');

/* moving: arrows stop at the ends (no wrap), Home/End jump */
assert.equal(run(['Enter', 'ArrowDown'], pairing).st.active, 3);
assert.equal(run(['Enter', 'ArrowDown', 'ArrowDown'], pairing).st.active, 3, 'no wrap at the end');
assert.equal(run(['Enter', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp'], pairing).st.active, 0, 'no wrap at the start');
assert.equal(run(['Enter', 'Home'], pairing).st.active, 0);
assert.equal(run(['Enter', 'End'], pairing).st.active, 3);
/* disabled options are skipped */
assert.equal(step(0, 1, [false, true, false]), 2);
assert.equal(run(['Enter', 'Home', 'ArrowDown'], { ...pairing, disabled: [false, true, true, false] }).st.active, 3);

/* choosing: Enter / Space select the active option and close; Escape and Tab close without a choice */
{
  const r = run(['Enter', 'Home', 'Enter'], pairing);
  assert.deepEqual([r.actions[2], r.st.open], ['select', false], 'Enter picks');
  assert.equal(run(['Enter', 'End', ' '], pairing).actions[2], 'select', 'Space picks');
  assert.equal(run(['Enter', 'End', 'Escape'], pairing).actions[2], 'close');
  assert.equal(run(['Enter', 'End', 'Tab'], pairing).actions[2], 'tab');
  assert.equal(run(['Enter', 'Enter'], { ...pairing, disabled: [false, false, true, false] }).actions[1], 'close', 'a disabled option is never picked');
}

/* type-ahead: first option starting with the letters; repeated letters cycle; it resets after a pause */
assert.equal(typeahead('act', pairing.labels, 0, pairing.disabled), 1);
assert.equal(run(['Enter', 'd'], pairing).st.active, 3, 'd -> directors + composers');
assert.equal(run(['Enter', 'Home', 'a'], pairing).st.active, 1, 'a from all cast & crew -> the next "a" option');
assert.equal(run(['Enter', 'Home', 'a', 'a'], pairing).st.active, 2, 'a again cycles');
assert.equal(run(['Enter', '1', '9'], era).st.active, 4, '"19" -> 1990s');
assert.equal(run(['Enter', 'a', 'l', 'l', ' ', 't'], era).st.active, 0, 'a space inside a typed name is a letter, not a pick');
{
  let st = run(['Enter', '1', '9'], era).st;
  st = menuKey(st, '7', { ...era, now: 200 + TYPEAHEAD_MS + 1 }).state;
  assert.equal(st.active, 4, 'after a pause "7" starts a new search (no option starts with 7)');
}

/* a selection becomes the hash (defaults omitted) and parses back */
{
  const ids = eras.map((w) => w.id);
  const pick = (sel) => applyChoice(sel).hash;
  assert.equal(pick({ decade: 'all', pairing: 'actor-actor' }), '#/?pairing=actor-actor');
  assert.equal(pick({ decade: '1990s', pairing: 'actor-actor' }), '#/?decade=1990s&pairing=actor-actor');
  assert.equal(pick({ decade: 'all', pairing: 'all' }), '#/');
  const none = (s) => !(s.decade === '2020s' && s.pairing === 'director-composer');
  assert.deepEqual(applyChoice({ decade: '2020s', pairing: 'director-composer' }, none), { sel: { decade: '2020s', pairing: 'all' }, hash: '#/?decade=2020s' }, 'an empty combination falls back to all cast & crew');
  /* the whole path: keys in the era menu -> option -> hash -> parsed back */
  const typed = run(['Enter', '1', '9'], era).st;
  assert.equal(menuKey(typed, 'Enter', { ...era, now: 1000 }).action, 'select');
  const chosen = { decade: eras[typed.active].id, pairing: 'actor-director' };
  const { hash } = applyChoice(chosen);
  assert.equal(hash, '#/?decade=1990s&pairing=actor-director');
  assert.deepEqual(parseTopParams(new URLSearchParams(hash.slice(3)), ids), chosen);
}

console.log('listbox keyboard tests passed');
