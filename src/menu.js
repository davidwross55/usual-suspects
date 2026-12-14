/*
 * Desktop menu for a native <select> in the Top connections sentence. The select stays the single source of truth
 * (value, change event, URL): the trigger shows its selected text, the menu writes to it and dispatches `change`.
 * Fine pointers get the trigger + menu; touch keeps the native select (CSS swaps them; FINE is the same media query).
 * The menu is portalled to <body> so no section clips it. Key handling is src/listbox.js (tested in Node).
 */
import { menuKey, closedState } from './listbox.js';

export const FINE = '(hover: hover) and (pointer: fine)';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let seq = 0;
const openMenus = new Set();
/* Close any open menu without moving focus (route changes, resize). */
export function closeAllMenus() {
  [...openMenus].forEach((m) => m(false));
}
addEventListener('resize', closeAllMenus);

/* select: the native select (already in the token wrap). labelId: the sentence lead's id. Returns { button, sync }. */
export function attachMenu(select, labelId) {
  const id = 'mnu' + ++seq;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tok-btn';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', id);
  const val = document.createElement('span');
  val.className = 'tok-val';
  val.id = id + '-v';
  const caret = document.createElement('span');
  caret.className = 'tok-caret';
  caret.textContent = '▾';
  caret.setAttribute('aria-hidden', 'true');
  button.append(val, caret);
  /* name: the sentence so far, then the current value ("Most projects together between, actors + actors") */
  button.setAttribute('aria-labelledby', labelId + ' ' + val.id);

  let st = closedState();
  let menu = null;
  let rows = [];
  const opts = () => {
    const o = [...select.options];
    return { labels: o.map((x) => x.text), disabled: o.map((x) => x.disabled), selected: select.selectedIndex, now: performance.now() };
  };

  /* The touch path uses the select itself; on desktop it leaves the tab order and the accessibility tree. */
  const mq = matchMedia(FINE);
  const applyPointer = () => {
    select.tabIndex = mq.matches ? -1 : 0;
    if (mq.matches) select.setAttribute('aria-hidden', 'true');
    else select.removeAttribute('aria-hidden');
    if (!mq.matches && menu) close(false);
  };
  mq.addEventListener('change', applyPointer);
  applyPointer();

  function sync() {
    val.textContent = select.options[select.selectedIndex]?.text || '';
  }

  function setActive(i) {
    st = { ...st, active: i };
    rows.forEach((r, k) => r.classList.toggle('active', k === i));
    if (!menu) return;
    if (i >= 0) {
      menu.setAttribute('aria-activedescendant', rows[i].id);
      rows[i].scrollIntoView({ block: 'nearest' });
    } else menu.removeAttribute('aria-activedescendant');
  }

  function place() {
    const r = button.getBoundingClientRect();
    menu.style.minWidth = r.width + 'px';
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    const vw = document.documentElement.clientWidth;
    const below = innerHeight - r.bottom;
    const up = below < mh && r.top > below;
    let left = r.left;
    if (left + mw > vw - 8) left = Math.max(8, vw - 8 - mw); // never past the right edge
    menu.style.left = left + scrollX + 'px';
    menu.style.top = (up ? r.top - mh : r.bottom) + scrollY + 'px'; // attached: no gap to the underline
    menu.classList.toggle('up', up);
  }

  function open() {
    if (menu) return;
    const o = opts();
    st = { ...closedState(), open: true, active: o.selected };
    menu = document.createElement('div');
    menu.className = 'tok-menu';
    menu.id = id;
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-labelledby', labelId);
    menu.tabIndex = -1;
    rows = [...select.options].map((x, i) => {
      const r = document.createElement('div');
      r.className = 'tok-opt';
      r.id = id + '-o' + i;
      r.setAttribute('role', 'option');
      r.setAttribute('aria-selected', String(i === o.selected));
      if (x.disabled) r.setAttribute('aria-disabled', 'true');
      r.textContent = x.text;
      r.onmousedown = (e) => e.preventDefault(); // keep focus on the listbox
      r.onmousemove = () => !x.disabled && st.active !== i && setActive(i);
      r.onclick = () => !x.disabled && choose(i);
      return r;
    });
    menu.append(...rows);
    menu.onkeydown = onKey;
    document.body.append(menu);
    place();
    setActive(o.selected);
    button.setAttribute('aria-expanded', 'true');
    menu.focus({ preventScroll: true });
    requestAnimationFrame(() => menu && menu.classList.add('open'));
    document.addEventListener('mousedown', outside, true);
    openMenus.add(close);
  }

  function close(refocus = true) {
    if (!menu) return;
    const m = menu;
    menu = null;
    rows = [];
    st = closedState();
    openMenus.delete(close);
    document.removeEventListener('mousedown', outside, true);
    button.setAttribute('aria-expanded', 'false');
    if (refocus) button.focus({ preventScroll: true });
    m.classList.remove('open');
    if (reduced()) m.remove();
    else setTimeout(() => m.remove(), 120);
  }

  function choose(i) {
    close(true);
    if (i === select.selectedIndex) return;
    select.selectedIndex = i;
    sync();
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function outside(e) {
    if ((menu && menu.contains(e.target)) || button.contains(e.target)) return;
    close(true);
    /* the click's own focus change lands after this; give focus back to the trigger unless it went somewhere real */
    setTimeout(() => {
      const f = document.activeElement;
      if (!f || f === document.body) button.focus({ preventScroll: true });
    }, 0);
  }

  function onKey(e) {
    const { state, action } = menuKey(st, e.key, opts());
    if (action === 'ignore') return;
    if (action === 'tab') return close(true); // focus is back on the trigger; the browser's Tab moves on from it
    e.preventDefault();
    if (action === 'open') return open();
    if (action === 'close') {
      e.stopPropagation(); // Esc closes the menu only, not the page's drawer
      return close(true);
    }
    if (action === 'select') return choose(st.active);
    st = { ...state };
    setActive(state.active);
  }

  button.onclick = () => (menu ? close(true) : open());
  button.onkeydown = (e) => {
    if (menu) return;
    const { action } = menuKey(closedState(), e.key, opts());
    if (action !== 'open') return;
    e.preventDefault();
    open();
  };
  sync();
  return { button, sync };
}
