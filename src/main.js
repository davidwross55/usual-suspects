import './styles.css';
import './styles/links.css';
import { APP_NAME, DEMO, RULES } from './config.js';
import { search, getProfile, sharedProjects, personPhoto } from './data.js';
import { img } from './tmdb.js';
import { draw, hero, stripFrame, fitName, renderPairDrawer, headshot } from './grid.js';
import { attachMenu, closeAllMenus } from './menu.js';
import { mobile, lockScroll, scrim, resetSheets } from './sheet.js';
import { TRY, TAGLINE, FEATURED_POOL, FEATURED_PINS } from './featured.js';
import { pickFeatured, featuredDateKey, isDateKey } from './rotation.js';
import { PAIRINGS, rankPairs, pairSummary, connectionWindows, parseTopParams, applyChoice, connectorFor, countsFor, ALL_TIME } from './pairings.js';

const app = document.getElementById('app');
const HINT = 'Click a collaborator tile or a ringed face to see shared projects · click any other face to open their page';
/* show: which work types are visible (key chips). Film and TV start on; at least one always stays on. Crew lanes are always on.
   order: 'chrono' or 'pop', mirrored in the hash as ?order=pop so it can be shared. */
const state = { show: { film: true, tv: true }, castExpanded: false, order: 'chrono', token: 0 };
/* Esc closes the drawer of the current profile page (set per page, cleared on the homepage). */
let onEsc = null;
/* The homepage's back/forward handler for its Top connections selects (null off the homepage). */
let homeSync = null;
let lastHash = null;
/* Mobile: a drawer is a bottom sheet with a scrim behind it and the page scroll locked while it is open. */
function sheetMode(dr, on, onTap) {
  if (on && mobile.matches && !dr._sheet) {
    dr._sheet = true;
    lockScroll(true);
    scrim(onTap);
  } else if (!on && dr._sheet) {
    dr._sheet = false;
    lockScroll(false);
    scrim(null);
  }
}
/* Mobile drawers are placed by CSS (full width, from the bottom); desktop by the grid lines. Returns true on mobile. */
function mobilePlace(dr) {
  if (!mobile.matches) return false;
  dr.style.left = '';
  dr.style.width = '';
  dr.style.removeProperty('--dr-head');
  return true;
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && onEsc) onEsc(e);
});

const el = (tag, cls, txt) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt !== undefined) e.textContent = txt;
  return e;
};
const debounce = (fn, ms) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};
const href = (id) => '#/p/' + encodeURIComponent(id) + (state.order === 'pop' ? '?order=pop' : '');
const go = (id) => {
  location.hash = href(id);
};

const SVG = 'http://www.w3.org/2000/svg';
/* The sentence tokens' chevron on touch (the native select path): a stroked icon, legible at any size. */
function chevron() {
  const s = el('span', 'tok-caret tok-caret-native');
  s.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M2.5 4.5 6 8l3.5-3.5');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.5');
  path.setAttribute('stroke-linecap', 'square');
  svg.append(path);
  s.append(svg);
  return s;
}
/* Magnifier icon, stroke only, decorative. */
function magnifier(size) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('width', size);
  s.setAttribute('height', size);
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', size > 20 ? '1.6' : '2');
  s.setAttribute('aria-hidden', 'true');
  s.classList.add('mag');
  const c = document.createElementNS(SVG, 'circle');
  c.setAttribute('cx', '11');
  c.setAttribute('cy', '11');
  c.setAttribute('r', '7');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', 'M20 20l-4-4');
  s.append(c, p);
  return s;
}

/* The 3x3 grid icon (public/favicon.svg), 32px square: it is drawn on a 16-unit grid, so only whole multiples of
   16px stay crisp. Decorative: the wordmark, or the page's own title on the homepage, says the name. */
function logoMark() {
  const i = el('img', 'logo-mark');
  i.src = '/favicon.svg';
  i.alt = '';
  i.width = 32;
  i.height = 32;
  i.setAttribute('aria-hidden', 'true');
  return i;
}

/* The icon in a ruled cell: from the frame line, 32px, the icon, 32px, then a hairline that meets the header's top
   and bottom rules. The icon's left edge stays on the content edge. */
function logoCell() {
  const c = el('span', 'logo-cell');
  c.append(logoMark());
  return c;
}

/* ---------- search box: 'big' on the homepage, 'nav' in the profile nav band ---------- */
function searchBox(variant) {
  const box = el('div', 'sb sb-' + variant);
  const field = el('label', 'sf');
  const input = el('input');
  input.type = 'search';
  input.placeholder = 'Search a name';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-label', 'Search people by name');
  field.append(input, magnifier(variant === 'big' ? 30 : 16));
  const list = el('div', 'sl');
  list.hidden = true;
  box.append(field, list);

  const run = debounce(async () => {
    const q = input.value.trim();
    if (q.length < 2) {
      list.hidden = true;
      return;
    }
    let res = [];
    try {
      res = await search(q);
    } catch (e) {
      list.replaceChildren(el('div', 'sn', 'Search failed: ' + e.message));
      list.hidden = false;
      return;
    }
    if (input.value.trim() !== q) return;
    list.replaceChildren();
    if (!res.length) list.append(el('div', 'sn', 'No one found for “' + q + '”'));
    res.forEach((r) => {
      const b = el('button', 'si');
      b.type = 'button';
      const a = el('span', 'sa');
      if (r.photo) {
        const i = document.createElement('img');
        i.src = r.photo.startsWith('/') ? img(r.photo, 'w92') : r.photo;
        i.alt = '';
        a.appendChild(i);
      } else a.textContent = (r.name || '?')[0];
      const t = el('span', 'st2');
      t.append(el('span', 'sname', r.name), el('span', 'smeta', [r.dept, (r.known || []).join(', ')].filter(Boolean).join(' · ')));
      b.append(a, t);
      b.onclick = () => {
        list.hidden = true;
        input.value = '';
        go(r.id);
      };
      list.append(b);
    });
    list.hidden = false;
  }, 250);
  input.oninput = run;
  input.onkeydown = (e) => {
    if (e.key === 'Escape') list.hidden = true;
    if (e.key === 'Enter') {
      const f = list.querySelector('.si');
      if (f) f.click();
    }
  };
  document.addEventListener('click', (e) => {
    if (!box.contains(e.target)) list.hidden = true;
  });
  return { box, input };
}

/* TMDB attribution, required by their terms: the official logo plus the notice. */
function footer() {
  const f = el('footer', 'band ft');
  const a = el('a', 'ft-logo');
  a.href = 'https://www.themoviedb.org/';
  a.rel = 'noopener';
  a.target = '_blank';
  const logo = document.createElement('img');
  logo.src = '/tmdb-logo.svg';
  logo.alt = 'TMDB';
  logo.width = 92;
  logo.height = 12;
  a.append(logo);
  f.append(a, el('span', null, 'This product uses the TMDB API but is not endorsed or certified by TMDB.'));
  return f;
}
function demoBanner() {
  if (!DEMO) return null;
  return el('div', 'band demo', 'Demo mode: sample data for two people. Add VITE_TMDB_TOKEN to .env to search everyone.');
}
/* Page shell: 48px outer padding, a 1px frame left and right, full-bleed bands inside. */
function shell() {
  const frame = el('div', 'frame');
  const page = el('div', 'page');
  page.append(frame);
  app.replaceChildren(page);
  const b = demoBanner();
  if (b) frame.append(b);
  return frame;
}

/* Split the frame into two panels with a clean break (.pgap, no lines at all). Each panel draws its own frame
   lines; the upper one ends at its last band's rule, the lower one opens with its own top rule. Returns
   { top, gap, bottom }; anything already in the frame (the demo banner) moves to the top panel. */
function splitFrame(frame) {
  frame.classList.add('split');
  const top = el('div', 'panel panel-top');
  top.append(...frame.childNodes);
  const gap = el('div', 'pgap');
  gap.setAttribute('aria-hidden', 'true');
  const bottom = el('div', 'panel panel-end');
  frame.append(top, gap, bottom);
  return { top, gap, bottom };
}

const pad2 = (n) => String(n).padStart(2, '0');
const years = (a, b) => (a === b ? String(a) : a + '–' + b);
/* "A × B" where each name links to its own profile. */
function nameLink(p) {
  const a = el('a', 'mc-link', p.name);
  a.href = '#/p/' + p.id;
  return a;
}
/* The count + caption button that opens the pair drawer. */
function countButton(cls, kids) {
  const b = el('button', cls);
  b.type = 'button';
  b.append(...kids);
  return b;
}
const pairKey = (it) => Math.min(it.a.id, it.b.id) + '-' + Math.max(it.a.id, it.b.id);
/*
 * Homepage pair headshots (Featured and Top connections): initials at once, the photo when it arrives. Lookups are
 * the cached /person call (personPhoto), made only when the row nears the screen (IntersectionObserver), at most
 * PHOTO_POOL at a time, and remembered for the session, so a filter change or Show more reuses them.
 */
const PHOTO_POOL = 4;
const photos = new Map(); // person id -> Promise<profile_path | null>
const photoQueue = [];
let photoBusy = 0;
function pumpPhotos() {
  while (photoBusy < PHOTO_POOL && photoQueue.length) {
    photoBusy++;
    photoQueue.shift()();
  }
}
function photoFor(id) {
  if (!photos.has(id)) {
    photos.set(id, new Promise((done) => {
      photoQueue.push(() => personPhoto(id).then(done, () => done(null)).finally(() => {
        photoBusy--;
        pumpPhotos();
      }));
      pumpPhotos();
    }));
  }
  return photos.get(id);
}
const faceSeen = new IntersectionObserver((entries) => {
  entries.forEach((e) => {
    if (!e.isIntersecting) return;
    faceSeen.unobserve(e.target);
    const { id, name } = e.target.dataset;
    photoFor(+id).then((photo) => photo && e.target.isConnected && e.target.replaceChildren(headshot(name, photo)));
  });
}, { rootMargin: '300px 0px' });
function pairFace(p) {
  const slot = el('span', 'pf');
  slot.dataset.id = p.id;
  slot.dataset.name = p.name;
  slot.append(headshot(p.name, null));
  faceSeen.observe(slot);
  return slot;
}
/* The pair cell, one anatomy for Featured and Top connections: two overlapping headshots, then the names stacked,
   "A ×" over "B". A long name wraps within its own line (the × stays on A's last word). */
function pairName(a, b, cls) {
  const d = el('div', 'pair ' + cls);
  const faces = el('span', 'pair-faces');
  faces.setAttribute('aria-hidden', 'true');
  faces.append(pairFace(a), pairFace(b));
  const names = el('span', 'pair-names');
  /* each word unbreakable (no break at a hyphen: "Yiu-Chung"), so a long name wraps only between words */
  const link = (p) => {
    const l = nameLink(p);
    l.replaceChildren(...p.name.split(' ').flatMap((w, i) => (i ? [' ', el('span', 'nw', w)] : [el('span', 'nw', w)])));
    return l;
  };
  const first = el('span', 'pn');
  first.append(link(a), '\u00a0', el('span', 'x', '×'));
  const second = el('span', 'pn');
  second.append(link(b));
  names.append(first, ' ', second);
  d.append(faces, names);
  return d;
}

/*
 * Homepage title. One line whenever "Usual Suspects" fits the content width at 72px or more: the CSS font-size is
 * min(--fit-w, a viewport-height clamp), and --fit-w (the largest size that fits the width) is measured here.
 * Narrower than that, it falls back to the two-line stack with the profile-name rules (fitName, 220px max, 40px min).
 * Measures the title cell, not the h1: the h1's em-based optical pull would otherwise feed back into its own width.
 * Re-fits on width changes and once web fonts load; height changes are pure CSS, so sizing is smooth.
 */
const TITLE_MIN_ONE_LINE = 72;
const TITLE_PULL = 0.055; // em; keep in step with .home-title's margin-left (the U's left side bearing)
function fitHomeTitle(h1, text) {
  const cell = h1.parentElement; // the title cell carries --fit-w, so the tagline can use the same size
  const fit = () => {
    const cs = getComputedStyle(h1);
    const pcs = getComputedStyle(cell);
    const inner = cell.clientWidth - parseFloat(pcs.paddingLeft) - parseFloat(pcs.paddingRight);
    if (inner <= 0) return;
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;font-size:100px;font-weight:500;letter-spacing:-0.065em;font-family:' + cs.fontFamily;
    probe.textContent = text;
    document.body.append(probe);
    const w100 = probe.getBoundingClientRect().width;
    probe.remove();
    /* The h1 hangs TITLE_PULL em left of the cell's content edge, so the text may be that much wider:
       fitW * (w100 / 100 - TITLE_PULL) <= inner. */
    const fitW = Math.floor(((100 * inner) / (w100 - 100 * TITLE_PULL)) * 0.98);
    if (fitW >= TITLE_MIN_ONE_LINE) {
      h1.classList.remove('stack');
      h1.style.fontSize = '';
      h1.textContent = text;
      cell.style.setProperty('--fit-w', fitW + 'px');
    } else {
      h1.classList.add('stack');
      fitName(h1, text, { maxMulti: 220, maxSingle: 220, min: 40, weight: 500, tracking: '-0.065em' });
    }
  };
  requestAnimationFrame(fit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  if (window.ResizeObserver) {
    let lastW = 0;
    new ResizeObserver(() => {
      if (cell.clientWidth !== lastW) {
        lastW = cell.clientWidth;
        fit();
      }
    }).observe(cell);
  }
}

/* Today's Featured connections (src/rotation.js): picked once per page load from the New York date, so resizes,
   focus and back/forward never re-roll; a tab left open past midnight keeps its three until reload. Dev builds
   accept ?date=YYYY-MM-DD (before the #) to preview another day; production ignores it (import.meta.env.DEV is a
   build-time false, so the branch is removed). */
const FEATURED_DATE = (() => {
  if (import.meta.env.DEV) {
    const d = new URLSearchParams(location.search).get('date');
    if (isDateKey(d)) return d;
  }
  return featuredDateKey();
})();
const FEATURED = pickFeatured(FEATURED_DATE, FEATURED_POOL, 3, FEATURED_PINS);

/* ---------- landing ---------- */
function landing(params = new URLSearchParams()) {
  state.token++;
  document.title = APP_NAME;
  const frame = shell();

  const nav = el('nav', 'band hnav');
  nav.setAttribute('aria-label', 'Site');
  const tLink = el('a', 'mc-link hnav-link', 'Top connections ↓'); // jumps to the Top connections band
  tLink.href = '#/';
  nav.append(logoCell(), tLink); // the link sits at the header's right end

  /* Two ruled bands: the title cell (headline + tagline), then search | Featured connections. */
  const main = el('main', 'home');
  const head = el('header', 'band home-head');
  const title = el('h1', 'home-title', APP_NAME);
  head.append(title, el('p', 'home-tag', TAGLINE));
  fitHomeTitle(title, APP_NAME);
  const row = el('div', 'band home-row');

  const left = el('div', 'home-search');
  const { box, input } = searchBox('big');
  const q = el('div', 'quick');
  q.append(el('span', 'ql', 'Try'));
  /* The chips sit in a rail of two rows (first half, second half): display: contents on desktop (unchanged), a
     sideways scroller on phones where each chip is as wide as its label and the rows end where they end. */
  const rail = el('div', 'qrail');
  const half = Math.ceil(TRY.length / 2);
  [TRY.slice(0, half), TRY.slice(half)].forEach((group) => {
    const r = el('div', 'qrow');
    group.forEach((p) => {
      const a = el('a', 'qb', p.name);
      a.href = '#/p/' + p.id;
      r.append(a);
    });
    rail.append(r);
  });
  const railEnd = () => rail.classList.toggle('at-end', rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 1);
  rail.addEventListener('scroll', railEnd, { passive: true });
  requestAnimationFrame(railEnd);
  q.append(rail);
  left.append(box, q);

  /* Featured connections: names now, counts once src/topConnections.json has loaded (the same counting function,
     pairSummary in src/pairings.js, as the table below and the profile drawer). */
  const feat = el('section', 'feat');
  feat.setAttribute('aria-labelledby', 'feat-h');
  const fh = el('h2', 'feat-h', 'Featured connections');
  fh.id = 'feat-h';
  /* The table's row anatomy without the rank: pair cell, then the count on the right (the button opens the pair
     drawer; the names stay profile links). Column labels as in the table, so the number is never unlabelled. */
  const fcols = el('div', 'feat-row feat-cols');
  fcols.setAttribute('aria-hidden', 'true');
  fcols.append(el('div', null, 'Pair'), el('div', 'tc-nh', 'Projects'));
  feat.append(fh, fcols);
  let featItems = [];
  const featRows = FEATURED.map((f, i) => {
    const r = el('div', 'feat-row');
    const n = el('span', 'tc-n pc-cap skel', '00');
    const btn = countButton('pc tc-pc', [n]);
    btn.disabled = true; // until the counts are in
    btn.onclick = () => openPair(featItems, i, btn);
    r.append(pairName(f.a, f.b, 'feat-pair'), btn);
    feat.append(r);
    return { f, n, btn };
  });
  row.append(left, feat);
  main.append(head, row);

  /* Top connections: precomputed pairs (scripts/build-top-connections.mjs), ranked here by src/pairings.js for the
     chosen pairing and era; no TMDB calls. The filter is one sentence with two native selects:
     "Most projects together between [pairing] [era]". Both live in the hash (#/?decade=1990s&pairing=actor-actor;
     defaults omitted); a choice pushes a history entry, and back/forward restore it (homeSync). 10 rows, then up to
     20 with Show more. The data is a separate chunk, loaded with import() when the homepage mounts. */
  const topBand = el('section', 'band topc');
  topBand.setAttribute('aria-labelledby', 'topc-h');
  const th = el('div', 'topc-head');
  const h = el('h2', null, 'Top connections');
  h.id = 'topc-h';
  /* The results count is announced to screen readers only (the visible "Top 10 of N pairs" line was removed). */
  const status = el('div', 'sr-only');
  status.setAttribute('aria-live', 'polite');
  th.append(h, status);

  const eras = connectionWindows(new Date().getFullYear());
  let wins = eras; // narrowed to eras with at least minRows pairs once the data is in
  let sel = parseTopParams(params, eras.map((w) => w.id));
  let shown = 10;
  let tableItems = []; // the rows shown, as pair-drawer items (set by render)
  let data = null;

  /* The sentence. Each select is a token: primary text, purple underline, a muted ▾, sized to its selected text. */
  const sentenceBox = el('div', 'topc-filter');
  const p = el('p', 'topc-sentence');
  const token = (label, options, onPick) => {
    const wrap = el('span', 'tok');
    const s = el('select');
    s.setAttribute('aria-label', label);
    options.forEach(([value, text]) => {
      const o = el('option', null, text);
      o.value = value;
      s.append(o);
    });
    s.onchange = () => onPick(s.value);
    s.setAttribute('aria-describedby', 'topc-lead');
    /* Desktop (fine pointer): a trigger + menu that reads and writes this select (src/menu.js). Touch: the select. */
    const m = attachMenu(s, 'topc-lead');
    wrap.append(s, chevron(), m.button);
    return { wrap, s, sync: m.sync };
  };
  const pairTok = token('Pairing', PAIRINGS.map((x) => [x.id, x.phrase]), (v) => pick({ ...sel, pairing: v }));
  const eraTok = token('Era', eras.map((w) => [w.id, w.phrase]), (v) => pick({ ...sel, decade: v }));
  const lead = el('span', 'topc-lead', 'Most projects together between');
  lead.id = 'topc-lead';
  /* "of" / "in the": static muted words, kept on one line with the era select (nowrap + a no-break space). */
  const connector = el('span', 'topc-conn');
  const eraGroup = el('span', 'topc-era');
  eraGroup.append(connector, '\u00a0', eraTok.wrap);
  p.append(lead, ' ', pairTok.wrap, ' ', eraGroup);
  sentenceBox.append(p);
  /* field-sizing: content sizes a select to its text where supported; elsewhere, measure the selected text. */
  const fits = CSS.supports('field-sizing', 'content');
  const sizeTok = (t) => {
    if (fits) return;
    const m = el('span', 'tok-measure', t.s.options[t.s.selectedIndex]?.text || '');
    t.wrap.append(m);
    t.s.style.width = Math.ceil(m.getBoundingClientRect().width) + 'px';
    m.remove();
  };

  const table = el('div', 'topc-table');
  table.setAttribute('role', 'table');
  table.setAttribute('aria-labelledby', 'topc-h');
  const hr = el('div', 'topc-row topc-cols');
  hr.setAttribute('role', 'row');
  /* Projects sits right after the pair (it was after Roles); the rank column is headed "#". */
  [['#', 'tc-rank'], ['Pair', 'tc-pair-h'], ['Projects', 'tc-nh'], ['Roles', 'tc-roles'], ['Years', 'tc-yrs']].forEach(([t, cls]) => {
    const c = el('div', cls, t);
    c.setAttribute('role', 'columnheader');
    hr.append(c);
  });
  const rowsBox = el('div', 'topc-rows');
  table.append(hr, rowsBox);

  /* Show 10 more (up to 20), then Show less. Changing either select resets to 10. */
  const moreRow = el('div', 'topc-more');
  const moreBtn = el('button', 'kc lab topc-more-b');
  moreBtn.type = 'button';
  moreBtn.onclick = () => {
    shown = shown > 10 ? 10 : 20;
    render(false);
  };
  moreRow.append(moreBtn);
  moreRow.hidden = true;
  const src = el('div', 'topc-src');

  /* Loading: ten skeleton rows at the real row height, so nothing moves when the data lands. */
  const skeleton = () => {
    rowsBox.replaceChildren(...Array.from({ length: 10 }, () => {
      const r = el('div', 'topc-row skel-row');
      r.setAttribute('aria-hidden', 'true');
      ['tc-rank', 'tc-pair', 'tc-nc', 'tc-roles', 'tc-yrs'].forEach((c) => r.append(el('div', c, el('i', 'skel-bar'))));
      return r;
    }));
    status.textContent = 'Loading…';
  };
  const failed = () => {
    const line = el('div', 'topc-empty');
    const retry = el('button', 'mc-link topc-retry', 'Retry');
    retry.type = 'button';
    retry.onclick = load;
    line.append('Top connections could not be loaded. ', retry);
    rowsBox.replaceChildren(line);
    status.textContent = '';
    featRows.forEach((r) => {
      r.n.classList.remove('skel');
      r.n.textContent = '–';
    });
  };

  const rankedFor = (w, prId, limit = Infinity) => rankPairs(data.pairs, w, prId, { limit });
  function render(animate) {
    pairTok.s.value = sel.pairing;
    eraTok.s.value = sel.decade;
    connector.textContent = connectorFor(sel.decade);
    pairTok.sync();
    eraTok.sync();
    sizeTok(pairTok);
    sizeTok(eraTok);
    if (!data) return;
    const win = wins.find((w) => w.id === sel.decade) || wins[0];
    /* a pairing with no pairs in this era can't be picked */
    [...pairTok.s.options].forEach((o) => (o.disabled = !rankedFor(win, o.value, 1).length));
    const all = rankedFor(win, sel.pairing, 20);
    const total = data.counts[sel.pairing]?.[win.id] ?? all.length;
    const ranked = all.slice(0, shown);
    /* the pair drawer's stepper walks exactly the rows shown, in this order */
    const win0 = wins.find((w) => w.id === sel.decade) || wins[0];
    const pr0 = PAIRINGS.find((x) => x.id === sel.pairing) || PAIRINGS[0];
    tableItems = ranked.map((t) => ({ a: t.a, b: t.b, count: t.projects, roles: t.roles, era: win0, pairing: pr0.id, scope: (win0.id === 'all' ? 'All time' : win0.label) + ' · ' + pr0.scope }));
    const countCell = (t, i) => {
      const b = countButton('pc tc-pc', [el('span', 'tc-n pc-cap', pad2(t.projects))]);
      b.dataset.pk = pairKey(tableItems[i]);
      b.setAttribute('aria-label', t.projects + ' projects together, ' + t.a.name + ' and ' + t.b.name + ': show the list');
      b.onclick = () => openPair(tableItems, i, b);
      return b;
    };
    const rows = ranked.map((t, i) => {
      const r = el('div', 'topc-row');
      r.setAttribute('role', 'row');
      [
        el('div', 'tc-rank', String(t.rank)),
        pairName(t.a, t.b, 'tc-pair'),
        countCell(t, i),
        el('div', 'tc-roles', t.roles.join(' + ')),
        el('div', 'tc-yrs', years(t.first, t.last)),
      ].forEach((c) => {
        c.setAttribute('role', 'cell');
        r.append(c);
      });
      return r;
    });
    if (!rows.length) rows.push(el('div', 'topc-empty', 'No pairs yet for this combination.'));
    rowsBox.replaceChildren(...rows);
    moreRow.hidden = all.length <= 10;
    moreBtn.textContent = shown > 10 ? 'Show less' : 'Show ' + Math.min(10, all.length - 10) + ' more';
    status.textContent = total ? 'Top ' + ranked.length + ' of ' + total.toLocaleString('en-US') + ' pairs' : 'No pairs';
    if (animate) {
      rowsBox.classList.remove('swap');
      void rowsBox.offsetWidth; // restart the crossfade
      rowsBox.classList.add('swap');
    }
  }
  /* A choice from the selects: new history entry, rows back to 10. An era that empties the pairing falls back. */
  function pick(next) {
    closePair(false);
    const hasPairs = (s) => !data || rankedFor(wins.find((w) => w.id === s.decade) || wins[0], s.pairing, 1).length > 0;
    let hash;
    ({ sel, hash } = applyChoice(next, hasPairs));
    shown = 10;
    if (location.hash !== hash && !(hash === '#/' && !location.hash)) history.pushState(null, '', hash);
    lastHash = location.hash;
    render(true);
  }
  /* Back/forward within the homepage: restore both selects without rebuilding the page. */
  homeSync = (q) => {
    const next = parseTopParams(q, wins.map((w) => w.id));
    if (next.decade === sel.decade && next.pairing === sel.pairing) return;
    closePair(false);
    sel = next;
    shown = 10;
    render(true);
  };

  const mine = state.token; // landing() bumped it; a newer page makes this one stale
  function load() {
    skeleton();
    import('./topConnections.json')
      .then((m) => {
        if (mine !== state.token) return; // left the homepage meanwhile
        data = m.default;
        wins = eras.filter((w) => w.id === 'all' || (data.counts.all[w.id] || 0) >= data.method.minRows);
        [...eraTok.s.options].forEach((o) => !wins.some((w) => w.id === o.value) && o.remove());
        if (!wins.some((w) => w.id === sel.decade)) sel = { ...sel, decade: 'all' };
        featItems = featRows.map(({ f, n, btn }) => {
          const pair = data.pairs.find((x) => x.a.id === Math.min(f.a.id, f.b.id) && x.b.id === Math.max(f.a.id, f.b.id));
          const s = pair && pairSummary(pair, ALL_TIME, 'all');
          const count = s ? s.projects : 0;
          const roles = s ? (s.a.id === f.a.id ? s.roles : [...s.roles].reverse()) : [];
          n.classList.remove('skel');
          n.textContent = pad2(count);
          const a = { ...f.a, g: (s && (s.a.id === f.a.id ? s.a : s.b).g) || 0 };
          const b = { ...f.b, g: (s && (s.a.id === f.b.id ? s.a : s.b).g) || 0 };
          const item = { a, b, count, roles, era: ALL_TIME, pairing: 'all', scope: 'all projects' };
          btn.disabled = !count;
          btn.dataset.pk = pairKey(item);
          btn.setAttribute('aria-label', count + ' projects together, ' + f.a.name + ' and ' + f.b.name + ': show the list');
          return item;
        });
        src.textContent = 'Counted from TMDB credits on ' + data.generatedAt + ': films with ' + data.method.minVotes + '+ votes, no documentaries, no shorts under ' + data.method.minRuntime + ' minutes. Two people count a project when both are credited on it as cast (any billing) or as director, writer, cinematographer, composer or editor; Self, archive footage and uncredited roles never count. Sequels count separately. A pair needs at least one of ' + data.method.seeds + ' seed names. Ties go to the pair with more distinct projects (franchises count once), then the most recent.';
        render(false);
      })
      .catch(failed);
  }

  /* ---------- pair drawer: the profile's shared-projects drawer in pair mode (renderPairDrawer in grid.js) ----------
     A count button opens it with the projects behind that number (same era and pairing, same classification as
     the build script: sharedProjects in data.js). ‹ › walk the rows shown (table or Featured), in that order.
     Slide, Esc, focus to × and back, as on profiles; a click outside closes it too. */
  const drawer = el('aside', 'drawer');
  drawer.hidden = true;
  drawer.setAttribute('role', 'region');
  frame.append(drawer);
  let dOpen = null; // { items, i, origin }
  const lists = new Map(); // pair + era + pairing -> { list, people } | { error }
  const listKey = (it) => pairKey(it) + '|' + it.era.id + '|' + it.pairing;
  function loadItem(it) {
    const k = listKey(it);
    if (lists.has(k)) return;
    lists.set(k, null);
    sharedProjects(it.a.id, it.b.id, data.method.minVotes)
      .then((res) => {
        const list = res.films.filter((f) => countsFor(f.bits, it.pairing) && f.year >= it.era.from && f.year <= it.era.to);
        if (list.length !== it.count && import.meta.env.DEV) {
          console.warn('[pair drawer] ' + it.a.name + ' × ' + it.b.name + ': the table says ' + it.count + ', TMDB now lists ' + list.length + ' (' + it.scope + '); showing the actual list', list.map((f) => f.year + ' ' + f.title));
        }
        lists.set(k, { list, people: res.people });
      })
      .catch((e) => lists.set(k, { error: e }))
      .finally(() => dOpen && listKey(dOpen.items[dOpen.i]) === k && renderPair());
  }
  function placePair() {
    if (drawer.hidden) return;
    if (mobilePlace(drawer)) return sheetMode(drawer, true, () => closePair(true));
    sheetMode(drawer, false);
    const f = frame.getBoundingClientRect();
    const inner = f.left + 1;
    const right = f.right - 1;
    /* Anchor: the Featured divider when it is a vertical line, else the 880 / 660 / 220 grid lines (as on profiles). */
    const featLine = getComputedStyle(feat).borderLeftWidth !== '0px' ? feat.getBoundingClientRect().left - inner + 1 : null;
    const line = [featLine, 880, 660, 220].filter((x) => x !== null).find((x) => right - (inner + x - 1) >= 320) ?? 220;
    const left = inner + line - 1;
    drawer.style.left = left + 'px';
    drawer.style.width = right - left + 'px';
    drawer.style.setProperty('--dr-head', nav.getBoundingClientRect().bottom + scrollY + 'px');
  }
  const onResize = () => (mine !== state.token ? removeEventListener('resize', onResize) : placePair());
  addEventListener('resize', onResize);
  function renderPair() {
    /* the drawer is rebuilt (list loaded, pair switched): keep focus on the same control */
    const f = document.activeElement;
    const keep = f && drawer.contains(f) ? ['dr-x', 'dr-prev', 'dr-next', 'dr-retry'].find((c) => f.classList.contains(c)) || 'dr-x' : null;
    drawRender();
    if (keep) (drawer.querySelector('.' + keep) || drawer.querySelector('.dr-x')).focus({ preventScroll: true });
  }
  function drawRender() {
    const it = dOpen.items[dOpen.i];
    const c = lists.get(listKey(it));
    const ok = c && c.list;
    /* roles beneath each name: every role they hold on the listed projects, else the table's */
    const person = (p, fallback) => {
      const info = (ok && c.people[p.id]) || {};
      const kinds = ok ? [...new Set(c.list.flatMap((f) => f.kinds[p.id] || []))] : [];
      const g = info.gender || p.g || 0;
      return { id: p.id, name: p.name, photo: info.photo || null, roles: kinds.length ? kinds.map((k) => (k === 'Actor' && g === 1 ? 'Actress' : k)) : [fallback].filter(Boolean) };
    };
    renderPairDrawer(drawer, { a: person(it.a, it.roles[0]), b: person(it.b, it.roles[1]), count: it.count, scope: it.scope }, c ? (c.error ? { error: true } : c.list) : null, {
      onClose: () => closePair(true),
      step: dOpen.items.length > 1 ? stepPair : null,
      rank: dOpen.i + 1,
      total: dOpen.items.length,
      href: (id) => '#/p/' + id,
      onRetry: () => {
        lists.delete(listKey(it));
        loadItem(it);
        renderPair();
      },
    });
  }
  function openPair(items, i, origin) {
    const same = dOpen && listKey(dOpen.items[dOpen.i]) === listKey(items[i]);
    if (same) return closePair(true);
    const wasOpen = !!dOpen;
    dOpen = { items, i, origin };
    loadItem(items[i]);
    renderPair();
    if (!wasOpen) {
      clearTimeout(drawer._t);
      drawer.hidden = false;
      placePair();
      drawer.getBoundingClientRect(); // commit the off-screen start so the slide runs
      drawer.classList.add('open');
      document.addEventListener('mousedown', outsidePair, true);
      onEsc = () => closePair(true);
    }
    drawer.querySelector('.dr-x').focus({ preventScroll: true });
  }
  function stepPair(d) {
    const n = dOpen.items.length;
    dOpen.i = (dOpen.i + d + n) % n;
    loadItem(dOpen.items[dOpen.i]);
    renderPair();
  }
  function closePair(refocus) {
    if (!dOpen) return;
    const last = dOpen.items[dOpen.i];
    const origin = dOpen.origin;
    dOpen = null;
    onEsc = null;
    sheetMode(drawer, false);
    document.removeEventListener('mousedown', outsidePair, true);
    drawer.classList.remove('open');
    const done = () => {
      if (dOpen) return;
      drawer.hidden = true;
      delete drawer.dataset.pid;
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) done();
    else drawer._t = setTimeout(done, 260); // the 240ms slide, plus a frame
    if (!refocus) return;
    /* back to the count of the pair last shown, if it is on screen; else the one that opened the drawer */
    const scope = (origin && origin.closest('.topc-rows, .feat')) || document;
    const t = scope.querySelector('.pc[data-pk="' + pairKey(last) + '"]') || origin;
    if (t && t.isConnected) t.focus({ preventScroll: true });
  }
  function outsidePair(e) {
    if (drawer.contains(e.target) || e.target.closest('.pc')) return; // a count button switches or toggles itself
    const origin = dOpen.origin;
    closePair(false);
    setTimeout(() => {
      if (!document.activeElement || document.activeElement === document.body) origin.focus({ preventScroll: true });
    }, 0);
  }

  topBand.append(th, sentenceBox, table, moreRow, src);
  render(false);
  load();

  const jump = (target) => (e) => {
    e.preventDefault();
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  tLink.onclick = jump(topBand);

  /* Clean break between the top section (nav, title, search + Featured) and Top connections, as on profile pages. */
  const { top, bottom } = splitFrame(frame);
  top.append(nav, main);
  bottom.append(topBand, footer());
  if (!mobile.matches) input.focus(); // phones would open the keyboard over the page
}

/* ---------- profile ---------- */
async function profilePage(id) {
  const my = ++state.token;
  document.title = APP_NAME; // until the profile loads
  const frame = shell();

  const nav = el('header', 'band pnav');
  const home = el('a', 'logo'); // icon cell + wordmark: one link home
  home.href = '#/';
  home.append(logoCell(), el('span', 'logo-word', APP_NAME));
  const { box } = searchBox('nav');
  nav.append(home, box);

  const main = el('main', 'pmain');
  /* Two panels with a clean break: the hero panel (nav, hero) closes with the hero's rule, the timeline panel
     opens with its own top rule, and between them (.pgap) there is only page background. Each panel draws its own
     frame lines, so they end and start at those rules. Until the profile loads, the break is hidden and the panels
     meet, so the frame lines run through. */
  const { top, gap, bottom } = splitFrame(frame);
  top.append(nav, main); // after the demo banner, if any
  gap.hidden = true;
  bottom.append(footer());

  const load = el('div', 'load');
  const lt = el('div', 'lt', 'Loading…');
  const bar = el('div', 'lbar');
  const fill = el('div', 'lfill');
  bar.append(fill);
  load.append(lt, bar);
  main.append(load);

  let profile;
  try {
    profile = await getProfile(id, (done, total, label) => {
      if (my !== state.token) return;
      lt.textContent = label || 'Loading credits…';
      if (total) fill.style.width = Math.round((done / total) * 100) + '%';
    });
  } catch (e) {
    if (my !== state.token) return;
    main.replaceChildren();
    const err = el('div', 'err');
    err.append(el('div', 'et', 'Couldn’t load this person'), el('div', 'em', String(e.message || e)));
    const r = el('button', 'qb', 'Try again');
    r.onclick = () => profilePage(id);
    err.append(r);
    main.append(err);
    return;
  }
  if (my !== state.token) return;

  document.title = profile.name + ' | ' + APP_NAME;

  main.replaceChildren();
  const strip = stripFrame();

  const tlHead = el('div', 'band tlh');
  const range = el('span', 'tlr');
  tlHead.append(el('h2', 'sec-h', 'Career timeline'), range);

  const key = el('div', 'band key');

  const ovBand = el('div', 'band ovb');
  const ovCell = el('div', 'ovc');
  const ov = el('div', 'ov');
  ov.setAttribute('aria-hidden', 'true');
  const ovi = el('div', 'ovi');
  const vp = el('div', 'vp');
  ov.append(ovi, vp);
  ovCell.append(ov);
  const ovl = el('div', 'ovl');
  const legend = el('div', 'ovt');
  legend.hidden = true;
  legend.append(el('i'), 'Together');
  ovl.append(el('div', 'lab', 'Overview'), legend);
  ovBand.append(ovl, ovCell);

  const wr = el('div', 'band wr');
  const sc = el('div', 'sc');
  wr.append(sc);
  const st = el('div', 'band status', HINT);
  const drawer = el('aside', 'drawer');
  drawer.hidden = true;
  drawer.setAttribute('role', 'region');

  main.append(hero(profile, strip), drawer);
  bottom.prepend(tlHead, key, ovBand, wr, st);
  gap.hidden = false;

  /* Pinned collaborator: { pid, label, origin: 'strip' | 'grid', wid }. One at a time. */
  let pin = null;
  let opener = null; // the pin that opened the drawer / sheet, for focus on close (the mobile list re-pins inside)
  let view = null;

  /* Drawer geometry: full viewport height (top 0, bottom 0 in CSS). Left edge on the Crew/Cast line (x = 880 inside
     the frame; 660 or 220 on narrow frames; the panels' 1px side borders sit on the frame's edges), right edge on the frame's right border. The header's height is measured from the nav band so its
     bottom line meets the nav band's bottom line. */
  function placeDrawer() {
    if (drawer.hidden) return; // geometry only matters while mounted
    if (mobilePlace(drawer)) return sheetMode(drawer, !!pin, () => closePin());
    sheetMode(drawer, false);
    const f = frame.getBoundingClientRect();
    const inner = f.left + 1;
    const right = f.right - 1;
    /* Narrow frames: step back to the next grid line that still leaves 320px (660: hero middle | strip, and a
       timeline column line; then 220: the label column), so the drawer's edge always lands on a line. */
    const line = [880, 660, 220].find((x) => right - (inner + x - 1) >= 320) ?? 220;
    const left = inner + line - 1;
    drawer.style.left = left + 'px';
    drawer.style.width = right - left + 'px';
    drawer.style.setProperty('--dr-head', nav.getBoundingClientRect().bottom + scrollY + 'px');
  }
  function returnFocus(p) {
    const t =
      (p.origin === 'all' && strip.querySelector('.cc-all')) ||
      (p.origin === 'strip' && strip.querySelector('.cct[data-pid="' + p.pid + '"]')) ||
      sc.querySelector('.pp[data-pid="' + p.pid + '"]' + (p.wid ? '[data-wid="' + p.wid + '"]' : '')) ||
      strip.querySelector('.cct[data-pid="' + p.pid + '"]');
    if (t) t.focus({ preventScroll: true });
  }
  function closePin() {
    if (!pin) return;
    const was = opener || pin;
    pin = null;
    opener = null;
    render();
    returnFocus(was);
  }
  function setPin(p, focusSel) {
    if (pin && pin.pid === p.pid) return focusSel ? null : closePin();
    if (!pin) opener = p;
    pin = p;
    render(true);
    (drawer.querySelector(focusSel || '.dr-x') || drawer.querySelector('.dr-x')).focus({ preventScroll: true });
  }
  onEsc = () => closePin();

  /* Drawer motion: slides in (320ms) and out (240ms); stays mounted until the close transition ends.
     prefers-reduced-motion: instant show/hide. Focus handling is the same either way. */
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  function showDrawer() {
    clearTimeout(drawer._t);
    if (!drawer.hidden && drawer.classList.contains('open')) return;
    drawer.hidden = false;
    placeDrawer();
    drawer.getBoundingClientRect(); // commit the off-screen start position so the slide runs
    drawer.classList.add('open');
  }
  function hideDrawer() {
    sheetMode(drawer, false);
    delete drawer.dataset.mode; // the mobile list starts fresh (scroll, selection) next time it opens
    delete drawer.dataset.sel;
    if (drawer.hidden) return;
    drawer.classList.remove('open');
    const done = () => {
      if (!pin) {
        drawer.hidden = true;
        delete drawer.dataset.pid;
      }
    };
    if (reduced.matches) return done();
    drawer._t = setTimeout(done, 260); // the 240ms slide, plus a frame
  }

  function render(scrollToPin) {
    if (pin) showDrawer();
    else hideDrawer();
    view = draw({ sc, ov, ovi, vp, st, strip, key, range, drawer }, profile, {
      pin,
      scrollToPin,
      onPin: setPin,
      onClose: closePin,
      order: state.order,
      onOrder: (m) => {
        state.order = m;
        history.replaceState(null, '', href(profile.id));
        render(true);
      },
      href,
      show: state.show,
      castExpanded: state.castExpanded,
      onToggleCast: () => {
        state.castExpanded = !state.castExpanded;
        render();
      },
      hint: HINT,
      onToggle: (t) => {
        state.show[t] = !state.show[t];
        render();
      },
      onOpen: (pid) => go(pid),
    });
  }
  render();
  /* Re-draw on width changes only: on phones the URL bar showing or hiding changes the height on every scroll. */
  let lastW = innerWidth;
  window.onresize = () => {
    if (innerWidth === lastW) return;
    lastW = innerWidth;
    render();
  };
  /* Crossing the mobile breakpoint swaps the timeline between the grid and the vertical list. */
  const onMode = () => {
    if (my !== state.token) return mobile.removeEventListener('change', onMode);
    if (pin && pin.pid == null) pin = null; // the mobile list with nobody open has no desktop equivalent
    if (pin) placeDrawer();
    render();
  };
  mobile.addEventListener('change', onMode);
  /* Mobile: the list scrolls with the page, so the overview's frame follows the window. */
  window.onscroll = () => mobile.matches && view && view.updVp();
}

/* ---------- router ---------- */
function route() {
  if (location.hash === lastHash) return; // a hashchange and a popstate for the same step
  lastHash = location.hash;
  closeAllMenus();
  const m = location.hash.match(/^#\/p\/([^?]+)(?:\?(.*))?$/);
  const q = location.hash.match(/^#?\/?\?(.*)$/);
  /* Back/forward between Top connections choices: the homepage stays; only the selects and rows change. */
  if (!m && homeSync) return homeSync(new URLSearchParams(q ? q[1] : ''));
  homeSync = null;
  onEsc = null;
  window.onscroll = null;
  resetSheets();
  if (m) {
    state.order = new URLSearchParams(m[2] || '').get('order') === 'pop' ? 'pop' : 'chrono';
    profilePage(decodeURIComponent(m[1]));
  }
  else {
    landing(new URLSearchParams(q ? q[1] : ''));
  }
}
window.addEventListener('hashchange', route);
window.addEventListener('popstate', route);
route();
