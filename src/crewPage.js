/*
 * "Assemble the crew" page (#/crew daily, #/crew/play free play, #/crew/play/<id> free play with an anchor).
 * Rules in src/crew.js, data in src/crewData.js. Main.js passes its page chrome (shell, footer, logo cell) in, so
 * this module never imports main.js.
 *
 * Layout: the header (the premise), then the play area: the board and, from 1000px, a panel beside it (search,
 * message, hints, progress + Submit). Narrower, the search sticks above the board and Hint + Submit sit in a sticky
 * bottom bar. One search box; placePick (src/crew.js) decides each pick's square.
 */
import './styles/crew.css';
import { DEMO } from './config.js';
import { api, img } from './tmdb.js';
import { search } from './data.js';
import { featuredDateKey } from './rotation.js';
import { crewData } from './crewData.js';
import {
  WEIGHTS, anchorKind, slotsFor, collaborators, closedRoles, placePick, pickMessage, scoreCrew, benchmarkPicks,
  percentOf, dailyAnchor, crewNumber, shareText, nextHint, sharedFilms, foundHints,
} from './crew.js';

const el = (tag, cls, txt) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
};
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const D = crewData(api);
const STORE = 'us-crew-';
let dataFile = null;
const loadData = () => (dataFile ||= import('./crewData.json').then((m) => m.default));

/* A face: the photo, or initials on the face gradient. */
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
function poster(path) {
  const p = el('span', 'cr-poster');
  if (path) {
    const i = el('img');
    i.src = img(path, 'w92');
    i.alt = '';
    i.loading = 'lazy';
    p.append(i);
  }
  return p;
}

/* ---------- page ---------- */
/*
 * chrome: { shell(), footer(), logoCell(), appName }. mode: 'daily' | 'play'. anchorId: free play's anchor, if any.
 */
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
  return game(main, { anchorId: +anchorId, mode: 'play' });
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

/* Free play without an anchor: search for a director or an actor. */
function chooseAnchor(main) {
  const head = el('section', 'band cr-head');
  head.append(el('p', 'lab cr-eyebrow', 'Assemble the crew · Free play'), el('h1', 'cr-title', 'Pick an anchor'), el('p', 'cr-lede', 'Any director or actor. You’ll build the crew around them.'));
  const box = el('div', 'band cr-pick');
  const sb = searchBox('Search a director or an actor', (r) => {
    if (!anchorKind(r.dept)) return sb.say('Pick a director or an actor. ' + r.name + ' is known for ' + String(r.dept || 'other work').toLowerCase() + '.', 'error');
    location.hash = '#/crew/play/' + r.id;
  });
  box.append(sb.root);
  main.append(head, box);
  sb.input.focus();
}

/*
 * One search box (a combobox): the field with its typeahead list, and a message line under the field (role=status).
 * onPick(result, faceElement). Arrow keys move through the list, Enter picks, Esc closes; pressing a result never
 * takes focus from the field, so the keyboard stays up on phones.
 */
let boxSeq = 0;
function searchBox(placeholder, onPick) {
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
        t.append(el('span', 'cr-res-n', r.name), el('span', 'cr-res-m', [r.dept, (r.known || []).join(', ')].filter(Boolean).join(' · ')));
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
  head.append(el('p', 'lab cr-eyebrow', mode === 'daily' ? 'Assemble the crew · Daily #' + number : 'Assemble the crew · Free play'), status);
  main.append(head);
  const another = () => {
    const a = el('a', 'mc-link cr-again', 'Pick another anchor →');
    a.href = '#/crew/play';
    return a;
  };
  const failed = () => (status.textContent = 'Couldn’t load this game. Check your connection and try again.');

  let anchor;
  let ref;
  try {
    [anchor, ref] = await Promise.all([
      D.anchorIndex(anchorId, (n, of) => (status.textContent = 'Reading their films… ' + n + ' / ' + of)),
      opts.ref || loadData().then((d) => d.wellKnown),
    ]);
  } catch {
    return failed();
  }
  if (!main.isConnected) return;
  const kind = mode === 'daily' ? 'director' : anchorKind(anchor.dept);
  if (!kind || !anchor.films.length) {
    status.textContent = !kind ? 'Pick a director or an actor to build a crew around.' : 'We couldn’t find enough of ' + anchor.name + '’s films to build a crew. Try someone else.';
    if (mode === 'play') head.append(another());
    return;
  }
  const collab = collaborators(anchor);
  const slots = slotsFor(kind);
  const closed = closedRoles(slots, collab);
  const core = slots.filter((s) => s.core);
  status.textContent = 'Finding their closest collaborators…';
  let ranked;
  try {
    const need = { Actor: slots.filter((s) => s.role === 'Actor').length, Composer: 1, Cinematographer: 1, ...(kind === 'actor' ? { Director: 1 } : {}) };
    ({ ranked } = await D.wellKnownRanked(anchor, collab, ref, need));
  } catch {
    return failed();
  }
  if (!main.isConnected) return;
  const bench = benchmarkPicks(slots, ranked);
  const topActors = ranked.Actor || [];
  const hintTargets = slots.filter((s) => s.role === 'Actor').map((s) => bench[s.pos]).filter((x) => x != null);
  const people = new Map(); // pid -> { name, photo }
  const who = (pid) => people.get(pid) || { name: anchor.names.get(pid) || '', photo: anchor.photos.get(pid) || null };

  /* header: the premise */
  const title = el('h1', 'cr-title', 'Build ' + anchor.name + '’s crew');
  const obj = anchor.gender === 2 ? 'him' : anchor.gender === 1 ? 'her' : anchor.name;
  const lede = el('p', 'cr-lede', 'Pick the people ' + anchor.name + ' keeps coming back to. The more films they’ve made with ' + obj + ', the more points you score.');
  status.textContent = kind === 'director'
    ? 'Fill the four actor squares to submit. Two extra actors, a composer and a cinematographer are optional and score more. Search for anyone and we’ll place them. One submission.'
    : 'Fill the director and three co-star squares to submit. Two extra co-stars, a composer and a cinematographer are optional and score more. Search for anyone and we’ll place them. One submission.';
  head.insertBefore(title, status);
  head.insertBefore(lede, status);

  /* state: picks by board position and the hints used; the daily game is saved as it goes */
  const saveKey = mode === 'daily' ? STORE + date : null;
  let saved = null;
  try {
    saved = saveKey ? JSON.parse(localStorage.getItem(saveKey) || 'null') : null;
  } catch {}
  if (saved && saved.anchorId !== anchor.id) saved = null;
  const picks = {};
  if (saved) Object.entries(saved.picks || {}).forEach(([pos, pid]) => pid != null && (picks[pos] = pid));
  const hints = saved && Array.isArray(saved.hints) ? saved.hints : [];
  if (saved) Object.entries(saved.people || {}).forEach(([k, v]) => people.set(+k, v));
  const save = (done = false) => {
    if (!saveKey) return;
    try {
      const keep = {};
      Object.values(picks).forEach((pid) => (keep[pid] = who(pid)));
      localStorage.setItem(saveKey, JSON.stringify({ anchorId: anchor.id, picks, people: keep, hints, done }));
    } catch {}
  };

  /* the play area: search | board | hints | bar (grid areas place them per breakpoint) */
  const play = el('section', 'band cr-play');
  const boardCell = el('div', 'cr-boardcell');
  const board = el('div', 'cr-board');
  board.setAttribute('role', 'group');
  board.setAttribute('aria-label', 'Your crew');
  boardCell.append(board);
  const searchCell = el('div', 'cr-searchcell');
  const sb = searchBox(kind === 'director' ? 'Search actors and crew' : 'Search a director, co-stars and crew', onPick);
  searchCell.append(sb.root);
  /* phones and narrow windows: focusing the search pins it to the top, so the results and the board share the
     space the keyboard leaves */
  const narrow = matchMedia('(max-width: 999px)');
  const pin = () => narrow.matches && searchCell.getBoundingClientRect().top > 1 && searchCell.scrollIntoView({ block: 'start' });
  sb.input.addEventListener('focus', () => setTimeout(pin, 60));
  sb.input.addEventListener('input', pin);
  const hintCell = el('div', 'cr-hintcell');
  const hintHead = el('div', 'cr-hint-head');
  const hintBtn = el('button', 'cr-ghost cr-hint-btn');
  hintBtn.type = 'button';
  hintHead.append(el('h2', 'lab cr-hint-lab', 'Hints'), hintBtn);
  const hintNote = el('p', 'cr-hint-note', 'A hint shows a film one of ' + anchor.name + '’s closest collaborators was in, never their name. Each costs ' + WEIGHTS.hintCost + ' points.');
  const hintList = el('div', 'cr-hint-list');
  hintCell.append(hintHead, hintNote, hintList);
  const bar = el('div', 'cr-bar');
  const count = el('p', 'cr-count');
  count.setAttribute('aria-live', 'polite');
  const hintBtnM = el('button', 'cr-ghost cr-hint-btn cr-hint-m');
  hintBtnM.type = 'button';
  const submit = el('button', 'cr-submit', 'Submit crew');
  submit.type = 'button';
  bar.append(count, hintBtnM, submit);
  play.append(searchCell, boardCell, hintCell, bar);
  main.append(play);
  const result = el('div', 'cr-result');
  main.append(result);

  function anchorCell() {
    const c = el('div', 'cr-cell cr-anchor');
    c.append(face(anchor.name, anchor.photo, 'cr-face', 'h632'), el('span', 'cr-cap'));
    c.lastChild.append(el('span', 'lab cr-role', kind === 'director' ? 'Director' : 'Anchor'), el('span', 'cr-name', anchor.name));
    return c;
  }
  function slotCell(s) {
    const pid = picks[s.pos];
    const cls = 'cr-cell cr-slot ' + (s.core ? 'cr-core' : 'cr-extra');
    if (pid != null) {
      const p = who(pid);
      const b = el('button', cls + ' cr-filled');
      b.type = 'button';
      b.append(face(p.name, p.photo), el('span', 'cr-rm', '×'), el('span', 'cr-cap'));
      b.lastChild.append(el('span', 'lab cr-role', s.label), el('span', 'cr-name', p.name));
      b.setAttribute('aria-label', 'Remove ' + p.name + ' (' + s.label + ')');
      b.onclick = () => remove(s.pos);
      return b;
    }
    if (closed.has(s.role)) {
      const c = el('div', cls + ' cr-closed');
      c.append(el('span', 'cr-plus', '–'), el('span', 'lab cr-role', s.label), el('span', 'cr-opt', 'None with 2+ films'));
      return c;
    }
    const b = el('button', cls);
    b.type = 'button';
    b.append(el('span', 'cr-plus', '+'), el('span', 'lab cr-role', s.label), s.core ? '' : el('span', 'cr-opt', 'Optional'));
    b.setAttribute('aria-label', s.label + (s.core ? '' : ', optional') + ': empty. Search to fill');
    b.onclick = () => sb.input.focus();
    return b;
  }
  function renderBoard() {
    board.replaceChildren(...Array.from({ length: 9 }, (_, pos) => (pos === 4 ? anchorCell() : slotCell(slots.find((x) => x.pos === pos)))));
    const n = core.filter((s) => picks[s.pos] != null).length;
    const extra = slots.filter((s) => !s.core && picks[s.pos] != null).length;
    count.textContent = n + ' of ' + core.length + ' core squares filled' + (extra ? ' · ' + extra + ' optional' : '');
    submit.disabled = n < core.length;
    renderHints();
  }

  /* a pick: place it, fly the face into its square, clear the field and keep focus there */
  function onPick(r, from) {
    const res = placePick({ slots, picks, pid: r.id, anchorId: anchor.id, collab, jobs: anchor.jobs.get(r.id), closed });
    if (res.error) {
      sb.say(pickMessage(res, { name: r.name, anchorName: anchor.name, kind }), 'error');
      sb.show(false);
      sb.input.focus();
      sb.input.select();
      return;
    }
    const rect = from && from.getBoundingClientRect();
    people.set(r.id, { name: r.name, photo: r.photo });
    picks[res.pos] = r.id;
    D.personFilms(r.id).catch(() => {}); // warm the cache for scoring
    sb.clear();
    renderBoard();
    flyIn(res.pos, rect);
    sb.say(r.name + ' added as ' + slots.find((x) => x.pos === res.pos).label.toLowerCase() + '.');
    sb.input.focus();
    save();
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
    delete picks[pos];
    renderBoard();
    sb.say('Removed ' + who(pid).name + '.');
    board.children[pos]?.focus();
    save();
  }

  /* hints */
  const hintNext = () => nextHint({ targets: hintTargets, picked: new Set(Object.values(picks)), hints, filmsOf: (pid) => sharedFilms(anchor, pid, 'Actor') });
  function renderHints() {
    const left = WEIGHTS.hintMax - hints.length;
    const can = !!hintNext();
    [hintBtn, hintBtnM].forEach((b) => {
      b.textContent = left ? 'Hint · ' + left + ' left · −' + WEIGHTS.hintCost + ' pts' : 'No hints left';
      b.disabled = !can;
    });
    hintCell.classList.toggle('cr-has-hints', hints.length > 0);
    const found = foundHints(hints, picks);
    hintList.replaceChildren(...hints.map((h, i) => {
      const c = el('div', 'cr-hcard' + (found[i] ? ' cr-found' : ''));
      const t = el('div', 'cr-hc-t');
      const film = el('p', 'cr-hc-film');
      film.append(el('span', 'cr-rc-title', h.film.title), ', ' + h.film.year);
      const top = el('p', 'cr-hc-top');
      top.append(el('span', 'lab cr-hc-n', 'Hint ' + (i + 1)));
      if (found[i]) top.append(el('span', 'cr-tag cr-tag-found', 'Found'));
      t.append(top, film, el('p', 'cr-hc-clue', 'One of ' + anchor.name + '’s closest collaborators was in this film.'));
      c.append(poster(h.film.poster), t);
      return c;
    }));
  }
  const useHint = () => {
    const h = hintNext();
    if (!h) return;
    hints.push(h);
    renderHints();
    save();
    sb.say('Hint ' + hints.length + ': ' + h.film.title + ', ' + h.film.year + '.');
    const card = hintList.lastChild;
    if (card && hintBtnM.offsetParent) card.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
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
      count.textContent = 'Scoring didn’t work. Try again.';
      return;
    }
    save(true);
  };

  /* score the player and the benchmark, then reveal square by square */
  async function reveal(animate) {
    const all = [...Object.values(picks), ...Object.values(bench)].filter((x) => x != null);
    const links = D.linkGetter(await D.hiddenLinks(all, anchor));
    const full = {};
    slots.forEach((s) => (full[s.pos] = picks[s.pos] ?? null));
    const mine = scoreCrew({ slots, picks: full, collab, topActors, hints: hints.length, links });
    const theirs = scoreCrew({ slots, picks: bench, collab, topActors, links });
    const pct = percentOf(mine.total, theirs.total);
    play.classList.add('cr-done');
    renderResultBoard(board, mine, animate);
    const panel = el('div', 'cr-panel-res');
    panel.append(scoreBlock(mine, theirs, pct), shareBlock(mine, pct));
    play.replaceChildren(boardCell, panel);
    result.replaceChildren(receipts(mine), benchBlock(theirs));
    if (animate && !reduced()) {
      [panel, result].forEach((x) => {
        x.classList.add('cr-later');
        x.style.animationDelay = 8 * 160 + 200 + 'ms';
      });
    }
  }

  function tileFor(r, s) {
    const c = el('div', 'cr-cell cr-tile ' + (s.core ? 'cr-core' : 'cr-extra') + (r.pid == null ? ' cr-miss' : ''));
    if (r.pid == null) {
      c.append(el('span', 'cr-plus', '–'), el('span', 'lab cr-role', s.label), el('span', 'cr-opt', 'Empty'));
      return c;
    }
    const p = who(r.pid);
    const tags = el('span', 'cr-tags');
    if (r.linked) tags.append(el('span', 'cr-tag cr-tag-link', 'Hidden link'));
    if (r.deepCut) tags.append(el('span', 'cr-tag', 'Deep cut'));
    /* the badge alone in the corner; labels replace the role line in the caption (the board position says the role) */
    c.append(face(p.name, p.photo), el('span', 'cr-pts-b', '+' + r.points), el('span', 'cr-cap'));
    c.lastChild.append(tags.childNodes.length ? tags : el('span', 'lab cr-role', s.label), el('span', 'cr-name', p.name));
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', s.label + ': ' + p.name + ', ' + r.points + ' points' + (r.linked ? ', hidden link' : '') + (r.deepCut ? ', deep cut' : ''));
    return c;
  }
  function renderResultBoard(target, res, animate) {
    target.classList.add('cr-done');
    let i = 0;
    target.replaceChildren(...Array.from({ length: 9 }, (_, pos) => {
      if (pos === 4) return anchorCell();
      const c = tileFor(res.slots.find((r) => r.pos === pos), slots.find((x) => x.pos === pos));
      if (animate && !reduced()) {
        c.classList.add('cr-rev');
        c.style.animationDelay = i++ * 160 + 'ms';
      }
      return c;
    }));
  }

  function scoreBlock(mine, theirs, pct) {
    const sec = el('div', 'cr-score');
    const big = el('p', 'cr-total');
    big.append(el('span', 'cr-pts', String(mine.total)), el('span', 'cr-unit', ' pts'));
    const vs = el('p', 'cr-vs', (pct > 100 ? 'Beat the benchmark: ' : '') + pct + '% of the strongest crew we found (' + theirs.total + ' pts)');
    const sum = (k) => mine.slots.reduce((s, r) => s + r[k], 0);
    const rows = el('dl', 'cr-parts');
    [
      ['Films together', '+' + sum('base')],
      ['Hidden links', '+' + mine.links.reduce((s, l) => s + l.points, 0)],
      ['Deep cuts', '+' + sum('deepCut')],
      ['Hints', hints.length ? '−' + mine.hintCost : '0'],
    ].forEach(([k, v]) => rows.append(el('dt', '', k), el('dd', '', v)));
    sec.append(el('p', 'lab cr-eyebrow', 'Your crew'), big, vs, rows);
    if (pct > 100) sec.classList.add('cr-beat');
    return sec;
  }

  function receipts(res) {
    const sec = el('section', 'band cr-receipts');
    const pts = res.links.reduce((s, l) => s + l.points, 0);
    sec.append(el('h2', 'sec-h', 'Hidden links'), el('p', 'cr-sub', res.links.length ? 'Films your crew made together without ' + anchor.name + ': +' + pts + ' pts (up to ' + WEIGHTS.linkCap + ' per pair).' : 'None this time: no two of your picks share a film without ' + anchor.name + '.'));
    res.links.forEach((l) => {
      const pair = el('div', 'cr-link');
      const h = el('p', 'cr-link-h');
      h.append(el('span', 'cr-link-names', who(l.a).name + ' × ' + who(l.b).name), el('span', 'cr-link-pts', '+' + l.points));
      pair.append(h);
      l.films.forEach((f) => {
        const r = el('div', 'cr-receipt');
        const t = el('p', 'cr-rc-t');
        t.append('Also together in ', el('span', 'cr-rc-title', f.title), ', ' + f.year);
        r.append(poster(f.poster), t);
        pair.append(r);
      });
      sec.append(pair);
    });
    return sec;
  }

  function benchBlock(res) {
    const sec = el('section', 'band cr-bench');
    sec.append(el('h2', 'sec-h', 'The strongest crew we found'), el('p', 'cr-sub', anchor.name + '’s closest well-known collaborators, one per square, scored by the same rules: ' + res.total + ' pts.'));
    const b = el('div', 'cr-board cr-board-sm');
    renderResultBoard(b, res, false);
    sec.append(b);
    return sec;
  }

  function shareBlock(res, pct) {
    const sec = el('div', 'cr-share');
    const text = shareText({ number: mode === 'daily' ? number : null, total: res.total, percent: pct, result: res, hints: hints.length });
    const pre = el('pre', 'cr-share-t', text);
    const copy = el('button', 'cr-submit', 'Copy result');
    copy.type = 'button';
    const done = el('span', 'cr-copied');
    done.setAttribute('aria-live', 'polite');
    copy.onclick = async () => {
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
    const row = el('div', 'cr-share-row');
    row.append(copy, done);
    if (mode === 'play') {
      const a = el('a', 'mc-link cr-again', 'Play again →');
      a.href = '#/crew/play';
      row.append(a);
    }
    sec.append(el('h2', 'lab cr-eyebrow', 'Share'), pre, row);
    return sec;
  }

  renderBoard();
  if (saved && saved.done) {
    submit.disabled = true;
    try {
      await reveal(false);
    } catch {
      count.textContent = 'Couldn’t score your saved crew. Reload to try again.';
    }
  }
}
