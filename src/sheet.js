/*
 * Mobile layout helpers (one breakpoint, 768px). Used by the drawers, which become bottom sheets on mobile. Desktop
 * never calls these except `mobile.matches`, which is false there.
 *
 * - mobile: the MediaQueryList for the mobile layout; CSS uses the same query (styles.css, "mobile").
 * - lockScroll(on): page scroll lock while a sheet is open (counted, so two sheets never unlock early).
 * - scrim(onTap): the dimmed layer behind a sheet; one shared element.
 * - dragToClose(handle, sheet, onClose): drag the handle down to dismiss; a short drag snaps back.
 */
export const MOBILE_Q = '(max-width: 768px)';
export const mobile = matchMedia(MOBILE_Q);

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
