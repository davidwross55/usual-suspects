import './styles.css';
import './styles/links.css';
import { APP_NAME, DEMO, RULES } from './config.js';
import { search, getProfile } from './data.js';
import { img } from './tmdb.js';
import { draw, hero, stripFrame, fitName } from './grid.js';
import { TRY, TAGLINE } from './featured.js';
import { PAIRINGS, pairingById, rankPairs, connectionWindows } from './pairings.js';
import CONNECTIONS from './topConnections.json';

const app = document.getElementById('app');
const HINT = 'Click a collaborator tile or a ringed face to see shared projects · click any other face to open their page';
/* show: which work types are visible (key chips). Film and TV start on; at least one always stays on. Crew lanes are always on.
   order: 'chrono' or 'pop', mirrored in the hash as ?order=pop so it can be shared. */
const state = { trail: [], show: { film: true, tv: true }, castExpanded: false, order: 'chrono', token: 0 };
/* Esc closes the drawer of the current profile page (set per page, cleared on the homepage). */
let onEsc = null;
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
        state.trail = [];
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
function pairName(a, b, cls) {
  const d = el('div', cls);
  d.append(nameLink(a), ' ', el('span', 'x', '×'), ' ', nameLink(b));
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
  TRY.forEach((p) => {
    const a = el('a', 'qb', p.name);
    a.href = '#/p/' + p.id;
    q.append(a);
  });
  left.append(box, q);

  /* Featured connections: counts come from src/topConnections.json (built by scripts/build-top-connections.mjs). */
  const feat = el('section', 'feat');
  feat.setAttribute('aria-labelledby', 'feat-h');
  const fh = el('h2', 'feat-h', 'Featured connections');
  fh.id = 'feat-h';
  feat.append(fh);
  CONNECTIONS.featured.forEach((p) => {
    const r = el('div', 'feat-row');
    const top = el('div', 'feat-top');
    top.append(el('div', 'feat-n', pad2(p.count)), pairName(p.a, p.b, 'feat-pair'));
    const note = el('div', 'feat-note', 'Projects together' + (p.roles.length ? ' · ' + p.roles.join(' + ') : ''));
    r.append(top, note);
    feat.append(r);
  });
  row.append(left, feat);
  main.append(head, row);

  /* Top connections: precomputed pairs (scripts/build-top-connections.mjs), ranked here by src/pairings.js for the
     chosen era and pairing; no TMDB calls. Eras with fewer than minRows ALL pairs get no button. Both choices live in
     the hash (#/?decade=1990s&pairing=actor-actor; defaults omitted). 10 rows, then up to 20 with Show more. */
  const topBand = el('section', 'band topc');
  topBand.setAttribute('aria-labelledby', 'topc-h');
  const th = el('div', 'topc-head');
  const h = el('h2', null, 'Top connections');
  h.id = 'topc-h';
  const caption = el('div', 'topc-note');
  th.append(h, caption);
  const C = CONNECTIONS.counts;
  const wins = connectionWindows(new Date().getFullYear()).filter((w) => w.id === 'all' || (C.all[w.id] || 0) >= CONNECTIONS.method.minRows);
  let current = wins.find((w) => w.id === params.get('decade')) || wins[0];
  let pairing = pairingById(params.get('pairing'));
  let shown = 10;
  const rankedFor = (w, pr, limit = Infinity) => rankPairs(CONNECTIONS.pairs, w, pr.id, { limit });

  /* ERA: the radiogroup in the Order toggle's square style, as before. */
  const seg = el('div', 'seg decades');
  seg.setAttribute('role', 'radiogroup');
  seg.setAttribute('aria-labelledby', 'topc-era');
  const radios = wins.map((w) => {
    const b = el('button', 'lab', w.label);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.onclick = () => choose(w, false);
    seg.append(b);
    return b;
  });
  /* Arrow keys move the choice (radiogroup); Home/End jump to the ends. */
  seg.onkeydown = (e) => {
    const i = wins.indexOf(current);
    const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: wins.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    choose(wins[(to + wins.length) % wins.length], true);
  };
  const filterRow = (id, label, control) => {
    const r = el('div', 'topc-filter');
    const eb = el('div', 'topc-eb', label);
    eb.id = id;
    r.append(eb, control);
    return r;
  };

  /* PAIRING: the Film/TV key chips (square, bordered, filled square when on). Single-select, one always on; a
     pairing with no pairs in the current era is dimmed and disabled. */
  const pchips = el('div', 'kcs');
  pchips.setAttribute('role', 'group');
  pchips.setAttribute('aria-labelledby', 'topc-pairing');
  const pbtns = PAIRINGS.map((pr) => {
    const b = el('button', 'kc lab pairing');
    b.type = 'button';
    b.append(el('i', 'ks'), pr.label);
    b.onclick = () => {
      if (b.disabled || pr === pairing) return;
      pairing = pr;
      shown = 10;
      update(true);
    };
    pchips.append(b);
    return b;
  });

  const table = el('div', 'topc-table');
  table.setAttribute('role', 'table');
  table.setAttribute('aria-labelledby', 'topc-h');
  const hr = el('div', 'topc-row topc-cols');
  hr.setAttribute('role', 'row');
  ['Rank', 'Pair', 'Roles', 'Projects', 'Years'].forEach((t) => {
    const c = el('div', null, t);
    c.setAttribute('role', 'columnheader');
    hr.append(c);
  });
  const rowsBox = el('div', 'topc-rows');
  table.append(hr, rowsBox);

  /* Show 10 more (up to 20), then Show less. Changing either filter resets to 10. */
  const moreRow = el('div', 'topc-more');
  const moreBtn = el('button', 'kc lab topc-more-b');
  moreBtn.type = 'button';
  moreBtn.onclick = () => {
    shown = shown > 10 ? 10 : 20;
    update(false);
  };
  moreRow.append(moreBtn);

  function update(animate) {
    pbtns.forEach((b, i) => {
      const pr = PAIRINGS[i];
      const n = rankedFor(current, pr).length;
      b.disabled = n === 0;
      b.setAttribute('aria-pressed', String(pr === pairing));
      b.title = n === 0 ? 'No pairs in ' + (current.id === 'all' ? 'any era' : 'the ' + current.label) : '';
    });
    const all = rankedFor(current, pairing, 20);
    const ranked = all.slice(0, shown);
    caption.textContent = current.caption + (pairing.id === 'all' ? ' · well-known names only' : ' · ' + pairing.label.toLowerCase() + ' · at least one well-known name');
    const rows = ranked.map((t) => {
      const r = el('div', 'topc-row');
      r.setAttribute('role', 'row');
      [
        el('div', 'tc-rank', pad2(t.rank)),
        pairName(t.a, t.b, 'tc-pair'),
        el('div', 'tc-roles', t.roles.join(' + ')),
        el('div', 'tc-n', pad2(t.projects)),
        el('div', 'tc-yrs', years(t.first, t.last)),
      ].forEach((c) => {
        c.setAttribute('role', 'cell');
        r.append(c);
      });
      return r;
    });
    if (!rows.length) rows.push(el('div', 'topc-empty', 'No ' + (pairing.id === 'all' ? '' : pairing.label.toLowerCase() + ' ') + 'pairs with 2+ projects together in this era'));
    rowsBox.replaceChildren(...rows);
    moreRow.hidden = all.length <= 10;
    moreBtn.textContent = shown > 10 ? 'Show less' : 'Show ' + Math.min(10, all.length - 10) + ' more';
    const q = new URLSearchParams();
    if (current.id !== 'all') q.set('decade', current.id);
    if (pairing.id !== 'all') q.set('pairing', pairing.id);
    history.replaceState(null, '', '#/' + (q.toString() ? '?' + q : ''));
    if (animate) {
      rowsBox.classList.remove('swap');
      void rowsBox.offsetWidth; // restart the crossfade
      rowsBox.classList.add('swap');
    }
  }
  function choose(w, focus) {
    const changed = w !== current;
    current = w;
    radios.forEach((b, i) => {
      const on = wins[i] === w;
      b.setAttribute('aria-checked', String(on));
      b.setAttribute('aria-pressed', String(on)); // shares the Order toggle's styling
      b.tabIndex = on ? 0 : -1;
    });
    if (focus) radios[wins.indexOf(w)].focus();
    if (changed) shown = 10;
    /* the selected pairing has no pairs in this era: back to ALL CAST + CREW */
    if (!rankedFor(current, pairing, 1).length) pairing = PAIRINGS[0];
    update(changed);
  }

  topBand.append(
    th,
    filterRow('topc-era', 'Era', seg),
    filterRow('topc-pairing', 'Pairing', pchips),
    table,
    moreRow,
    el('div', 'topc-src', 'Counted from TMDB credits on ' + CONNECTIONS.generatedAt + ', films with ' + CONNECTIONS.method.minVotes + '+ votes, no documentaries, no shorts under ' + CONNECTIONS.method.minRuntime + ' minutes. All cast + crew: a director plus an actor, composer, editor, cinematographer or writer on the same film, both well-known. Role pairings count only the films where one person had each role (actors: top-billed; composer: original music), and need one well-known name. Sequels count separately. Ties go to the pair with more distinct projects (franchises count once), then the most recent.')
  );
  choose(current, false);

  const jump = (target) => (e) => {
    e.preventDefault();
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  tLink.onclick = jump(topBand);

  /* Clean break between the top section (nav, title, search + Featured) and Top connections, as on profile pages. */
  const { top, bottom } = splitFrame(frame);
  top.append(nav, main);
  bottom.append(topBand, footer());
  input.focus();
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
  home.onclick = () => (state.trail = []);
  const { box } = searchBox('nav');
  nav.append(home, box);

  const crumbs = el('nav', 'band crumbs');
  crumbs.setAttribute('aria-label', 'Trail');
  const main = el('main', 'pmain');
  /* Two panels with a clean break: the hero panel (nav, trail, hero) closes with the hero's rule, the timeline panel
     opens with its own top rule, and between them (.pgap) there is only page background. Each panel draws its own
     frame lines, so they end and start at those rules. Until the profile loads, the break is hidden and the panels
     meet, so the frame lines run through. */
  const { top, gap, bottom } = splitFrame(frame);
  top.append(nav, crumbs, main); // after the demo banner, if any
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

  // trail handling
  const at = state.trail.findIndex((t) => String(t.id) === String(profile.id));
  if (at >= 0) state.trail = state.trail.slice(0, at + 1);
  else state.trail.push({ id: profile.id, name: profile.name });

  const homeCrumb = el('a', 'mc-link', 'Home');
  homeCrumb.href = '#/';
  homeCrumb.onclick = () => (state.trail = []);
  crumbs.replaceChildren(homeCrumb);
  state.trail.forEach((t, i) => {
    crumbs.append(el('span', 'cs', '/'));
    if (i === state.trail.length - 1) {
      const cur = el('span', 'cur', t.name);
      cur.setAttribute('aria-current', 'page');
      crumbs.append(cur);
    } else {
      const a = el('a', 'mc-link', t.name);
      a.href = href(t.id);
      crumbs.append(a);
    }
  });

  main.replaceChildren();
  const strip = stripFrame();

  const tlHead = el('div', 'band tlh');
  const range = el('span', 'tlr');
  tlHead.append(el('h2', 'lab', 'Career timeline'), range);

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
  let view = null;

  /* Drawer geometry: full viewport height (top 0, bottom 0 in CSS). Left edge on the Crew/Cast line (x = 880 inside
     the frame; 660 or 220 on narrow frames; the panels' 1px side borders sit on the frame's edges), right edge on the frame's right border. The header's height is measured from the nav band so its
     bottom line meets the nav band's bottom line. */
  function placeDrawer() {
    if (drawer.hidden) return; // geometry only matters while mounted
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
      (p.origin === 'strip' && strip.querySelector('.cct[data-pid="' + p.pid + '"]')) ||
      sc.querySelector('.pp[data-pid="' + p.pid + '"]' + (p.wid ? '[data-wid="' + p.wid + '"]' : '')) ||
      strip.querySelector('.cct[data-pid="' + p.pid + '"]');
    if (t) t.focus({ preventScroll: true });
  }
  function closePin() {
    if (!pin) return;
    const was = pin;
    pin = null;
    render();
    returnFocus(was);
  }
  function setPin(p, focusSel) {
    if (pin && pin.pid === p.pid) return focusSel ? null : closePin();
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
  window.onresize = () => render();
}

/* ---------- router ---------- */
function route() {
  const m = location.hash.match(/^#\/p\/([^?]+)(?:\?(.*))?$/);
  onEsc = null;
  window.onscroll = null;
  if (m) {
    state.order = new URLSearchParams(m[2] || '').get('order') === 'pop' ? 'pop' : 'chrono';
    profilePage(decodeURIComponent(m[1]));
  }
  else {
    state.trail = [];
    const q = location.hash.match(/^#\/?\?(.*)$/);
    landing(new URLSearchParams(q ? q[1] : ''));
  }
}
window.addEventListener('hashchange', route);
route();
