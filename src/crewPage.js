/*
 * "Assemble the crew" page (#/crew daily, #/crew/play free play, #/crew/play/<id> free play with an anchor).
 * Rules in src/crew.js, data in src/crewData.js. Main.js passes its page chrome (shell, footer, logo cell) in, so
 * this module never imports main.js.
 *
 * Layout: the header (the premise; under 1100px also a compact anchor strip), then the play area. From 1100px three
 * columns: the anchor card | the board (eight squares around the live score card, crossover connectors, legend) |
 * a panel (search, message, your crew, hints and swaps, progress + Submit). Narrower, one column: the search sticks
 * to the top, then the board, your crew, hints, and a sticky bar (Hint, swaps left, Submit).
 * After Submit the panel becomes the results: score, breakdown with receipts, your crew, Share and Play again; the
 * board toggles between your crew and the strongest crew.
 */
import './styles/crew.css';
import { DEMO } from './config.js';
import { api, img } from './tmdb.js';
import { search } from './data.js';
import { featuredDateKey } from './rotation.js';
import { crewData } from './crewData.js';
import {
  WEIGHTS, anchorKind, slotsFor, collaborators, placePick, placedRole, pickMessage, removePick, swapsLeft, livePoints,
  scoreCrew, liveTotal, breakdown, connectorsFor, benchmarkPicks, percentOf, dailyAnchor, crewNumber, shareText,
  nextHint, sharedFilms, foundHints, resultMeta, playAgainAnchor, SHARE_URL,
} from './crew.js';

const el = (tag, cls, txt) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
};
const SVG = 'http://www.w3.org/2000/svg';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const D = crewData(api);
const STORE = 'us-crew-';
const PLAYED = 'us-crew-played-';
let dataFile = null;
const loadData = () => (dataFile ||= import('./crewData.json').then((m) => m.default));
const store = {
  get(k) {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null');
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};
/* anchors played today (daily and free play), so Play again deals someone new */
const playedToday = (date) => store.get(PLAYED + date) || [];
const markPlayed = (date, id) => {
  const list = playedToday(date);
  if (!list.includes(id)) store.set(PLAYED + date, [...list, id]);
};
const ROLE_NOUN = { Actor: 'actor', Director: 'director', Composer: 'composer', Cinematographer: 'cinematographer', Editor: 'editor', Writer: 'writer', Producer: 'producer' };
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const capital = (w) => w.charAt(0).toUpperCase() + w.slice(1);

/* A face: the photo (face-focused crop), or initials on the face gradient. */
function face(name, path, cls = 'cr-face', size = 'w185') {
  const f = el('span', cls);
  if (path) {
    const i = el('img');
    i.src = img(path, size);
    i.alt = '';
    i.loading = 'lazy';
    f.append(i);
  } else f.append(el('span', 'cr-ini', String(name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('')));
  return f;
}
function poster(path, cls = 'cr-poster') {
  const p = el('span', cls);
  if (path) {
    const i = el('img');
    i.src = img(path, 'w92');
    i.alt = '';
    i.loading = 'lazy';
    p.append(i);
  }
  return p;
}
const pill = (n) => el('span', 'cr-pill', n < 0 ? '−' + -n : '+' + n);

/* ---------- page ---------- */
/* chrome: { shell(), footer(), logoCell(), appName }. mode: 'daily' | 'play'. anchorId: free play's anchor, if any. */
export function crewPage(chrome, mode, anchorId = null) {
  const frame = chrome.shell();
  const nav = el('header', 'band pnav cr-nav');
  const home = el('a', 'logo');
  home.href = '#/';
  home.append(chrome.logoCell(), el('span', 'logo-word', chrome.appName));
  const tabs = el('nav', 'cr-tabs');
  tabs.setAttribute('aria-label', 'Game');
  [['Daily', '#/crew', mode === 'daily'], ['Free play', '#/crew/play', mode === 'play']].forEach(([t, h, on]) => {
    const a = el('a', 'mc-link cr-tab', t);
    a.href = h;
    if (on) a.setAttribute('aria-current', 'page');
    tabs.append(a);
  });
  nav.append(home, tabs);
  const main = el('main', 'crew');
  frame.append(nav, main, chrome.footer());
  document.title = 'Assemble the crew · ' + chrome.appName;

  if (DEMO) {
    main.append(el('p', 'band cr-note', 'The crew game needs TMDB data. Add VITE_TMDB_TOKEN to .env.'));
    return;
  }
  if (mode === 'daily') return daily(main);
  if (anchorId == null) return chooseAnchor(main);
  return game(main, { anchorId: +anchorId, mode: 'play', date: featuredDateKey() });
}

async function daily(main) {
  const date = featuredDateKey();
  const status = el('p', 'band cr-note', 'Dealing today’s anchor…');
  main.append(status);
  let data;
  try {
    data = await loadData();
  } catch {
    status.textContent = 'Couldn’t load today’s game. Check your connection and try again.';
    return;
  }
  const a = dailyAnchor(date, data.daily);
  status.remove();
  game(main, { anchorId: a.id, mode: 'daily', date, number: crewNumber(date), ref: data.wellKnown });
}

/* Free play without an anchor: search for a director or an actor, or deal a random director. */
function chooseAnchor(main) {
  const head = el('section', 'band cr-head');
  head.append(el('p', 'lab cr-eyebrow', 'Assemble the crew · Free play'), el('h1', 'cr-title', 'Pick an anchor'), el('p', 'cr-lede', 'Any director or actor. You’ll build the crew around them.'));
  const box = el('div', 'band cr-pick');
  const sb = searchBox('Search a director or an actor', (r) => {
    if (!anchorKind(r.dept)) return sb.say('Pick a director or an actor. ' + r.name + ' is known for ' + String(r.dept || 'other work').toLowerCase() + '.', 'error');
    location.hash = '#/crew/play/' + r.id;
  });
  const random = el('button', 'cr-ghost cr-random', 'Deal me a random director');
  random.type = 'button';
  random.onclick = async () => {
    const date = featuredDateKey();
    const data = await loadData().catch(() => null);
    if (!data) return sb.say('Couldn’t load the director list. Try again in a moment.', 'error');
    const a = playAgainAnchor(data.daily, { daily: dailyAnchor(date, data.daily).id, played: playedToday(date) });
    if (a) location.hash = '#/crew/play/' + a.id;
    else sb.say('You’ve played every director today. Search for anyone instead.');
  };
  box.append(sb.root, random);
  main.append(head, box);
  sb.input.focus();
}

/*
 * One search box (a combobox): the field with its typeahead list, and a message line under the field (role=status).
 * onPick(result, faceElement). meta(result): the line under each name (never connection info). Arrow keys move
 * through the list, Enter picks, Esc closes; pressing a result never takes focus from the field, so the keyboard
 * stays up on phones.
 */
let boxSeq = 0;
function searchBox(placeholder, onPick, meta = (r) => [r.dept, (r.known || []).join(', ')].filter(Boolean).join(' · ')) {
  const id = 'cr-sb-' + ++boxSeq;
  const root = el('div', 'cr-search');
  const field = el('div', 'cr-field');
  const input = el('input', 'cr-input');
  input.type = 'search';
  input.placeholder = placeholder;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.enterKeyHint = 'search';
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-label', placeholder);
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', id);
  const list = el('div', 'cr-results');
  list.id = id;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Results');
  list.hidden = true;
  const msg = el('p', 'cr-msg');
  msg.setAttribute('role', 'status');
  field.append(input, list);
  root.append(field, msg);
  let rows = [];
  let active = -1;
  let timer = 0;
  let seq = 0;
  const say = (t, tone = '') => {
    msg.textContent = t || '';
    msg.dataset.tone = tone;
  };
  const show = (on) => {
    list.hidden = !on || !list.childNodes.length;
    input.setAttribute('aria-expanded', String(!list.hidden));
  };
  const setActive = (i) => {
    active = i;
    rows.forEach((r, k) => r.el.setAttribute('aria-selected', String(k === i)));
    if (rows[i]) {
      input.setAttribute('aria-activedescendant', rows[i].el.id);
      rows[i].el.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };
  const reset = () => {
    seq++;
    rows = [];
    list.replaceChildren();
    setActive(-1);
    show(false);
  };
  const clear = () => {
    input.value = '';
    reset();
  };
  const choose = (i) => {
    const r = rows[i];
    if (r) onPick(r.data, r.el.querySelector('.cr-res-f'));
  };
  input.oninput = () => {
    clearTimeout(timer);
    say('');
    const q = input.value.trim();
    if (q.length < 2) return reset();
    timer = setTimeout(async () => {
      const my = ++seq;
      let res;
      try {
        res = await search(q);
      } catch {
        if (my === seq) say('Search isn’t working right now. Try again in a moment.', 'error');
        return;
      }
      if (my !== seq) return;
      rows = res.slice(0, 8).map((r, k) => {
        const o = el('div', 'cr-res');
        o.id = id + '-' + k;
        o.setAttribute('role', 'option');
        const t = el('span', 'cr-res-t');
        t.append(el('span', 'cr-res-n', r.name), el('span', 'cr-res-m', meta(r)));
        o.append(face(r.name, r.photo, 'cr-res-f', 'w92'), t);
        o.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus (and the phone keyboard) in the field
        o.onclick = () => choose(k);
        return { el: o, data: r };
      });
      list.replaceChildren(...(rows.length ? rows.map((r) => r.el) : [el('p', 'cr-empty', 'No one found for “' + q + '”')]));
      setActive(rows.length ? 0 : -1);
      show(document.activeElement === input);
    }, 220);
  };
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!rows.length) return;
      e.preventDefault();
      show(true);
      setActive(Math.max(0, Math.min(rows.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (rows.length && !list.hidden) choose(Math.max(0, active));
    } else if (e.key === 'Escape' && !list.hidden) {
      e.preventDefault();
      show(false);
    }
  };
  input.onfocus = () => show(true);
  input.onblur = () => setTimeout(() => document.activeElement !== input && show(false), 120);
  return { root, input, say, clear, show };
}

/* ---------- one game ---------- */
async function game(main, opts) {
  const { anchorId, mode, date, number } = opts;
  const head = el('section', 'band cr-head');
  const status = el('p', 'cr-sub', 'Loading…');
  const eyebrow = mode === 'daily' ? 'Daily #' + number : 'Free play';
  head.append(el('p', 'lab cr-eyebrow', 'Assemble the crew · ' + eyebrow), status);
  main.append(head);
  const failed = () => (status.textContent = 'Couldn’t load this game. Check your connection and try again.');

  let anchor;
  let data;
  try {
    [anchor, data] = await Promise.all([
      D.anchorIndex(anchorId, (n, of) => (status.textContent = 'Reading their films… ' + n + ' / ' + of)),
      loadData(),
    ]);
  } catch {
    return failed();
  }
  if (!main.isConnected) return;
  const ref = opts.ref || data.wellKnown;
  const kind = mode === 'daily' ? 'director' : anchorKind(anchor.dept);
  if (!kind || !anchor.films.length) {
    status.textContent = !kind ? 'Pick a director or an actor to build a crew around.' : 'We couldn’t find enough of ' + anchor.name + '’s films to build a crew. Try someone else.';
    const a = el('a', 'mc-link cr-again', 'Pick another anchor →');
    a.href = '#/crew/play';
    if (mode === 'play') head.append(a);
    return;
  }
  const collab = collaborators(anchor);
  const slots = slotsFor(kind);
  const core = slots.filter((s) => s.core);
  const slotAt = (pos) => slots.find((x) => x.pos === pos);
  status.textContent = 'Finding their closest collaborators…';
  let ranked;
  try {
    const need = {};
    slots.forEach((s) => (need[s.group] = (need[s.group] || 0) + 1));
    ({ ranked } = await D.wellKnownRanked(anchor, collab, ref, need));
  } catch {
    return failed();
  }
  if (!main.isConnected) return;
  markPlayed(date, anchor.id);
  const bench = benchmarkPicks(slots, ranked);
  const topActors = ranked.Actor || [];
  const hintTargets = slots.filter((s) => s.group === 'Actor').map((s) => bench[s.pos]).filter((x) => x != null);
  const people = new Map(); // pid -> { name, photo }
  const who = (pid) => people.get(pid) || { name: anchor.names.get(pid) || '', photo: anchor.photos.get(pid) || null };
  const first = anchor.name;
  const roleOf = (s, pid) => (s.kind === 'flex' ? capital(ROLE_NOUN[placedRole(s, collab, pid)]) : s.label);

  /* header: the premise, and (narrow screens) the anchor strip */
  const title = el('h1', 'cr-title', 'Build ' + first + '’s crew');
  const obj = anchor.gender === 2 ? 'him' : anchor.gender === 1 ? 'her' : first;
  const poss = anchor.gender === 2 ? 'his' : anchor.gender === 1 ? 'her' : first + '’s';
  const lede = el('p', 'cr-lede', 'Pick the people ' + first + ' keeps coming back to. The more films they’ve made with ' + obj + ', the more points you score.');
  status.textContent = (kind === 'director'
    ? 'Fill the four actor squares to submit. Two extra actors and two Flex crew squares (a composer, cinematographer, editor, writer or producer) are optional and score more.'
    : 'Fill the four co-star squares to submit. Two extra co-stars, a director and a Flex crew square are optional and score more.')
    + ' Search for anyone and we’ll place them. Placing is free; removing someone uses one of your ' + WEIGHTS.swaps + ' swaps. One submission.';
  const strip = el('div', 'cr-strip');
  const stripT = el('div', 'cr-strip-t');
  stripT.append(el('span', 'lab cr-strip-l', (kind === 'director' ? 'Director' : 'Actor') + ' · ' + eyebrow), el('span', 'cr-strip-n', first));
  strip.append(face(first, anchor.photo, 'cr-strip-f', 'w185'), stripT);
  head.insertBefore(title, status);
  head.insertBefore(lede, status);
  head.append(strip);

  /* state: picks by board position, hints and swaps used; the daily game is saved as it goes */
  const saveKey = mode === 'daily' ? STORE + date : null;
  let saved = saveKey ? store.get(saveKey) : null;
  if (saved && saved.anchorId !== anchor.id) saved = null;
  const picks = {};
  if (saved) Object.entries(saved.picks || {}).forEach(([pos, pid]) => pid != null && slotAt(+pos) && (picks[pos] = pid));
  const hints = saved && Array.isArray(saved.hints) ? saved.hints : [];
  let swapsUsed = saved ? saved.swapsUsed || 0 : 0;
  if (saved) Object.entries(saved.people || {}).forEach(([k, v]) => people.set(+k, v));
  const save = (done = false) => {
    if (!saveKey) return;
    const keep = {};
    Object.values(picks).forEach((pid) => (keep[pid] = who(pid)));
    store.set(saveKey, { anchorId: anchor.id, picks, people: keep, hints, swapsUsed, done });
  };

  /* live crossovers: recomputed after every change (cached calls), then the score card and connectors redraw */
  let shared = () => [];
  let crossSeq = 0;
  async function refreshCrossovers() {
    const my = ++crossSeq;
    const ids = Object.values(picks);
    if (ids.length < 2) {
      shared = () => [];
      return renderLive();
    }
    try {
      const map = await D.crossovers(ids, anchor);
      if (my !== crossSeq) return;
      shared = D.pairGetter(map);
    } catch {
      return;
    }
    renderLive();
  }
  const fullPicks = (p) => Object.fromEntries(slots.map((s) => [s.pos, p[s.pos] ?? null]));
  const liveRes = () => scoreCrew({ slots, picks: fullPicks(picks), collab, hints: hints.length, shared });

  /* ---- the play area ---- */
  const play = el('section', 'band cr-play');
  const anchorCell = el('aside', 'cr-anchorcell');
  const card = el('div', 'cr-acard');
  const acap = el('div', 'cr-acap');
  acap.append(el('span', 'lab cr-acard-l', (kind === 'director' ? 'Director' : 'Actor') + ' · ' + eyebrow), el('span', 'cr-acard-n', first), el('span', 'cr-acard-m', plural(anchor.films.length, 'film') + ' · ' + anchor.from + '–' + anchor.to));
  card.append(face(first, anchor.photo, 'cr-acard-f', 'h632'), acap);
  anchorCell.append(card);

  const boardCell = el('div', 'cr-boardcell');
  const seg = el('div', 'cr-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Show');
  seg.hidden = true;
  const bwrap = el('div', 'cr-bwrap');
  const board = el('div', 'cr-board');
  board.setAttribute('role', 'group');
  board.setAttribute('aria-label', 'Your crew');
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'cr-links');
  svg.setAttribute('aria-hidden', 'true');
  const pills = el('div', 'cr-xpills');
  bwrap.append(board, svg, pills);
  const legend = el('p', 'cr-legend');
  legend.append(el('span', 'cr-legend-sw'), el('span', '', 'Crossover: also made a film together without ' + first + '. +1 per film, up to +' + WEIGHTS.linkCap + ' per pair.'));
  const xinfo = el('p', 'cr-xinfo');
  xinfo.setAttribute('aria-live', 'polite');
  boardCell.append(seg, bwrap, legend, xinfo);

  const searchCell = el('div', 'cr-searchcell');
  const sb = searchBox(kind === 'director' ? 'Search actors and crew' : 'Search co-stars, directors and crew', onPick, (r) => resultMeta(r, anchor.allFilmIds));
  searchCell.append(sb.root);
  /* narrow screens: focusing the search pins it to the top, so the results and the board share the space the
     keyboard leaves */
  const narrow = matchMedia('(max-width: 1099px)');
  const pin = () => narrow.matches && searchCell.getBoundingClientRect().top > 1 && searchCell.scrollIntoView({ block: 'start' });
  sb.input.addEventListener('focus', () => setTimeout(pin, 60));
  sb.input.addEventListener('input', pin);

  const crewCell = el('div', 'cr-crewcell');
  const crewHead = el('div', 'cr-crew-head');
  const count = el('p', 'cr-count');
  count.setAttribute('aria-live', 'polite');
  crewHead.append(el('h2', 'lab cr-crew-lab', 'Your crew'), count);
  const crewList = el('div', 'cr-crewlist');
  crewCell.append(crewHead, crewList);

  const hintCell = el('div', 'cr-hintcell');
  const hintHead = el('div', 'cr-hint-head');
  const hintBtn = el('button', 'cr-ghost cr-hint-btn');
  hintBtn.type = 'button';
  const swapsEl = el('span', 'cr-swaps');
  const hintCtl = el('div', 'cr-hint-ctl');
  hintCtl.append(swapsEl, hintBtn);
  hintHead.append(el('h2', 'lab cr-hint-lab', 'Hints'), hintCtl);
  const hintNote = el('p', 'cr-hint-note', 'A hint shows a film one of ' + first + '’s closest collaborators was in, never their name. Each costs ' + WEIGHTS.hintCost + ' points.');
  const hintList = el('div', 'cr-hint-list');
  hintCell.append(hintHead, hintNote, hintList);

  const bar = el('div', 'cr-bar');
  const barCount = el('p', 'cr-count cr-bar-count');
  const hintBtnM = el('button', 'cr-ghost cr-hint-btn cr-hint-m');
  hintBtnM.type = 'button';
  const swapsM = el('span', 'cr-swaps cr-swaps-m');
  const submit = el('button', 'cr-submit', 'Submit crew');
  submit.type = 'button';
  bar.append(barCount, hintBtnM, swapsM, submit);
  play.append(anchorCell, boardCell, searchCell, crewCell, hintCell, bar);
  main.append(play);

  /* ---- squares ---- */
  let armed = null; // a filled square waiting for a second tap to remove (removing uses a swap)
  let armTimer = 0;
  function scoreCard(total, sub) {
    const c = el('div', 'cr-cell cr-scorecard');
    const t = el('span', 'cr-sc-t');
    const num = el('span', 'cr-sc-num');
    num.append(el('span', 'cr-sc-pts', String(total)), el('span', 'cr-sc-unit', 'pts'));
    t.append(el('span', 'lab cr-sc-l', 'Score'), num);
    if (sub) t.append(el('span', 'cr-sc-sub', sub));
    c.append(t);
    c.setAttribute('role', 'status');
    c.setAttribute('aria-label', 'Score: ' + total + ' points' + (sub ? ', ' + sub : ''));
    return c;
  }
  /* the caption strip under the photo: the name, then the role and films together; the +N pill sits in the photo's
     bottom corner, clear of the face */
  function caption(label, name, films, extra = null) {
    const cap = el('span', 'cr-cap');
    const metaRow = el('span', 'cr-meta');
    metaRow.append(el('span', 'lab cr-role', label), el('span', 'cr-films', plural(films, 'film')));
    if (extra) metaRow.append(extra);
    cap.append(el('span', 'cr-name', name), metaRow);
    return cap;
  }
  const photoOf = (p, points) => {
    const ph = el('span', 'cr-photo');
    ph.append(face(p.name, p.photo), pill(points));
    return ph;
  };
  function slotCell(s) {
    const pid = picks[s.pos];
    const cls = 'cr-cell cr-slot ' + (s.core ? 'cr-core' : 'cr-extra') + ' cr-k-' + s.kind;
    if (pid != null) {
      const p = who(pid);
      const pts = livePoints(collab, pid);
      const films = (collab.get(pid) || { projects: 0 }).projects;
      const label = roleOf(s, pid);
      const left = swapsLeft(swapsUsed);
      const b = el(left ? 'button' : 'div', cls + ' cr-filled' + (armed === s.pos ? ' cr-armed' : '') + (left ? '' : ' cr-locked'));
      const photo = photoOf(p, pts);
      if (left) photo.append(el('span', 'cr-rm', '×'));
      if (armed === s.pos) photo.append(el('span', 'cr-confirm', 'Tap again to remove. Uses 1 of ' + left + ' swaps'));
      b.append(photo, caption(label, p.name, films));
      const desc = label + ': ' + p.name + ', ' + plural(films, 'film') + ', +' + pts + '. ';
      if (left) {
        b.type = 'button';
        b.setAttribute('aria-label', desc + (armed === s.pos ? 'Press again to remove (uses a swap)' : 'Remove (uses a swap, ' + left + ' left)'));
        b.onclick = () => tapFilled(s.pos);
      } else b.setAttribute('aria-label', desc + 'No swaps left');
      return b;
    }
    const b = el('button', cls);
    b.type = 'button';
    const sub = s.kind === 'flex' ? 'Composer, cinematographer, editor…' : s.core ? '' : s.kind === 'director' ? 'Bonus' : 'Optional';
    b.append(el('span', 'cr-plus', '+'), el('span', 'lab cr-role', s.label), sub ? el('span', 'cr-opt', sub) : '');
    b.setAttribute('aria-label', s.label + (s.core ? '' : ', optional') + ': empty. Search to fill');
    b.onclick = () => sb.input.focus();
    return b;
  }
  function tapFilled(pos) {
    if (armed !== pos) {
      armed = pos;
      clearTimeout(armTimer);
      armTimer = setTimeout(() => {
        armed = null;
        if (board.isConnected && !play.classList.contains('cr-done')) renderBoard();
      }, 4000);
      renderBoard();
      board.children[pos]?.focus();
      return;
    }
    clearTimeout(armTimer);
    armed = null;
    remove(pos);
  }

  function renderBoard() {
    const res = liveRes();
    board.replaceChildren(...Array.from({ length: 9 }, (_, pos) => (pos === 4 ? scoreCard(liveTotal(res)) : slotCell(slotAt(pos)))));
    const n = core.filter((s) => picks[s.pos] != null).length;
    const extra = slots.filter((s) => !s.core && picks[s.pos] != null).length;
    const line = n + ' of ' + core.length + ' core squares filled' + (extra ? ' · ' + extra + ' optional' : '');
    count.textContent = line;
    barCount.textContent = line;
    submit.disabled = n < core.length;
    const left = swapsLeft(swapsUsed);
    swapsEl.textContent = 'Swaps left: ' + left;
    swapsM.textContent = 'Swaps ' + left;
    swapsM.setAttribute('aria-label', 'Swaps left: ' + left);
    renderHints();
    renderCrewList(res);
    drawLinks(res);
  }
  function renderLive() {
    if (play.classList.contains('cr-done')) return;
    const res = liveRes();
    const sc = board.children[4];
    if (sc) board.replaceChild(scoreCard(liveTotal(res)), sc);
    drawLinks(res);
    renderCrewList(res);
  }

  /* ---- crossover connectors: a track inside the score card's border, so no face or name is ever covered ---- */
  const STATION = { 0: 0, 1: 1, 2: 2, 5: 3, 8: 4, 7: 5, 6: 6, 3: 7 }; // clockwise around the score card
  let activeLink = null;
  let shownRes = null; // after Submit: the result on the board
  function drawLinks(res) {
    svg.replaceChildren();
    pills.replaceChildren();
    const links = connectorsFor(res).filter((l) => l.from != null && l.to != null);
    const center = board.children[4];
    if (activeLink != null && activeLink >= links.length) activeLink = null;
    if (activeLink == null) xinfo.textContent = '';
    if (!links.length || !center) return;
    /* layout boxes (offsets ignore transforms, so a square still flying in is measured where it lands) */
    const rel = (e) => ({ x0: e.offsetLeft, y0: e.offsetTop, x1: e.offsetLeft + e.offsetWidth, y1: e.offsetTop + e.offsetHeight });
    const c = rel(center);
    svg.setAttribute('viewBox', '0 0 ' + bwrap.offsetWidth + ' ' + bwrap.offsetHeight);
    const w = c.x1 - c.x0;
    const base = Math.max(6, w * 0.06);
    const lane = Math.max(3, w * 0.028);
    const lanes = Math.max(1, Math.floor((w * 0.17 - base) / lane) + 1);
    const ring = (d) => {
      const x0 = c.x0 + d;
      const y0 = c.y0 + d;
      const x1 = c.x1 - d;
      const y1 = c.y1 - d;
      const mx = (x0 + x1) / 2;
      const my = (y0 + y1) / 2;
      return [[x0, y0], [mx, y0], [x1, y0], [x1, my], [x1, y1], [mx, y1], [x0, y1], [x0, my]];
    };
    /* where a square's connector leaves it: the middle of its inner edge, or its inner corner */
    const door = (pos) => {
      const r = rel(board.children[pos]);
      const mx = (r.x0 + r.x1) / 2;
      const my = (r.y0 + r.y1) / 2;
      return { 0: [r.x1, r.y1], 1: [mx, r.y1], 2: [r.x0, r.y1], 3: [r.x1, my], 5: [r.x0, my], 6: [r.x1, r.y0], 7: [mx, r.y0], 8: [r.x0, r.y0] }[pos];
    };
    const placed = [];
    links.forEach((l, k) => {
      const pts = ring(base + (k % lanes) * lane);
      const a = STATION[l.from];
      const b = STATION[l.to];
      let diff = (b - a + 8) % 8;
      const dir = diff <= 4 ? 1 : -1;
      if (dir < 0) diff = 8 - diff;
      const route = [];
      for (let i = 0; i <= diff; i++) route.push((a + dir * i + 8) % 8);
      let d = 'M' + door(l.from).join(' ') + ' L' + pts[route[0]].join(' ');
      for (let i = 1; i < route.length; i++) {
        const st = route[i];
        if (st % 2 === 0 && i < route.length - 1) {
          d += ' Q' + pts[st].join(' ') + ' ' + pts[route[i + 1]].join(' '); // round the corner
          i++;
        } else d += ' L' + pts[st].join(' ');
      }
      d += ' L' + door(l.to).join(' ');
      const g = document.createElementNS(SVG, 'path');
      g.setAttribute('d', d);
      g.setAttribute('class', 'cr-link' + (activeLink === k ? ' on' : ''));
      svg.append(g);
      /* the pill: halfway along the route, nudged off a pill already there */
      const n = route.length;
      const P = (i) => pts[route[i]];
      let [x, y] = n % 2 ? P((n - 1) / 2) : [(P(n / 2 - 1)[0] + P(n / 2)[0]) / 2, (P(n / 2 - 1)[1] + P(n / 2)[1]) / 2];
      for (let t = 0; t < 8 && placed.some(([px, py]) => Math.abs(px - x) < 30 && Math.abs(py - y) < 20); t++) {
        const cx = (c.x0 + c.x1) / 2;
        const cy = (c.y0 + c.y1) / 2;
        x += Math.abs(x - cx) > Math.abs(y - cy) ? 0 : 16 * (t % 2 ? -1 : 1) * (t + 1);
        y += Math.abs(x - cx) > Math.abs(y - cy) ? 12 * (t % 2 ? -1 : 1) * (t + 1) : 0;
      }
      placed.push([x, y]);
      const p = el('button', 'cr-xpill' + (activeLink === k ? ' on' : ''), '+' + l.points);
      p.type = 'button';
      p.style.left = x + 'px';
      p.style.top = y + 'px';
      const text = who(l.a).name + ' & ' + who(l.b).name + ': also together in ' + l.films.map((f) => f.title + ' (' + f.year + ')').join(', ') + '. +' + l.points;
      p.setAttribute('aria-label', 'Crossover. ' + text);
      const show = () => {
        activeLink = k;
        svg.querySelectorAll('.cr-link').forEach((x2, i) => x2.classList.toggle('on', i === k));
        pills.querySelectorAll('.cr-xpill').forEach((x2, i) => x2.classList.toggle('on', i === k));
        xinfo.textContent = text;
      };
      p.onmouseenter = show;
      p.onfocus = show;
      p.onclick = show;
      if (activeLink === k) xinfo.textContent = text;
      pills.append(p);
    });
  }
  new ResizeObserver(() => bwrap.isConnected && drawLinks(shownRes || liveRes())).observe(bwrap);

  /* ---- your crew ---- */
  const openRows = new Set();
  function receipt(l, f) {
    const x = el('div', 'cr-receipt');
    const t = el('p', 'cr-rc-t');
    t.append(el('span', 'cr-rc-pair', who(l.a).name + ' × ' + who(l.b).name), el('span', 'cr-rc-film', f.title + ', ' + f.year));
    x.append(poster(f.poster, 'cr-poster cr-poster-s'), t);
    return x;
  }
  function crewRow(s, r, results) {
    const pid = r.pid;
    const p = who(pid);
    const row = el('div', 'cr-row');
    const btn = el('button', 'cr-row-b');
    btn.type = 'button';
    const label = s.group === 'Actor' ? (kind === 'actor' ? 'Co-star' : 'Actor') : roleOf(s, pid);
    const t = el('span', 'cr-row-t');
    t.append(el('span', 'cr-row-n', p.name), el('span', 'cr-row-m', plural(r.films, 'film') + ' with ' + first));
    const right = el('span', 'cr-row-r');
    if (results && r.deepCut) right.append(el('span', 'cr-chip', 'Deep cut'));
    right.append(pill(results ? r.points : r.base));
    btn.append(face(p.name, p.photo, 'cr-row-f', 'w92'), el('span', 'cr-chip cr-row-role', label), t, right);
    const body = el('div', 'cr-row-body');
    const open = (on) => {
      row.classList.toggle('open', on);
      btn.setAttribute('aria-expanded', String(on));
      body.hidden = !on;
    };
    btn.onclick = () => {
      if (openRows.has(pid)) openRows.delete(pid);
      else openRows.add(pid);
      open(openRows.has(pid));
    };
    const films = sharedFilms(anchor, pid);
    body.append(el('p', 'lab cr-row-h', 'Films with ' + first));
    films.slice(0, 12).forEach((f) => {
      const x = el('div', 'cr-film');
      const tt = el('p', 'cr-film-t');
      tt.append(el('span', 'cr-rc-title', f.title), ', ' + f.year);
      x.append(poster(f.poster, 'cr-poster cr-poster-s'), tt);
      body.append(x);
    });
    if (films.length > 12) body.append(el('p', 'cr-more', 'and ' + (films.length - 12) + ' more'));
    const xs = (results || liveRes()).crossovers.filter((l) => l.a === pid || l.b === pid);
    if (xs.length) {
      body.append(el('p', 'lab cr-row-h', 'Crossovers'));
      xs.forEach((l) => l.films.forEach((f) => body.append(receipt(l, f))));
    }
    open(openRows.has(pid));
    row.append(btn, body);
    return row;
  }
  function renderCrewList(res, results = null) {
    const r = results || res;
    const list = results ? resultsList : crewList;
    const rows = slots.map((s) => [s, r.slots.find((x) => x.pos === s.pos)]).filter(([, x]) => x.pid != null);
    list.replaceChildren(...(rows.length ? rows.map(([s, x]) => crewRow(s, x, results)) : [el('p', 'cr-crew-empty', 'No one yet. Search for the people ' + first + ' works with again and again.')]));
  }

  /* ---- a pick: place it, fly the face into its square, clear the field and keep focus there ---- */
  function onPick(r, from) {
    const res = placePick({ slots, picks, pid: r.id, anchorId: anchor.id, collab, jobs: anchor.jobs.get(r.id) });
    if (res.error) {
      sb.say(pickMessage(res, { name: r.name, anchorName: first, kind, swaps: swapsLeft(swapsUsed) }), 'error');
      sb.show(false);
      sb.input.focus();
      sb.input.select();
      return;
    }
    const rect = from && from.getBoundingClientRect();
    people.set(r.id, { name: r.name, photo: r.photo });
    picks[res.pos] = r.id;
    armed = null;
    sb.clear();
    renderBoard();
    flyIn(res.pos, rect);
    const films = (collab.get(r.id) || { projects: 0 }).projects;
    const as = slotAt(res.pos).kind === 'flex' ? ROLE_NOUN[res.role] : slotAt(res.pos).label.toLowerCase();
    sb.say(r.name + ' added as ' + as + ': ' + plural(films, 'film') + ' with ' + first + ', +' + livePoints(collab, r.id) + '.');
    sb.input.focus();
    save();
    refreshCrossovers();
  }
  function flyIn(pos, from) {
    const cell = board.children[pos];
    if (!cell || reduced() || !cell.animate) return;
    if (!from || !from.width) {
      cell.animate([{ transform: 'scale(.9)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.2,.7,.2,1)' });
      return;
    }
    const to = cell.getBoundingClientRect();
    cell.style.zIndex = 7;
    cell.style.transformOrigin = '0 0';
    const a = cell.animate([
      { transform: 'translate(' + (from.left - to.left) + 'px,' + (from.top - to.top) + 'px) scale(' + from.width / to.width + ')', opacity: 0.6 },
      { transform: 'none', opacity: 1 },
    ], { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' });
    a.onfinish = a.oncancel = () => {
      cell.style.zIndex = '';
      cell.style.transformOrigin = '';
    };
  }
  function remove(pos) {
    const pid = picks[pos];
    const res = removePick({ picks, swapsUsed }, pos);
    if (res.error) return sb.say('No swaps left: your crew is locked in.', 'error');
    delete picks[pos];
    swapsUsed = res.swapsUsed;
    renderBoard();
    const left = swapsLeft(swapsUsed);
    sb.say('Removed ' + who(pid).name + '. ' + (left ? plural(left, 'swap') + ' left.' : 'No swaps left: the rest of your crew is locked in.'));
    board.children[pos]?.focus();
    save();
    refreshCrossovers();
  }

  /* ---- hints ---- */
  const hintNext = () => nextHint({ targets: hintTargets, picked: new Set(Object.values(picks)), hints, filmsOf: (pid) => sharedFilms(anchor, pid, 'Actor') });
  function renderHints() {
    const left = WEIGHTS.hintMax - hints.length;
    const can = !!hintNext();
    hintBtn.textContent = left ? 'Hint · ' + left + ' left · −' + WEIGHTS.hintCost + ' pts' : 'No hints left';
    hintBtnM.textContent = left ? 'Hint · ' + left + ' left · −' + WEIGHTS.hintCost : 'No hints left';
    [hintBtn, hintBtnM].forEach((b) => (b.disabled = !can));
    hintCell.classList.toggle('cr-has-hints', hints.length > 0);
    const found = foundHints(hints, picks);
    hintList.replaceChildren(...hints.map((h, i) => {
      const c = el('div', 'cr-hcard' + (found[i] ? ' cr-found' : ''));
      const t = el('div', 'cr-hc-t');
      const film = el('p', 'cr-hc-film');
      film.append(el('span', 'cr-rc-title', h.film.title), ', ' + h.film.year);
      const top = el('p', 'cr-hc-top');
      top.append(el('span', 'lab cr-hc-n', 'Hint ' + (i + 1)));
      if (found[i]) top.append(el('span', 'cr-chip', 'Found'));
      t.append(top, film, el('p', 'cr-hc-clue', 'One of ' + first + '’s closest collaborators was in this film.'));
      c.append(poster(h.film.poster), t);
      return c;
    }));
  }
  const useHint = () => {
    const h = hintNext();
    if (!h) return;
    hints.push(h);
    renderHints();
    renderLive();
    save();
    sb.say('Hint ' + hints.length + ': ' + h.film.title + ', ' + h.film.year + '.');
    const c = hintList.lastChild;
    if (c && hintBtnM.offsetParent) c.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
  };
  hintBtn.onclick = useHint;
  hintBtnM.onclick = useHint;

  submit.onclick = async () => {
    if (submit.disabled) return;
    submit.disabled = true;
    submit.textContent = 'Scoring…';
    try {
      await reveal(true);
    } catch {
      submit.textContent = 'Submit crew';
      renderBoard();
      count.textContent = barCount.textContent = 'Scoring didn’t work. Try again.';
      return;
    }
    save(true);
  };

  /* ---- results ---- */
  const resultsList = el('div', 'cr-crewlist');
  async function reveal(animate) {
    const all = [...Object.values(picks), ...Object.values(bench)].filter((x) => x != null);
    const both = D.pairGetter(await D.crossovers(all, anchor));
    const mine = scoreCrew({ slots, picks: fullPicks(picks), collab, topActors, hints: hints.length, shared: both });
    const theirs = scoreCrew({ slots, picks: bench, collab, topActors, shared: both });
    const pct = percentOf(mine.total, theirs.total);
    clearTimeout(armTimer);
    armed = null;
    play.classList.add('cr-done');
    const show = (which, anim) => {
      const res = which === 'mine' ? mine : theirs;
      shownRes = res;
      activeLink = null;
      renderResultBoard(res, which === 'mine' ? pct + '% of the strongest' : 'Strongest crew', anim);
      board.setAttribute('aria-label', which === 'mine' ? 'Your crew' : 'The strongest crew we found');
      [...seg.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === which)));
      drawLinks(res);
    };
    seg.replaceChildren(...[['mine', 'Your crew'], ['bench', 'Strongest crew']].map(([v, t]) => {
      const b = el('button', 'cr-seg-b', t);
      b.type = 'button';
      b.dataset.v = v;
      b.onclick = () => show(v, false);
      return b;
    }));
    seg.hidden = false;
    const panel = el('div', 'cr-panel-res');
    panel.append(scoreHero(mine, theirs, pct), breakdownBlock(mine), resultsCrew(mine), shareBlock(mine, pct));
    play.replaceChildren(anchorCell, boardCell, panel);
    show('mine', animate);
    if (animate && !reduced()) {
      panel.classList.add('cr-later');
      panel.style.animationDelay = 8 * 160 + 200 + 'ms';
    }
  }

  function tileFor(r, s) {
    const c = el('div', 'cr-cell cr-tile ' + (s.core ? 'cr-core' : 'cr-extra') + (r.pid == null ? ' cr-miss' : ''));
    if (r.pid == null) {
      c.append(el('span', 'cr-plus', '–'), el('span', 'lab cr-role', s.label), el('span', 'cr-opt', 'Empty'));
      return c;
    }
    const p = who(r.pid);
    const label = roleOf(s, r.pid);
    c.append(photoOf(p, r.points), caption(label, p.name, r.films, r.deepCut ? el('span', 'cr-chip cr-chip-s', 'Deep cut') : null));
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', label + ': ' + p.name + ', ' + plural(r.films, 'film') + ', ' + r.points + ' points' + (r.crossover ? ', crossover' : '') + (r.deepCut ? ', deep cut' : ''));
    return c;
  }
  function renderResultBoard(res, sub, animate) {
    board.classList.add('cr-done');
    let i = 0;
    board.replaceChildren(...Array.from({ length: 9 }, (_, pos) => {
      if (pos === 4) return scoreCard(res.total, sub);
      const c = tileFor(res.slots.find((r) => r.pos === pos), slotAt(pos));
      if (animate && !reduced()) {
        c.classList.add('cr-rev');
        c.style.animationDelay = i++ * 160 + 'ms';
      }
      return c;
    }));
  }

  function scoreHero(mine, theirs, pct) {
    const sec = el('div', 'cr-hero');
    const big = el('p', 'cr-total');
    big.append(el('span', 'cr-pts', String(mine.total)), el('span', 'cr-unit', ' pts'));
    sec.append(el('p', 'lab cr-eyebrow', mode === 'daily' ? 'Crew #' + number : 'Free play'), big, el('p', 'cr-vs', pct + '% of the strongest crew we found (' + theirs.total + ' pts)'));
    if (pct > 100) sec.classList.add('cr-beat');
    return sec;
  }
  function breakdownBlock(res) {
    const sec = el('div', 'cr-break');
    sec.append(el('h2', 'lab cr-eyebrow', 'Breakdown'));
    breakdown(res).forEach((b) => {
      const row = el('div', 'cr-brow');
      row.append(el('span', 'cr-brow-k', b.label), el('span', 'cr-brow-v', b.value < 0 ? '−' + -b.value : '+' + b.value));
      sec.append(row);
      if (b.key === 'crossovers') {
        sec.append(el('p', 'cr-brow-note', 'Two people in your crew who also made a film together without ' + first + '. +1 per film, up to +' + WEIGHTS.linkCap + ' per pair.'));
        res.crossovers.forEach((l) => l.films.forEach((f) => sec.append(receipt(l, f))));
      }
      if (b.key === 'deep') sec.append(el('p', 'cr-brow-note', 'Deep cut: an actor who keeps coming back but isn’t one of ' + poss + ' five best-known regulars, +' + WEIGHTS.deepCut + '.'));
    });
    const sw = el('div', 'cr-brow cr-brow-dim');
    sw.append(el('span', 'cr-brow-k', 'Swaps used'), el('span', 'cr-brow-v', String(swapsUsed)));
    sec.append(sw);
    return sec;
  }
  function resultsCrew(res) {
    const sec = el('div', 'cr-rcrew');
    sec.append(el('h2', 'lab cr-eyebrow', 'Your crew'), resultsList);
    renderCrewList(null, res);
    return sec;
  }
  function shareBlock(res, pct) {
    const sec = el('div', 'cr-share');
    const text = shareText({ number: mode === 'daily' ? number : null, total: res.total, percent: pct, result: res, hints: hints.length, swaps: swapsUsed, url: mode === 'daily' ? SHARE_URL : SHARE_URL + '/play/' + anchor.id });
    const pre = el('pre', 'cr-share-t', text);
    const share = el('button', 'cr-submit', 'Share');
    share.type = 'button';
    const done = el('span', 'cr-copied');
    done.setAttribute('aria-live', 'polite');
    share.onclick = async () => {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        try {
          await navigator.share({ text });
          return;
        } catch (e) {
          if (e && e.name === 'AbortError') return;
        }
      }
      try {
        await navigator.clipboard.writeText(text);
        done.textContent = 'Copied';
      } catch {
        const r = document.createRange();
        r.selectNodeContents(pre);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
        done.textContent = 'Select and copy the text above';
      }
    };
    const again = el('button', 'cr-ghost cr-again-b', 'Play again');
    again.type = 'button';
    again.onclick = () => {
      const a = playAgainAnchor(data.daily, { daily: dailyAnchor(date, data.daily)?.id, played: playedToday(date) });
      location.hash = a ? '#/crew/play/' + a.id : '#/crew/play';
    };
    const own = el('a', 'mc-link cr-own', 'pick your own anchor');
    own.href = '#/crew/play';
    const row = el('div', 'cr-share-row');
    row.append(share, again, done);
    const sub = el('p', 'cr-share-sub');
    sub.append(mode === 'daily' ? 'Play again deals a random director; your daily result stays saved. Or ' : 'Play again deals another random director. Or ', own, '.');
    sec.append(el('h2', 'lab cr-eyebrow', 'Share'), pre, row, sub);
    return sec;
  }

  renderBoard();
  refreshCrossovers();
  if (saved && saved.done) {
    submit.disabled = true;
    try {
      await reveal(false);
    } catch {
      count.textContent = barCount.textContent = 'Couldn’t score your saved crew. Reload to try again.';
    }
  }
}
