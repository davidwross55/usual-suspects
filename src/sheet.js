/*
 * Mobile layout helpers (one breakpoint, 768px). Used by the drawers (which become bottom sheets on mobile) and the
 * profile's Filters sheet. Desktop never calls these except `mobile.matches`, which is false there.
 *
 * - mobile: the MediaQueryList for the mobile layout; CSS uses the same query (styles.css, "mobile").
 * - lockScroll(on): page scroll lock while a sheet is open (counted, so two sheets never unlock early).
 * - scrim(onTap): the dimmed layer behind a sheet; one shared element.
 * - dragToClose(handle, sheet, onClose): drag the handle down to dismiss; a short drag snaps back.
 * - openSheet({ title, body, actions, onClose, returnFocus }): a generic bottom sheet dialog (the Filters sheet).
 */
export const MOBILE_Q = '(max-width: 768px)';
export const mobile = matchMedia(MOBILE_Q);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let locks = 0;
export function lockScroll(on) {
  locks = Math.max(0, locks + (on ? 1 : -1));
  document.documentElement.classList.toggle('sheet-lock', locks > 0);
}
/* Navigation tears pages down without closing their sheets: start clean. */
export function resetSheets() {
  locks = 0;
  document.documentElement.classList.remove('sheet-lock');
  if (scrimEl) scrimEl.classList.remove('on');
  document.querySelectorAll('.sheet').forEach((s) => s.remove());
}

let scrimEl = null;
let scrimTap = null;
export function scrim(onTap) {
  if (!scrimEl) {
    scrimEl = document.createElement('div');
    scrimEl.className = 'sheet-scrim';
    scrimEl.setAttribute('aria-hidden', 'true');
    scrimEl.onclick = () => scrimTap && scrimTap();
    document.body.append(scrimEl);
  }
  scrimTap = onTap || null;
  scrimEl.classList.toggle('on', !!onTap);
}

/* Drag the handle (or the sheet's header) down; past 96px or a quick flick it closes, otherwise it snaps back. */
export function dragToClose(handle, sheet, onClose) {
  let y0 = null;
  let t0 = 0;
  let dy = 0;
  handle.style.touchAction = 'none';
  handle.onpointerdown = (e) => {
    if (!mobile.matches || e.button > 0 || e.target.closest('button:not(.sheet-grab)')) return;
    y0 = e.clientY;
    t0 = performance.now();
    dy = 0;
    handle.setPointerCapture(e.pointerId);
    sheet.style.transition = 'none';
  };
  handle.onpointermove = (e) => {
    if (y0 === null) return;
    dy = Math.max(0, e.clientY - y0);
    sheet.style.transform = 'translateY(' + dy + 'px)';
  };
  const end = () => {
    if (y0 === null) return;
    y0 = null;
    const fast = dy > 40 && dy / Math.max(1, performance.now() - t0) > 0.6;
    sheet.style.transition = '';
    sheet.style.transform = '';
    if (dy > 96 || fast) onClose();
  };
  handle.onpointerup = end;
  handle.onpointercancel = end;
}

const FOCUSABLE = 'button:not([disabled]), [href], input, select, [tabindex]:not([tabindex="-1"])';
/* Keep Tab inside an open sheet. */
export function trapTab(e, box) {
  if (e.key !== 'Tab') return;
  const f = [...box.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0];
  const last = f[f.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

export function openSheet({ title, body, actions, onClose, returnFocus }) {
  const s = document.createElement('div');
  s.className = 'sheet';
  s.setAttribute('role', 'dialog');
  s.setAttribute('aria-modal', 'true');
  const head = document.createElement('div');
  head.className = 'sheet-head';
  const grab = document.createElement('div');
  grab.className = 'sheet-grab';
  grab.setAttribute('aria-hidden', 'true');
  const h = document.createElement('h2');
  h.className = 'sheet-title lab';
  h.id = 'sheet-t';
  h.textContent = title;
  s.setAttribute('aria-labelledby', h.id);
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'dr-cell sheet-x';
  x.textContent = '×';
  x.setAttribute('aria-label', 'Close');
  head.append(grab, h, x);
  const main = document.createElement('div');
  main.className = 'sheet-body';
  main.append(body);
  const foot = document.createElement('div');
  foot.className = 'sheet-foot';
  foot.append(...actions);
  s.append(head, main, foot);
  document.body.append(s);

  let open = true;
  function close() {
    if (!open) return;
    open = false;
    s.classList.remove('open');
    scrim(null);
    lockScroll(false);
    if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
    if (reduced()) s.remove();
    else setTimeout(() => s.remove(), 260);
    onClose && onClose();
  }
  x.onclick = close;
  s.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else trapTab(e, s);
  };
  dragToClose(head, s, close);
  scrim(close);
  lockScroll(true);
  s.getBoundingClientRect(); // commit the off-screen start so the slide runs
  s.classList.add('open');
  x.focus({ preventScroll: true });
  return { close, el: s };
}
