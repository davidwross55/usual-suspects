/*
 * "Assemble the crew" page (#/play/daily; #/play/freeplay the free-play picker; #/play/freeplay?a=<id>&l=<level> free
 * play with an anchor; #/play/challenge?a&l&s&p&c&h&m&n[&d] a friend's challenge, see parseChallenge in src/crew.js).
 * Routes and the old #/crew redirects: gameRoute in src/crew.js.
 * Rules in src/crew.js, data in src/crewData.js. Main.js passes its page chrome (shell, footer, logo cell) in, so
 * this module never imports main.js.
 *
 * Layout (3d): the header (the premise, the level), then two phases. Play: the anchor card | a list (search, eight
 * rows in Required and Bonus, a bar with the score, misses, Hint and Submit); under 1100px one column with the
 * anchor card as a sticky strip. Reveal, on Submit: the anchor card | the lineup grid (eight squares around the score
 * card, crossover connectors) | the results (score or head-to-head, breakdown, your crew, Share, Challenge, Play
 * again); the grid toggles between your crew and the strongest crew.
 */
import './styles/crew.css';
import { DEMO } from './config.js';
import { api, img } from './tmdb.js';
import { search } from './data.js';
import { featuredDateKey } from './rotation.js';
import { crewData } from './crewData.js';
import {
  WEIGHTS, LEVELS, levelOf, anchorKind, slotsFor, collaborators, placePick, placedRole, pickMessage, isMiss, missPoints,
  livePoints, scoreCrew, liveTotal, breakdown, connectorsFor, benchmarkPicks, benchNeed, percentOf, dailyAnchor,
  crewNumber, nextHint, hintPoints, sharedFilms, knownFor, resultMeta, playAgainAnchor, closestOf, reconcile,
  POPULAR, gateCounts, playEligible, ineligibleReason, suggestAnchors, parseChallenge, challengeQuery, challengeText,
  encodeCrew, decodeCrew, crewFits, sanitizeName, headToHead, NAME_MAX,
  PLAY_ROUTES, playHash,
} from './crew.js';
import { connectionLine, shownLabel, CLOSEST, LEVEL_LINE, HOW_TO, RESULTS } from './crewCopy.js';
import { isDateKey } from './rotation.js';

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
const LEVEL = 'us-crew-level'; // the last level chosen in free play
const NAME = 'us-crew-name'; // the first name last put on a challenge link
const CHALLENGE = 'us-crew-ch-'; // a challenge game in progress, by link (never the daily's own save)
/* a one-line message (and suggested anchors) for the picker after a bad link or an anchor who can't anchor */
let notice = null;
const bounce = (text, suggest = []) => {
  notice = { text, suggest };
  location.replace(PLAY_ROUTES.play);
};
const pronouns = (p) => (p.gender === 2 ? { subj: 'he', obj: 'him', poss: 'his' } : p.gender === 1 ? { subj: 'she', obj: 'her', poss: 'her' } : { subj: p.name, obj: p.name, poss: p.name + '’s' });
/* the anchors we already know can anchor: the daily's actors and the directors list */
const listed = (data, id) => data.daily.some((d) => d.id === id) || (data.directors || []).some((d) => d.id === id);
const anchorPool = (data) => [...data.daily, ...(data.directors || [])];
/*
 * Can this person anchor a free-play crew? Listed anchors pass at once; anyone else is read (their films, then the
 * well-known check, the same calls the game makes, so they are cached for it). Returns { ok, anchor?, reason?,
 * suggest? } (suggest: three eligible anchors they worked with most, then Popular).
 */
const SUGGEST_FROM = 20; // someone who can't anchor (a composer, say): their most-voted films, for the suggestions
async function checkAnchor(id, data, onProgress, dept = null) {
  const anchor = await D.anchorIndex(id, onProgress, dept && !anchorKind(dept) ? SUGGEST_FROM : Infinity);
  const kind = anchorKind(anchor.dept);
  const collab = collaborators(anchor);
  const c = { films: anchor.films.length, actors: 0, directors: 0, dept: anchor.dept };
  if (kind && listed(data, id)) return { ok: true, anchor, kind, collab };
  if (kind && c.films) {
    const slots = slotsFor(kind);
    const { ranked } = await D.wellKnownRanked(anchor, collab, data.wellKnown, benchNeed(slots));
    Object.assign(c, gateCounts(slots, collab, ranked));
  }
  if (kind && playEligible(c, kind)) return { ok: true, anchor, kind, collab };
  return {
    ok: false, anchor, kind, collab,
    reason: ineligibleReason(c, kind, anchor.name, pronouns(anchor)),
    suggest: suggestAnchors({ collab, pool: anchorPool(data), skip: [id, dailyAnchor(featuredDateKey(), data.daily)?.id] }),
  };
}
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
/* what a collaborator did on a film, for the film hint: "directed Taxi Driver" */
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
/* chrome: { shell(), footer(), logoCell(), appName }. mode: 'daily' | 'play' | 'challenge'. anchorId: free play's
   anchor, if any. params: the hash's query (free play: l = level; a challenge: see parseChallenge). */
export function crewPage(chrome, mode, anchorId = null, params = new URLSearchParams()) {
  const frame = chrome.shell();
  const nav = el('header', 'band pnav cr-nav');
  const home = el('a', 'logo');
  home.href = '#/';
  home.append(chrome.logoCell(), el('span', 'logo-word', chrome.appName));
  const tabs = el('nav', 'cr-tabs');
  tabs.setAttribute('aria-label', 'Game');
  [['Daily', PLAY_ROUTES.daily, mode === 'daily'], ['Free play', PLAY_ROUTES.play, mode === 'play']].forEach(([t, h, on]) => {
    const a = el('a', 'mc-link cr-tab', t);
    a.href = h;
    if (on) a.setAttribute('aria-current', 'page');
    tabs.append(a);
  });
  const help = el('button', 'cr-help', '?');
  help.type = 'button';
  help.setAttribute('aria-label', 'How to play');
  help.onclick = () => howToPlay();
  tabs.append(help);
  nav.append(home, tabs);
  const main = el('main', 'crew');
  frame.append(nav, main, chrome.footer());
  document.title = 'Entourage · ' + chrome.appName;
  /* How to play opens by itself once, on the first visit to the game */
  if (!store.get(HOWTO_SEEN)) setTimeout(() => main.isConnected && !document.querySelector('.cr-modal') && howToPlay(), 0);

  if (DEMO) {
    main.append(el('p', 'band cr-note', 'The entourage game needs TMDB data. Add VITE_TMDB_TOKEN to .env.'));
    return;
  }
  if (mode === 'daily') return daily(main);
  if (mode === 'challenge') return challenge(main, params);
  if (anchorId == null) return chooseAnchor(main);
  const l = params.get('l');
  return game(main, { anchorId: +anchorId, mode: 'play', date: featuredDateKey(), level: Object.hasOwn(LEVELS, l || '') ? l : store.get(LEVEL) || 'standard' });
}

/* A challenge link: check what can be checked without data, then (a daily challenge) that the anchor is the date's
   daily, then play it. Anything wrong sends the player to the picker with one line. */
const BAD_LINK = 'That challenge link doesn’t work: it may have been changed or cut short. Pick an actor to play instead.';
async function challenge(main, params) {
  const today = featuredDateKey();
  const ch = parseChallenge(params, today);
  if (!ch.ok) return bounce(BAD_LINK);
  if (ch.date) {
    const status = el('p', 'band cr-note', 'Dealing the challenge…');
    main.append(status);
    let data;
    try {
      data = await loadData();
    } catch {
      status.textContent = 'Couldn’t load the challenge. Check your connection and try again.';
      return;
    }
    if (dailyAnchor(ch.date, data.daily)?.id !== ch.anchorId) return bounce(BAD_LINK);
    status.remove();
  }
  game(main, { anchorId: ch.anchorId, mode: 'challenge', date: today, number: ch.date ? crewNumber(ch.date) : null, level: ch.level, challenge: ch, key: CHALLENGE + params.toString() });
}

/* Dev builds only (import.meta.env.DEV is false in production, so this is removed): ?date=YYYY-MM-DD plays another
   day's daily, ?anchor=<TMDB person id> plays any anchor on the daily board (not saved), for playtests. Both go before
   the #: /?date=2027-01-02#/play/daily, /?anchor=500#/play/daily (they survive the old-route redirects). */
const devParam = (k) => (import.meta.env.DEV ? new URLSearchParams(location.search).get(k) : null);
async function daily(main) {
  const date = isDateKey(devParam('date')) ? devParam('date') : featuredDateKey();
  const status = el('p', 'band cr-note', 'Dealing today’s actor…');
  main.append(status);
  let data;
  try {
    data = await loadData();
  } catch {
    status.textContent = 'Couldn’t load today’s game. Check your connection and try again.';
    return;
  }
  const dev = /^\d{1,9}$/.test(devParam('anchor') || '') ? +devParam('anchor') : null;
  const a = dev ? { id: dev } : dailyAnchor(date, data.daily);
  status.remove();
  game(main, { anchorId: a.id, mode: 'daily', date, number: crewNumber(date), ref: data.wellKnown, level: 'standard', devAnchor: !!dev });
}

/*
 * Free play's picker: search anyone (checked: can they anchor a crew? if not, why, and three anchors to try instead),
 * the Popular chips, Surprise me (a random daily-list actor, never today's daily), a random director, and the level.
 */
function chooseAnchor(main) {
  const date = featuredDateKey();
  let level = levelOf(store.get(LEVEL) || 'standard');
  const head = el('section', 'band cr-head');
  head.append(el('p', 'lab cr-eyebrow', 'Entourage · Free play'), el('h1', 'cr-title', 'Pick an actor or director'), el('p', 'cr-lede', 'Any actor or director with enough well-known collaborators. You’ll build the entourage around them.'));
  const box = el('div', 'band cr-pick');
  const note = el('div', 'cr-notice');
  note.setAttribute('role', 'status');
  const chipLinks = [];
  const chip = (p) => {
    const a = el('a', 'cr-chip-a', p.name);
    a.dataset.id = p.id;
    a.href = playHash(p.id, level.id);
    chipLinks.push(a);
    return a;
  };
  const say = (text, suggest = []) => {
    note.replaceChildren();
    if (!text) return;
    note.append(el('p', 'cr-notice-t', text));
    if (suggest.length) {
      const row = el('div', 'cr-chips');
      row.append(el('span', 'lab cr-chips-l', 'Try'), ...suggest.map(chip));
      note.append(row);
    }
  };
  let seq = 0;
  /* the live check: a loading line with Cancel; typing or picking another name never waits for it */
  const checking = el('div', 'cr-checking');
  checking.setAttribute('role', 'status');
  const checkLine = el('span', 'cr-checking-t');
  const cancel = el('button', 'cr-ghost cr-cancel', 'Cancel');
  cancel.type = 'button';
  checking.append(checkLine, cancel);
  checking.hidden = true;
  const stopCheck = () => {
    seq++;
    checking.hidden = true;
  };
  cancel.onclick = () => {
    stopCheck();
    sb.input.focus();
  };
  const sb = searchBox('Search an actor or a director', async (r) => {
    const my = ++seq;
    sb.show(false);
    sb.say('');
    say('');
    checkLine.textContent = 'Checking whether ' + r.name + ' has an entourage…';
    checking.hidden = false;
    let data;
    let res;
    try {
      data = await loadData();
      if (my !== seq) return;
      if (anchorKind(r.dept) && listed(data, r.id)) return void (location.hash = playHash(r.id, level.id));
      res = await checkAnchor(r.id, data, (n, of) => my === seq && (checkLine.textContent = 'Checking whether ' + r.name + ' has an entourage… ' + n + ' / ' + of + ' films'), r.dept);
    } catch {
      if (my === seq) {
        checking.hidden = true;
        sb.say('Couldn’t check ' + r.name + '. Try again in a moment.', 'error');
      }
      return;
    }
    if (my !== seq || !main.isConnected) return;
    checking.hidden = true;
    if (res.ok) {
      location.hash = playHash(r.id, level.id);
      return;
    }
    sb.say('');
    say(res.reason, res.suggest);
  });
  const deals = el('div', 'cr-deals');
  const deal = (label, kind) => {
    const b = el('button', kind === 'actor' ? 'cr-submit cr-random' : 'cr-ghost cr-random', label);
    b.type = 'button';
    b.onclick = async () => {
      const data = await loadData().catch(() => null);
      if (!data) return sb.say('Couldn’t load the list. Try again in a moment.', 'error');
      const list = kind === 'actor' ? data.daily : data.directors || [];
      const daily = dailyAnchor(date, data.daily)?.id;
      /* someone not played today; once everyone has been, anyone but today's daily */
      const a = playAgainAnchor(list, { daily, played: playedToday(date) }) || playAgainAnchor(list, { daily });
      if (a) location.hash = playHash(a.id, level.id);
    };
    return b;
  };
  deals.append(deal('Surprise me', 'actor'), deal('A random director', 'director'));
  const popular = el('div', 'cr-chips cr-popular');
  popular.append(el('span', 'lab cr-chips-l', 'Popular'));
  /* level: the chips (as in a game), remembered for next time */
  const levels = el('div', 'cr-levels');
  const levelNote = el('p', 'cr-level-note');
  const seg = el('div', 'cr-seg cr-level-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Level');
  const renderLevel = () => {
    [...seg.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === level.id)));
    levelNote.textContent = LEVEL_LINE[level.id];
    chipLinks.forEach((a) => (a.href = playHash(+a.dataset.id, level.id)));
  };
  Object.values(LEVELS).forEach((L) => {
    const b = el('button', 'cr-seg-b', L.name);
    b.type = 'button';
    b.dataset.v = L.id;
    b.onclick = () => {
      level = L;
      store.set(LEVEL, L.id);
      renderLevel();
    };
    seg.append(b);
  });
  levels.append(el('span', 'lab cr-level-l', 'Level'), seg);
  sb.input.addEventListener('input', () => sb.input.value.trim().length > 1 && !checking.hidden && stopCheck());
  box.append(levels, levelNote, sb.root, checking, note, popular, deals);
  main.append(head, box);
  renderLevel();
  if (notice) {
    say(notice.text, notice.suggest);
    notice = null;
  }
  loadData().then((data) => {
    if (!main.isConnected) return;
    const daily = dailyAnchor(date, data.daily)?.id;
    const byId = new Map(data.daily.map((d) => [d.id, d]));
    popular.append(...POPULAR.filter((id) => id !== daily && byId.has(id)).map((id) => chip(byId.get(id))));
  }, () => {});
  if (!matchMedia('(pointer: coarse)').matches) sb.input.focus();
}

/*
 * One search box (a combobox): the field with its typeahead list, and a message line under the field (role=status).
 * onPick(result, faceElement). meta(result): the line under each name (never connection info). Arrow keys move
 * through the list, Enter picks, Esc closes; pressing a result never takes focus from the field, so the keyboard
 * stays up on phones.
 */
let boxSeq = 0;
function searchBox(placeholder, onPick, meta = (r) => resultMeta(r)) {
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
/*
 * Two phases. Play: a list (the anchor card; the search; eight rows, Required and Bonus; the running score, misses,
 * Hint and Submit). Picks lock the moment they are tapped. Reveal, on Submit: the brand lineup grid (anchor card |
 * eight squares around the score card), picks landing in the order they were placed, connectors drawing, crossover
 * pills popping in, the total counting up (about 3.5 s; a tap skips; instant under reduced motion); then the
 * results panel. Scoring, challenge and head-to-head logic live in src/crew.js and don't depend on either view.
 */
async function game(main, opts) {
  const { anchorId, mode, date, number } = opts;
  let level = levelOf(mode === 'daily' ? 'standard' : opts.level);
  const head = el('section', 'band cr-head');
  const status = el('p', 'cr-sub', 'Loading…');
  const eyebrow = mode === 'daily' ? 'Daily #' + number : mode === 'challenge' ? 'Challenge' + (number ? ' · Daily #' + number : '') : 'Free play';
  head.append(el('p', 'lab cr-eyebrow', 'Entourage · ' + eyebrow), status);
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
  const dailyBoard = mode === 'daily' || (mode === 'challenge' && !!opts.challenge.date);
  const kind = dailyBoard ? 'actor' : anchorKind(anchor.dept);
  const collab = collaborators(anchor);
  /* free play and challenges: the anchor has to be able to anchor a crew (the daily's always can) */
  const cantPlay = (reason) => bounce(mode === 'challenge' ? BAD_LINK : reason, suggestAnchors({ collab, pool: anchorPool(data), skip: [anchor.id, dailyAnchor(featuredDateKey(), data.daily)?.id] }));
  const pron = pronouns(anchor);
  if (!kind || !anchor.films.length) return cantPlay(ineligibleReason({ films: anchor.films.length, dept: anchor.dept }, kind, anchor.name, pron));
  const slots = slotsFor(kind);
  const core = slots.filter((s) => s.core);
  const slotAt = (pos) => slots.find((x) => x.pos === pos);
  status.textContent = 'Finding their closest collaborators…';
  let ranked;
  let real;
  let franchise;
  try {
    ({ ranked, real, franchise } = await D.wellKnownRanked(anchor, collab, ref, benchNeed(slots)));
  } catch {
    return failed();
  }
  if (!main.isConnected) return;
  if (!dailyBoard && !listed(data, anchor.id)) {
    const c = { films: anchor.films.length, ...gateCounts(slots, collab, ranked) };
    if (!playEligible(c, kind)) return cantPlay(ineligibleReason(c, kind, anchor.name, pron));
  }
  /* a challenge: the sender's crew has to be people who fit their squares on this anchor's films */
  const ch = mode === 'challenge' ? opts.challenge : null;
  const theirPicks = ch ? decodeCrew(ch.crew, slots) : null;
  if (ch && (!theirPicks || !crewFits(slots, theirPicks, collab, anchor.id))) return bounce(BAD_LINK);
  markPlayed(date, anchor.id);
  /* the strongest crew (real films together, at most two franchise regulars per collection); deep cuts and hint
     order use the franchise-capped ranking */
  const bench = benchmarkPicks(slots, real, collab, franchise);
  const benchCrew = slots.map((s) => bench[s.pos]).filter((x) => x != null);
  const topActors = ranked.Actor || [];
  const closest = closestOf(collab, slots);
  const isClosest = (pid) => closest.ids.has(pid);
  const people = new Map(); // pid -> { name, photo }
  const who = (pid) => people.get(pid) || { name: anchor.names.get(pid) || '', photo: anchor.photos.get(pid) || null };
  const first = anchor.name;
  const roleOf = (s, pid) => (s.kind === 'flex' ? capital(ROLE_NOUN[placedRole(s, collab, pid)]) : s.label);
  const { subj, poss } = pron;
  const filmsWith = (pid) => (collab.get(pid) || { projects: 0 }).projects;

  /* ---- header: the premise and (free play) the level ---- */
  const title = el('h1', 'cr-title', 'Build ' + first + '’s entourage');
  const premise = 'Pick the people ' + subj + ' keeps working with. The more films they’ve made together, the more points you score.';
  const lede = el('p', 'cr-lede cr-lede-head', premise);
  const rules = () => (kind === 'director' ? 'Four actors are required; two more actors and two Flex crew (composer, cinematographer, editor, writer or producer) are bonus.'
    : 'Four co-stars are required; two more co-stars, a director and a Flex crew member (composer, cinematographer, editor, writer or producer) are bonus.')
    + ' Picks lock in when you tap them. ' + LEVEL_LINE[level.id];
  status.textContent = rules();
  head.insertBefore(title, status);
  head.insertBefore(lede, status);
  const levels = el('div', 'cr-levels');
  if (mode === 'play') {
    const seg = el('div', 'cr-seg cr-level-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Level');
    Object.values(LEVELS).forEach((L) => {
      const b = el('button', 'cr-seg-b', L.name);
      b.type = 'button';
      b.dataset.v = L.id;
      b.onclick = () => {
        if (b.getAttribute('aria-disabled') === 'true' || level.id === L.id) return;
        level = L;
        store.set(LEVEL, L.id);
        renderAll();
      };
      seg.append(b);
    });
    levels.append(el('span', 'lab cr-level-l', 'Level'), seg);
    head.insertBefore(levels, status);
  }

  /* ---- state: picks by position (and the order they were placed), hints, misses; the daily is saved as it goes ---- */
  const devAnchor = mode === 'daily' && opts.devAnchor;
  const saveKey = devAnchor ? null : mode === 'daily' ? STORE + date : mode === 'challenge' ? opts.key : null; // a challenge never touches the daily's save
  let saved = saveKey ? store.get(saveKey) : null;
  if (saved && saved.anchorId !== anchor.id) saved = null;
  const picks = {};
  if (saved) Object.entries(saved.picks || {}).forEach(([pos, pid]) => pid != null && slotAt(+pos) && (picks[pos] = pid));
  const order = (saved && Array.isArray(saved.order) ? saved.order.filter((p) => picks[p] != null) : []);
  slots.forEach((s) => picks[s.pos] != null && !order.includes(s.pos) && order.push(s.pos));
  /* only film hints count (saves from before 3d may hold other kinds) */
  const hints = saved && Array.isArray(saved.hints) ? saved.hints.filter((h) => h && h.type === 'film' && h.film) : [];
  const missed = saved && Array.isArray(saved.missed) ? saved.missed.filter((x) => Number.isInteger(x)) : [];
  if (saved) Object.entries(saved.people || {}).forEach(([k, v]) => people.set(+k, v));
  const save = (done = false) => {
    if (!saveKey) return;
    const keep = {};
    [...Object.values(picks), ...missed].forEach((pid) => (keep[pid] = who(pid)));
    store.set(saveKey, { anchorId: anchor.id, picks, order, people: keep, hints, missed, done, started: true });
  };
  const missCost = () => missPoints(missed.length, level);
  const started = () => Object.keys(picks).length > 0 || hints.length > 0 || missed.length > 0;

  /* live crossovers: recomputed after every change (cached calls) */
  let shared = () => [];
  let crossSeq = 0;
  async function refreshCrossovers() {
    const my = ++crossSeq;
    const ids = Object.values(picks);
    if (ids.length < 2) {
      shared = () => [];
      return renderList();
    }
    try {
      const map = await D.crossovers(ids, anchor);
      if (my !== crossSeq) return;
      shared = D.pairGetter(map);
    } catch {
      return;
    }
    renderList();
  }
  const fullPicks = (p) => Object.fromEntries(slots.map((s) => [s.pos, p[s.pos] ?? null]));
  const liveRes = () => scoreCrew({ slots, picks: fullPicks(picks), collab, hintPoints: hintPoints(hints), missPoints: missCost(), shared });

  /* ---- the anchor card (both phases) ---- */
  const play = el('section', 'band cr-play cr-phase-list');
  const anchorCell = el('aside', 'cr-anchorcell');
  const card = el('div', 'cr-acard');
  const acap = el('div', 'cr-acap');
  acap.append(el('span', 'lab cr-acard-l', (kind === 'director' ? 'Director' : 'Actor') + ' · ' + eyebrow), el('span', 'cr-acard-n', first), el('span', 'cr-acard-m', plural(anchor.films.length, 'film') + ' · ' + anchor.from + '–' + anchor.to), el('p', 'cr-acard-p', premise));
  card.append(face(first, anchor.photo, 'cr-acard-f', 'h632'), acap);
  const knownEl = el('div', 'cr-known');
  anchorCell.append(card, knownEl);
  function renderKnown() {
    knownEl.replaceChildren();
    if (!level.posters) return;
    const row = el('ol', 'cr-known-row');
    row.setAttribute('aria-label', first + '’s best-known films');
    knownFor(anchor).forEach((f) => {
      const li = el('li', 'cr-kf');
      li.append(poster(f.poster, 'cr-poster cr-kf-p'), el('span', 'cr-kf-t', f.title), el('span', 'cr-kf-y', String(f.year)));
      row.append(li);
    });
    knownEl.append(el('p', 'lab cr-known-l', 'Known for'), row);
  }

  /* ---- play phase: the search, the rows, the bar ---- */
  const listCell = el('div', 'cr-listcell');
  const sb = searchBox(kind === 'director' ? 'Search actors and crew' : 'Search co-stars, directors and crew', onPick, (r) => resultMeta(r, anchor.allFilmIds));
  const rowsEl = el('div', 'cr-slots');
  const bar = el('div', 'cr-bar');
  const scoreEl = el('p', 'cr-live');
  scoreEl.setAttribute('aria-live', 'polite');
  const hintBtn = el('button', 'cr-ghost cr-hint-btn');
  hintBtn.type = 'button';
  const submit = el('button', 'cr-submit', 'Submit entourage');
  submit.type = 'button';
  const barCtl = el('div', 'cr-bar-ctl');
  barCtl.append(hintBtn, submit);
  bar.append(scoreEl, barCtl);
  listCell.append(sb.root, rowsEl, bar);
  play.append(anchorCell, listCell);
  main.append(play);
  /* narrow screens: focusing the search scrolls it up under the sticky anchor card */
  const narrow = matchMedia('(max-width: 1099px)');
  sb.input.addEventListener('focus', () => setTimeout(() => {
    if (!narrow.matches) return;
    const top = card.getBoundingClientRect().bottom;
    const y = sb.root.getBoundingClientRect().top;
    if (y > top + 8) window.scrollBy({ top: y - top - 8, behavior: reduced() ? 'auto' : 'smooth' });
  }, 60));

  /* a challenge: a short intro first (who scored what, the anchor and level), then the game; the sender's crew stays
     hidden until Submit. A game already under way (or done) skips the intro. */
  const them = ch ? ch.name || 'Your friend' : '';
  const chLine = el('p', 'cr-ch-line');
  const chSay = (done) => ch && (chLine.textContent = them + ' scored ' + ch.score + ' pts (' + ch.percent + '% of the strongest entourage) at ' + level.name + '.' + (done ? '' : ' Their entourage stays hidden until you submit.'));
  if (ch) {
    chSay(false);
    head.insertBefore(chLine, status);
    if (!saved) {
      const intro = el('div', 'cr-intro');
      const go = el('button', 'cr-submit cr-intro-go', 'Start');
      go.type = 'button';
      intro.append(el('h1', 'cr-title', them + ' scored ' + ch.score + ' pts.'), el('p', 'cr-lede', 'Build ' + first + '’s entourage at ' + level.name + '.'), el('p', 'cr-intro-sub', 'Same ' + (kind === 'director' ? 'director' : 'actor') + ', same level, same scoring. ' + (them === 'Your friend' ? 'Their' : them + '’s') + ' entourage stays hidden until you submit.'), go);
      const hide = [title, lede, chLine, status, play];
      hide.forEach((e) => (e.hidden = true));
      head.insertBefore(intro, title);
      go.onclick = () => {
        intro.remove();
        hide.forEach((e) => (e.hidden = false));
        save();
        renderAll();
        if (!matchMedia('(pointer: coarse)').matches) sb.input.focus();
      };
    }
  }

  /* ---- the rows ---- */
  const openRows = new Set();
  let flash = null; // the row just filled (a short highlight)
  function filmList(pid, res) {
    const body = el('div', 'cr-row-body');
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
    const xs = res.crossovers.filter((l) => l.a === pid || l.b === pid);
    if (xs.length) {
      body.append(el('p', 'lab cr-row-h', 'Crossovers'));
      xs.forEach((l) => l.films.forEach((f) => body.append(receipt(l, f))));
    }
    return body;
  }
  function receipt(l, f) {
    const x = el('div', 'cr-receipt');
    const t = el('p', 'cr-rc-t');
    t.append(el('span', 'cr-rc-pair', who(l.a).name + ' × ' + who(l.b).name), el('span', 'cr-rc-film', f.title + ', ' + f.year));
    x.append(poster(f.poster, 'cr-poster cr-poster-s'), t);
    return x;
  }
  /* a filled row (play list, results list): slot, face, name, "7 films · Go-to", +N; expands to the films */
  function pickRow(s, r, res, results = false) {
    const pid = r.pid;
    const p = who(pid);
    const row = el('div', 'cr-row cr-srow cr-filled' + (isClosest(pid) ? ' cr-closest' : '') + (flash === s.pos ? ' cr-flash' : ''));
    row.dataset.pos = s.pos;
    const btn = el('button', 'cr-row-b');
    btn.type = 'button';
    const t = el('span', 'cr-row-t');
    const meta = el('span', 'cr-row-m', connectionLine(r.films));
    t.append(el('span', 'lab cr-slot-l', roleOf(s, pid)), el('span', 'cr-row-n', p.name), meta);
    if (isClosest(pid)) t.append(el('span', 'cr-chip cr-chip-close', CLOSEST.chip));
    const right = el('span', 'cr-row-r');
    if (results && r.deepCut) right.append(el('span', 'cr-chip', 'Deep cut'));
    right.append(pill(results ? r.points : r.base));
    btn.append(face(p.name, p.photo, 'cr-row-f', 'w92'), t, right);
    btn.setAttribute('aria-label', roleOf(s, pid) + ': ' + p.name + ', ' + connectionLine(r.films) + ', +' + (results ? r.points : r.base) + (isClosest(pid) ? ', ' + CLOSEST.chip.toLowerCase() : '') + '. Show the films');
    const body = filmList(pid, res);
    const key = (results ? 'r' : 'p') + pid;
    const open = (on) => {
      row.classList.toggle('open', on);
      btn.setAttribute('aria-expanded', String(on));
      body.hidden = !on;
    };
    btn.onclick = () => {
      if (openRows.has(key)) openRows.delete(key);
      else openRows.add(key);
      open(openRows.has(key));
    };
    open(openRows.has(key));
    row.append(btn, body);
    return row;
  }
  function emptyRow(s) {
    const row = el('div', 'cr-row cr-srow cr-open' + (s.core ? ' cr-req' : ''));
    const b = el('button', 'cr-row-b');
    b.type = 'button';
    const t = el('span', 'cr-row-t');
    t.append(el('span', 'lab cr-slot-l', s.label), el('span', 'cr-row-e', s.kind === 'flex' ? 'Composer, cinematographer, editor, writer or producer' : 'Empty'));
    b.append(el('span', 'cr-row-f cr-row-ph', '+'), t);
    b.setAttribute('aria-label', s.label + (s.core ? ', required' : ', bonus') + ': empty. Search to fill');
    b.onclick = () => sb.input.focus();
    row.append(b);
    return row;
  }
  function renderList() {
    if (play.classList.contains('cr-done')) return;
    const res = liveRes();
    const group = (name, list) => {
      const g = el('div', 'cr-group');
      const n = list.filter((s) => picks[s.pos] != null).length;
      const h = el('h2', 'cr-group-h');
      h.append(el('span', 'lab', name), el('span', 'cr-group-n', n + ' of ' + list.length));
      g.append(h, ...list.map((s) => (picks[s.pos] != null ? pickRow(s, res.slots.find((x) => x.pos === s.pos), res) : emptyRow(s))));
      return g;
    };
    rowsEl.replaceChildren(group('Required', core), group('Bonus', slots.filter((s) => !s.core)));
    flash = null;
    const total = liveTotal(res);
    scoreEl.replaceChildren(el('span', 'lab cr-live-l', 'Score'), el('span', 'cr-live-n', String(total)), el('span', 'cr-live-u', ' pts'),
      el('span', 'cr-live-m', 'Misses: ' + missed.length + (missCost() ? ' (−' + missCost() + ')' : '')));
    scoreEl.setAttribute('aria-label', 'Score ' + total + ' points. Misses: ' + missed.length);
    const n = core.filter((s) => picks[s.pos] != null).length;
    submit.disabled = n < core.length;
    submit.title = n < core.length ? 'Fill the ' + (core.length - n) + ' required ' + (core.length - n === 1 ? 'row' : 'rows') + ' first' : '';
    renderHintBtn();
  }
  function renderLevels() {
    renderKnown();
    status.textContent = rules();
    chSay(play.classList.contains('cr-done'));
    if (mode !== 'play') return;
    const locked = started();
    levels.querySelectorAll('.cr-seg-b').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.v === level.id));
      b.setAttribute('aria-disabled', String(locked && b.dataset.v !== level.id));
    });
    levels.classList.toggle('cr-locked', locked);
    levels.title = locked ? 'Set for this game.' : '';
  }
  function renderAll() {
    renderLevels();
    renderList();
  }

  /* ---- a pick: placed and locked at once; a miss costs points ---- */
  function onPick(r) {
    if (play.classList.contains('cr-done')) return;
    const res = placePick({ slots, picks, pid: r.id, anchorId: anchor.id, collab, jobs: anchor.jobs.get(r.id) });
    if (res.error) {
      let cost = 0;
      let capped = false;
      if (isMiss(res) && !missed.includes(r.id)) {
        people.set(r.id, { name: r.name, photo: r.photo });
        const before = missCost();
        missed.push(r.id);
        cost = missCost() - before;
        capped = !cost && level.miss > 0;
        save();
      }
      sb.say(pickMessage(res, { name: r.name, anchorName: first, kind, missCost: cost, capped }), 'error');
      sb.show(false);
      sb.input.focus();
      sb.input.select();
      renderAll();
      return;
    }
    people.set(r.id, { name: r.name, photo: r.photo });
    picks[res.pos] = r.id;
    order.push(res.pos);
    flash = res.pos;
    sb.clear();
    renderAll();
    const films = filmsWith(r.id);
    const as = slotAt(res.pos).kind === 'flex' ? ROLE_NOUN[res.role] : slotAt(res.pos).label.toLowerCase();
    sb.say(r.name + ' added as ' + as + ': ' + connectionLine(films) + ', +' + livePoints(collab, r.id) + '.' + (isClosest(r.id) ? ' ' + CLOSEST.placed(first) : ''), isClosest(r.id) ? 'closest' : '');
    sb.input.focus();
    save();
    refreshCrossovers();
  }

  /* ---- hints: one film each, in an overlay; never a person, role, initials or photo ---- */
  const hintNext = () => nextHint({ level, anchor, crew: benchCrew, picked: new Set(Object.values(picks)), hints });
  function renderHintBtn() {
    const next = hintNext();
    const left = level.hintMax === Infinity ? null : level.hintMax - hints.length;
    hintBtn.replaceChildren(el('span', '', !next && hints.length ? 'Hints' : 'Hint'));
    if (next) hintBtn.append(el('span', 'cr-hint-left', left == null ? '−' + next.cost : left + ' left · −' + next.cost));
    else if (hints.length) hintBtn.append(el('span', 'cr-hint-left', plural(hints.length, 'film')));
    hintBtn.disabled = !next && !hints.length;
    hintBtn.setAttribute('aria-label', next ? 'Hint: show one of ' + poss + ' films (costs ' + plural(next.cost, 'point') + (left == null ? '' : ', ' + left + ' left') + ')' : hints.length ? 'See your hints' : 'No hints left');
  }
  hintBtn.onclick = () => {
    const next = hintNext();
    if (next) {
      hints.push(next);
      save();
      renderAll();
    }
    hintOverlay(!!next);
  };
  function hintOverlay(fresh) {
    const latest = hints[hints.length - 1];
    const body = el('div', 'cr-hov');
    if (latest) {
      const big = el('div', 'cr-hov-film');
      const t = el('div', 'cr-hov-t');
      t.append(el('p', 'lab cr-hov-n', 'Hint ' + hints.length + (fresh ? ' · −' + plural(latest.cost, 'pt') : '')), el('p', 'cr-hov-title', latest.film.title), el('p', 'cr-hov-year', String(latest.film.year)),
        el('p', 'cr-hov-clue', 'Some of the people ' + subj + ' keeps working with are in this film.'));
      big.append(poster(latest.film.poster, 'cr-poster cr-hov-p'), t);
      body.append(big);
    }
    const prev = hints.slice(0, -1);
    if (prev.length) {
      const row = el('ol', 'cr-hov-prev');
      prev.forEach((h, i) => {
        const li = el('li', 'cr-kf');
        li.append(poster(h.film.poster, 'cr-poster cr-kf-p'), el('span', 'cr-kf-t', h.film.title), el('span', 'cr-kf-y', 'Hint ' + (i + 1) + ' · ' + h.film.year));
        row.append(li);
      });
      body.append(el('p', 'lab cr-hov-h', 'Earlier hints'), row);
    }
    const next = hintNext();
    body.append(el('p', 'cr-hov-foot', next ? 'Next hint: −' + plural(next.cost, 'point') + '.' : 'No hints left.'));
    modal({ title: 'Hint', body, label: first + ' hint', onClose: () => main.querySelector('.cr-hint-btn')?.focus({ preventScroll: true }) });
  }

  /* ---- Submit, then the reveal ---- */
  submit.onclick = async () => {
    if (submit.disabled) return;
    submit.disabled = true;
    submit.textContent = 'Scoring…';
    try {
      await reveal(!reduced(), true);
    } catch {
      submit.textContent = 'Submit entourage';
      submit.disabled = false;
      sb.say('Scoring didn’t work. Try again.', 'error');
      return;
    }
    save(true);
  };

  /* ---- results (3e): a compact header, the score hero, actions, the board with the actor in the center, the details
     on demand (right column on desktop, a bottom sheet under 1100px), then the breakdown ---- */
  const hover = matchMedia('(hover: hover) and (pointer: fine)');
  const resHead = el('h1', 'cr-title cr-title-c');
  resHead.tabIndex = -1;
  const heroEl = el('section', 'cr-hero');
  const actions = el('div', 'cr-actions');
  const boardCol = el('div', 'cr-boardcol');
  const seg = el('div', 'cr-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Show');
  const bwrap = el('div', 'cr-bwrap');
  const board = el('div', 'cr-board');
  board.setAttribute('role', 'group');
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'cr-links');
  svg.setAttribute('aria-hidden', 'true');
  bwrap.append(board, svg);
  const boardHint = el('p', 'cr-board-hint', RESULTS.hint(hover.matches));
  const skipNote = el('p', 'cr-skip-note', 'Tap to skip');
  const boardCtl = el('div', 'cr-board-ctl');
  boardCtl.append(seg, boardHint);
  boardCol.append(bwrap, boardCtl, skipNote);
  const below = el('div', 'cr-below');
  const detail = el('aside', 'cr-detail');
  detail.hidden = true;
  const mainCol = el('div', 'cr-rmain');
  mainCol.append(boardCol, below);
  const side = el('div', 'cr-rside');
  side.append(heroEl, actions, detail);

  let shownRes = null; // the result on the board (yours or the strongest)
  let shownWhich = 'mine';
  let sel = null; // the person tapped or clicked (stays)
  let hov = null; // the person hovered or focused (desktop preview)
  const active = () => hov ?? sel;
  const busy = () => play.classList.contains('cr-pre') || play.classList.contains('cr-revealing');
  const posOf = (pid) => shownRes?.slots.find((r) => r.pid === pid)?.pos;

  /* the actor: the center square (not a button) */
  function actorTile() {
    const c = el('div', 'cr-cell cr-tile cr-actor');
    const ph = el('span', 'cr-photo');
    ph.append(face(first, anchor.photo, 'cr-face', 'h632'));
    const cap = el('span', 'cr-cap');
    cap.append(el('span', 'lab cr-role cr-actor-l', kind === 'director' ? 'Director' : 'Actor'), el('span', 'cr-name', first));
    c.append(ph, cap);
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', first);
    return c;
  }
  /* a pick: a button; the headshot, then role, full name, "3 films" and +N, and any tags, never over the face */
  function tileFor(r, s) {
    if (r.pid == null) {
      const c = el('div', 'cr-cell cr-tile cr-empty ' + (s.core ? 'cr-core' : 'cr-extra'));
      c.append(el('span', 'lab cr-role', s.label), el('span', 'cr-opt', 'Empty'));
      return c;
    }
    const pid = r.pid;
    const p = who(pid);
    const label = roleOf(s, pid);
    const c = el('button', 'cr-cell cr-tile ' + (s.core ? 'cr-core' : 'cr-extra') + (isClosest(pid) ? ' cr-closest' : ''));
    c.type = 'button';
    c.dataset.pid = pid;
    const ph = el('span', 'cr-photo');
    ph.append(face(p.name, p.photo));
    const cap = el('span', 'cr-cap');
    /* "3 films", any tags (One-off / Longtime partner, Closest collaborator, Deep cut), then +N at the end */
    const count = el('span', 'cr-count-row cr-settle');
    count.append(el('span', 'cr-films', plural(r.films, 'film')));
    if (shownLabel(r.films)) count.append(el('span', 'cr-chip cr-chip-s', shownLabel(r.films)));
    if (isClosest(pid)) count.append(el('span', 'cr-chip cr-chip-s cr-chip-close', CLOSEST.chip));
    if (r.deepCut) count.append(el('span', 'cr-chip cr-chip-s', 'Deep cut'));
    count.append(pill(r.points));
    cap.append(el('span', 'lab cr-role', label), el('span', 'cr-name', p.name), count);
    c.append(ph, cap);
    c.setAttribute('aria-label', label + ': ' + p.name + ', ' + connectionLine(r.films) + ', ' + plural(r.points, 'point') + (r.deepCut ? ', deep cut' : '') + (isClosest(pid) ? ', closest collaborator' : '') + '. Show their films and crossovers');
    c.setAttribute('aria-pressed', 'false');
    c.addEventListener('mouseenter', () => {
      if (!hover.matches || busy()) return;
      hov = pid;
      applySel();
    });
    c.addEventListener('focus', () => {
      if (busy()) return;
      hov = pid;
      applySel();
    });
    c.addEventListener('blur', () => {
      if (hov !== pid) return;
      hov = null;
      applySel();
    });
    c.onclick = () => {
      if (busy()) return;
      if (sel === pid) sel = hov = null;
      else sel = pid;
      applySel();
      /* under 1100px the details are a bottom sheet: bring the board to the top so the connectors stay in view */
      if (sel != null && narrow.matches) {
        const y = bwrap.getBoundingClientRect().top;
        if (Math.abs(y - 8) > 4) window.scrollBy({ top: y - 8, behavior: reduced() ? 'auto' : 'smooth' });
      }
    };
    return c;
  }
  board.addEventListener('mouseleave', () => {
    if (hov == null || !hover.matches || board.contains(document.activeElement)) return;
    hov = null;
    applySel();
  });
  /* the board; with `seq` (positions in placement order) the actor lands first, then each pick */
  function renderBoard(res, seq = null) {
    board.replaceChildren(...Array.from({ length: 9 }, (_, pos) => {
      const c = pos === 4 ? actorTile() : tileFor(res.slots.find((r) => r.pos === pos), slotAt(pos));
      if (seq) {
        const k = pos === 4 ? -1 : seq.indexOf(pos);
        c.style.setProperty('--d', (pos === 4 ? 0 : k < 0 ? 300 + seq.length * LAND : 300 + k * LAND) + 'ms');
        if (pos !== 4 && k < 0) c.classList.add('cr-rev-empty');
      }
      return c;
    }));
  }
  const LAND = 220; // ms between picks landing

  /* ---- selection: dim the others, connect the selected person to the picks they share crossover films with ---- */
  function applySel() {
    const a = shownRes ? active() : null;
    const links = a == null ? [] : shownRes.crossovers.filter((l) => l.a === a || l.b === a);
    const partners = new Set(links.map((l) => (l.a === a ? l.b : l.a)));
    board.classList.toggle('cr-has-sel', a != null);
    board.querySelectorAll('.cr-tile').forEach((t) => {
      const pid = t.dataset.pid ? +t.dataset.pid : null;
      t.classList.toggle('cr-sel', pid != null && pid === a);
      t.classList.toggle('cr-dim', a != null && pid !== a && !partners.has(pid));
      if (pid != null) t.setAttribute('aria-pressed', String(pid === sel));
    });
    drawLinks(a == null ? [] : links.map((l) => [a, l.a === a ? l.b : l.a]));
    renderDetail(a);
  }
  /* connectors run in the gutters between squares, so no line ever crosses a face or a name */
  function drawLinks(pairs, cls = '') {
    svg.replaceChildren();
    svg.setAttribute('class', 'cr-links' + (cls ? ' ' + cls : ''));
    if (!pairs.length || board.children.length < 9) return;
    svg.setAttribute('viewBox', '0 0 ' + bwrap.offsetWidth + ' ' + bwrap.offsetHeight);
    const B = [...board.children].map((e) => ({ x0: e.offsetLeft, y0: e.offsetTop, x1: e.offsetLeft + e.offsetWidth, y1: e.offsetTop + e.offsetHeight }));
    const gx = [(B[0].x1 + B[1].x0) / 2, (B[1].x1 + B[2].x0) / 2]; // gutter right of column 0, 1
    const gy = [(B[0].y1 + B[3].y0) / 2, (B[3].y1 + B[6].y0) / 2]; // gutter under row 0, 1
    const mx = (b) => (b.x0 + b.x1) / 2;
    const my = (b) => (b.y0 + b.y1) / 2;
    const route = (from, to, o) => {
      const [ra, ca, rb, cb] = [Math.floor(from / 3), from % 3, Math.floor(to / 3), to % 3];
      const A = B[from];
      const T = B[to];
      if (ra === rb && Math.abs(ca - cb) === 1) return [[ca < cb ? A.x1 : A.x0, my(A) + o], [ca < cb ? T.x0 : T.x1, my(A) + o]];
      if (ca === cb && Math.abs(ra - rb) === 1) return [[mx(A) + o, ra < rb ? A.y1 : A.y0], [mx(A) + o, ra < rb ? T.y0 : T.y1]];
      if (ra === rb) {
        const down = ra < 2;
        const y = (down ? gy[ra] : gy[1]) + o;
        return [[mx(A), down ? A.y1 : A.y0], [mx(A), y], [mx(T), y], [mx(T), down ? T.y1 : T.y0]];
      }
      if (ca === cb) {
        const right = ca < 2;
        const x = (right ? gx[ca] : gx[1]) + o;
        return [[right ? A.x1 : A.x0, my(A)], [x, my(A)], [x, my(T)], [right ? T.x1 : T.x0, my(T)]];
      }
      const dc = Math.sign(cb - ca);
      const dr = Math.sign(rb - ra);
      const xv = gx[dc > 0 ? ca : ca - 1] + o;
      const yh = gy[dr > 0 ? rb - 1 : rb] + o;
      return [[dc > 0 ? A.x1 : A.x0, my(A)], [xv, my(A)], [xv, yh], [mx(T), yh], [mx(T), dr > 0 ? T.y0 : T.y1]];
    };
    pairs.forEach(([a, b], k) => {
      const from = posOf(a);
      const to = posOf(b);
      if (from == null || to == null) return;
      const pts = route(from, to, (k % 3 - 1) * 3);
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', 'M' + pts.map((p) => p.join(' ')).join(' L'));
      path.setAttribute('class', 'cr-link');
      svg.append(path);
      [pts[0], pts[pts.length - 1]].forEach(([x, y]) => {
        const dot = document.createElementNS(SVG, 'circle');
        dot.setAttribute('cx', x);
        dot.setAttribute('cy', y);
        dot.setAttribute('r', 3);
        dot.setAttribute('class', 'cr-dot');
        svg.append(dot);
      });
    });
  }
  new ResizeObserver(() => bwrap.isConnected && !play.classList.contains('cr-revealing') && applySel()).observe(bwrap);

  /* the detail panel: the person's films with the actor, then their crossovers with the other picks on the board */
  function filmRow(f) {
    const x = el('div', 'cr-film');
    const tt = el('p', 'cr-film-t');
    tt.append(el('span', 'cr-rc-title', f.title), ', ' + f.year);
    x.append(poster(f.poster, 'cr-poster cr-poster-s'), tt);
    return x;
  }
  function renderDetail(a) {
    if (a == null) {
      detail.hidden = true;
      detail.replaceChildren();
      document.body.classList.remove('cr-sheet-open');
      return;
    }
    const r = shownRes.slots.find((x) => x.pid === a);
    const s = slotAt(r.pos);
    const p = who(a);
    const head2 = el('div', 'cr-dt-head');
    const t = el('div', 'cr-dt-t');
    t.append(el('span', 'lab cr-role', roleOf(s, a)), el('span', 'cr-dt-n', p.name),
      el('span', 'cr-dt-m', plural(r.films, 'film') + ' with ' + first + ' · +' + r.points + (r.deepCut ? ' (deep cut +' + WEIGHTS.deepCut + ')' : '')));
    const tags = el('span', 'cr-tags');
    if (shownLabel(r.films)) tags.append(el('span', 'cr-chip cr-chip-s', shownLabel(r.films)));
    if (isClosest(a)) tags.append(el('span', 'cr-chip cr-chip-s cr-chip-close', CLOSEST.chip));
    if (tags.childNodes.length) t.append(tags);
    const x = el('button', 'cr-dt-close', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.onclick = () => {
      const back = board.querySelector('.cr-tile[data-pid="' + a + '"]');
      sel = hov = null;
      applySel();
      back?.focus({ preventScroll: true });
      hov = null;
      applySel();
    };
    head2.append(face(p.name, p.photo, 'cr-row-f cr-dt-f', 'w185'), t, x);
    const body = el('div', 'cr-dt-body');
    const films = sharedFilms(anchor, a);
    body.append(el('h3', 'lab cr-dt-h', 'With ' + first));
    films.slice(0, 12).forEach((f) => body.append(filmRow(f)));
    if (films.length > 12) body.append(el('p', 'cr-more', 'and ' + (films.length - 12) + ' more'));
    body.append(el('h3', 'lab cr-dt-h', shownWhich === 'mine' ? 'Crossovers with your picks' : 'Crossovers in this entourage'));
    const xs = shownRes.crossovers.filter((l) => l.a === a || l.b === a);
    if (!xs.length) body.append(el('p', 'cr-dt-none', 'None: no film with ' + (shownWhich === 'mine' ? 'your other picks' : 'the others here') + ' without ' + first + '.'));
    xs.forEach((l) => {
      const g = el('div', 'cr-dt-g');
      g.append(el('p', 'cr-dt-gh', '+' + l.points + ' with ' + who(l.a === a ? l.b : l.a).name));
      l.films.forEach((f) => g.append(filmRow(f)));
      body.append(g);
    });
    detail.replaceChildren(el('span', 'cr-dt-grab'), head2, body);
    detail.setAttribute('aria-label', p.name + ': films and crossovers');
    detail.hidden = false;
    document.body.classList.toggle('cr-sheet-open', narrow.matches);
  }
  /* a tap outside the board and the panel clears the selection; so does Esc */
  const outside = (e) => {
    if (!main.isConnected) return document.removeEventListener('pointerdown', outside, true);
    if ((sel == null && hov == null) || busy()) return;
    if (e.target.closest && e.target.closest('.cr-tile[data-pid], .cr-detail, .cr-modal-scrim')) return;
    sel = hov = null;
    applySel();
  };
  const escClear = (e) => {
    if (!main.isConnected) return document.removeEventListener('keydown', escClear);
    if (e.key !== 'Escape' || (sel == null && hov == null) || document.querySelector('.cr-modal-scrim')) return;
    const back = board.querySelector('.cr-tile[data-pid="' + active() + '"]');
    sel = hov = null;
    applySel();
    if (back && back !== document.activeElement) back.focus({ preventScroll: true });
    hov = null;
    applySel();
  };

  /* ---- the score hero: the total (only here), a bar to the strongest entourage, where the points came from ---- */
  function heroBlock(mine, benchTotal, pct, sender) {
    const big = el('p', 'cr-total');
    const num = el('span', 'cr-pts', String(mine.total));
    big.append(num, el('span', 'cr-unit', ' pts'));
    const meter = el('div', 'cr-meter');
    meter.setAttribute('role', 'img');
    meter.setAttribute('aria-label', mine.total + ' of ' + benchTotal + ' points');
    const fill = el('span', 'cr-meter-fill');
    meter.append(fill);
    const mrow = el('div', 'cr-meter-row');
    mrow.append(meter, el('span', 'cr-meter-l', mine.total + ' of ' + benchTotal));
    const vs = el('p', 'cr-vs', RESULTS.vs(pct));
    const srcs = el('ul', 'cr-srcs');
    srcs.setAttribute('aria-label', 'Where the points came from');
    breakdown(mine).forEach((b) => srcs.append(el('li', 'cr-src', b.text)));
    heroEl.replaceChildren();
    if (ch) {
      const h = headToHead(mine.total, ch.score);
      heroEl.append(el('p', 'cr-h2h-win', h.winner === 'tie' ? 'A tie at ' + plural(mine.total, 'point') + '.'
        : h.winner === 'you' ? 'You win by ' + plural(h.by, 'point') + '.' : them + ' wins by ' + plural(h.by, 'point') + '.'));
      if (h.winner === 'you') heroEl.classList.add('cr-beat');
    }
    heroEl.append(big, mrow, vs, srcs);
    if (ch) heroEl.append(el('p', 'cr-h2h-them', them + ': ' + ch.score + ' pts (' + ch.percent + '%)'));
    heroEl.setAttribute('aria-label', 'Your score');
    const set = (n) => {
      num.textContent = String(n);
      fill.style.width = (benchTotal ? Math.min(100, (n / benchTotal) * 100) : 100) + '%';
    };
    set(mine.total);
    return set;
  }

  /* ---- actions: Challenge a friend (primary), Play again; one short line to pick your own ---- */
  function actionsBlock(res, pct) {
    const chal = el('button', 'cr-submit cr-primary', 'Challenge a friend');
    chal.type = 'button';
    chal.onclick = () => challengeSheet(res, pct);
    const again = el('button', 'cr-ghost cr-again-b', 'Play again');
    again.type = 'button';
    /* the same kind (the daily's actors, or directors after a director), the same level */
    again.onclick = () => {
      const a = playAgainAnchor(kind === 'director' ? data.directors || [] : data.daily, { daily: dailyAnchor(featuredDateKey(), data.daily)?.id, played: playedToday(date) });
      if (mode === 'play') store.set(LEVEL, level.id);
      location.hash = a ? playHash(a.id, level.id) : PLAY_ROUTES.play;
    };
    const row = el('div', 'cr-actions-row');
    row.append(chal, again);
    const own = el('a', 'mc-link cr-own', 'Pick your own ' + (kind === 'director' ? 'director' : 'actor'));
    own.href = PLAY_ROUTES.play;
    const note = el('p', 'cr-again-note');
    note.append(own);
    if (mode === 'daily') note.append(' · Today’s result stays saved.');
    actions.replaceChildren(row, note);
  }
  /* links use this page's own address: the preview on a preview, production once merged */
  const here = location.origin + location.pathname;
  /* the challenge sheet: an optional first name, Send challenge (share sheet or clipboard), and Copy my list */
  function challengeSheet(res, pct) {
    const body = el('div', 'cr-chs');
    const fid = 'cr-chal-n-' + anchor.id;
    const lab = el('label', 'lab cr-chal-l', 'Your first name (optional)');
    lab.htmlFor = fid;
    const input = el('input', 'cr-chal-in');
    input.id = fid;
    input.maxLength = NAME_MAX;
    input.autocomplete = 'given-name';
    input.value = sanitizeName(store.get(NAME) || '');
    const send = el('button', 'cr-submit cr-primary', 'Send challenge');
    send.type = 'button';
    const said = el('span', 'cr-copied');
    said.setAttribute('aria-live', 'polite');
    const out = el('p', 'cr-chal-link');
    const day = mode === 'daily' ? date : ch?.date || null;
    send.onclick = () => {
      const name = sanitizeName(input.value);
      input.value = name;
      store.set(NAME, name);
      const link = here + PLAY_ROUTES.challenge + '?' + challengeQuery({ a: anchor.id, l: level.id, s: res.total, p: pct, c: encodeCrew(slots, picks), h: res.hintCost, m: res.missCost, n: name, d: day });
      const text = challengeText({ name, total: res.total, percent: pct, anchorName: first, link });
      out.textContent = text;
      sendText(text, out, said, 'Link copied');
    };
    const copy = el('button', 'cr-textbtn', 'Copy my list');
    copy.type = 'button';
    const said2 = el('span', 'cr-copied');
    said2.setAttribute('aria-live', 'polite');
    const list = el('p', 'cr-chal-link');
    copy.onclick = () => {
      const names = slots.map((s) => picks[s.pos]).filter((x) => x != null).map((pid) => who(pid).name);
      const text = RESULTS.list(first, mode === 'daily' ? 'Daily #' + number : null, names);
      list.textContent = text;
      copyText(text, list, said2);
    };
    const field = el('div', 'cr-chal-row');
    field.append(input, send);
    const copyRow = el('div', 'cr-chs-copy');
    copyRow.append(copy, said2);
    body.append(el('p', 'cr-chs-sub', RESULTS.challengeSub(first, level.name)), lab, field, said, out, copyRow, el('p', 'cr-chs-note', RESULTS.listNote), list);
    modal({ title: 'Challenge a friend', body, label: 'Challenge a friend', foot: false, focus: input });
  }

  /* ---- below the board: the closest collaborator if missed, the head-to-head table, the breakdown ---- */
  function closestMissed() {
    if (!closest.ids.size || Object.values(picks).some(isClosest)) return null;
    const pid = [...closest.ids][0];
    const p = el('p', 'cr-closest-miss');
    p.append(el('span', 'cr-chip cr-chip-close', CLOSEST.chip), ' ', CLOSEST.missed(who(pid).name, closest.films));
    return p;
  }
  /* a challenge: square by square, then the lines that make each total (the sender's only when the link carries
     them; otherwise their total as shared, and the gap) */
  function h2hTable(mine, sender) {
    const sec = el('div', 'cr-h2h');
    const table = el('table', 'cr-h2h-t');
    const cap = el('caption', 'lab cr-eyebrow', 'Head-to-head');
    const thead = el('thead');
    const hr = el('tr');
    ['Square', 'You', them].forEach((t) => {
      const th = el('th', '', t);
      th.scope = 'col';
      hr.append(th);
    });
    thead.append(hr);
    const tbody = el('tbody');
    const cell = (r) => {
      const td = el('td');
      if (!r || r.pid == null) return td.append(el('span', 'cr-h2h-none', '–')), td;
      td.append(el('span', 'cr-h2h-n', who(r.pid).name), ' ', el('span', 'cr-h2h-p', '+' + r.points));
      return td;
    };
    slots.forEach((sl) => {
      const tr = el('tr');
      const th = el('th', 'cr-h2h-sq', sl.label);
      th.scope = 'row';
      tr.append(th, cell(mine.slots.find((r) => r.pos === sl.pos)), cell(sender.slots.find((r) => r.pos === sl.pos)));
      tbody.append(tr);
    });
    const sum = (res) => res.slots.reduce((s, r) => s + r.points, 0);
    const cross = (res) => res.crossovers.reduce((s, l) => s + l.points, 0);
    const rec = reconcile({ squares: sum(sender), crossovers: cross(sender), hints: ch.hints, misses: ch.misses, shared: ch.score });
    const tfoot = el('tbody', 'cr-h2h-sum');
    const line = (label, a, b, cls = '') => {
      const tr = el('tr', cls);
      const th = el('th', 'cr-h2h-sq', label);
      th.scope = 'row';
      tr.append(th, el('td', 'cr-h2h-v', a), el('td', 'cr-h2h-v', b));
      tfoot.append(tr);
    };
    const sg = (n) => (n < 0 ? '−' + -n : n > 0 ? '+' + n : '0');
    line('Squares', sg(sum(mine)), sg(sum(sender)));
    line('Crossovers', sg(cross(mine)), sg(cross(sender)));
    line('Hints', sg(-mine.hintCost), rec.known ? sg(-ch.hints) : 'not in link');
    line('Misses', sg(-mine.missCost), rec.known ? sg(-ch.misses) : 'not in link');
    line('Total', String(mine.total), rec.known && !rec.gap ? String(ch.score) : ch.score + ' as shared', 'cr-h2h-total');
    table.append(cap, thead, tbody, tfoot);
    sec.append(table, el('p', 'cr-brow-note', 'Each square: films together with ' + first + ' (up to ' + WEIGHTS.baseCap + ') plus any deep cut.'));
    if (!rec.known) sec.append(el('p', 'cr-h2h-gap', them + '’s link was made before hints and misses were recorded, so we show their total as shared. ' + (rec.gap ? plural(Math.abs(rec.gap), 'point') + ' of it ' + (rec.gap > 0 ? 'isn’t' : 'is more than') + ' explained by their squares and crossovers.' : 'Their squares and crossovers add up to it.')));
    else if (rec.gap) sec.append(el('p', 'cr-h2h-gap', them + '’s lines add up to ' + plural(rec.total, 'point') + ', not the ' + ch.score + ' in the link: ' + (rec.gap > 0 ? plural(rec.gap, 'point') + ' more' : plural(-rec.gap, 'point') + ' fewer') + ' than these films explain. The film data may have changed since, or the link was edited.'));
    return sec;
  }
  /* plain lines and the total; no film lists here (they live in the detail panel) */
  function breakdownBlock(res) {
    const sec = el('div', 'cr-break');
    sec.append(el('h2', 'lab cr-eyebrow', 'Breakdown'));
    breakdown(res).forEach((b) => {
      const row = el('div', 'cr-brow');
      row.append(el('span', 'cr-brow-k', b.key === 'misses' ? 'Misses (' + missed.length + ')' : b.key === 'hints' ? 'Hints (' + hints.length + ')' : b.label), el('span', 'cr-brow-v', b.text.slice(b.label.length + 1)));
      sec.append(row);
    });
    const tot = el('div', 'cr-brow cr-brow-total');
    tot.append(el('span', 'cr-brow-k', 'Total'), el('span', 'cr-brow-v', plural(res.total, 'pt')));
    sec.append(tot);
    return sec;
  }

  /* ---- Submit: the results view, scrolled to the top; the reveal starts once the board is on screen ---- */
  let timers = [];
  let finishReveal = null;
  function countUp(set, to, ms) {
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      set(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1 && finishReveal) requestAnimationFrame(step);
      else set(to);
    };
    requestAnimationFrame(step);
  }
  async function reveal(animate, fromSubmit = false) {
    const senderIds = theirPicks ? Object.values(theirPicks).filter((x) => x != null) : [];
    const all = [...Object.values(picks), ...Object.values(bench), ...senderIds].filter((x) => x != null);
    const both = D.pairGetter(await D.crossovers([...new Set(all)], anchor));
    const mine = scoreCrew({ slots, picks: fullPicks(picks), collab, topActors, hintPoints: hintPoints(hints), missPoints: missCost(), shared: both });
    const theirs = scoreCrew({ slots, picks: bench, collab, topActors, shared: both });
    const sender = theirPicks ? scoreCrew({ slots, picks: theirPicks, collab, topActors, shared: both }) : null;
    const pct = percentOf(mine.total, theirs.total);
    play.classList.add('cr-done');
    play.classList.remove('cr-phase-list');
    play.classList.add('cr-phase-reveal');
    /* the compact header; the premise, rules and level chips go */
    resHead.textContent = [mode === 'daily' ? 'Daily #' + number : mode === 'challenge' ? 'Challenge' + (number ? ' · Daily #' + number : '') : 'Free play', first, level.name].join(' · ');
    head.replaceChildren(resHead);
    head.classList.add('cr-head-c');
    const setHero = heroBlock(mine, theirs.total, pct, sender);
    actionsBlock(mine, pct);
    below.replaceChildren(...[closestMissed(), ch ? h2hTable(mine, sender) : null, breakdownBlock(mine)].filter(Boolean));
    const show = (which, seqOrder = null) => {
      shownWhich = which;
      shownRes = which === 'mine' ? mine : theirs;
      sel = hov = null;
      renderBoard(shownRes, seqOrder);
      board.setAttribute('aria-label', which === 'mine' ? RESULTS.mine : 'The strongest entourage we found');
      [...seg.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === which)));
      if (!seqOrder) applySel();
    };
    seg.replaceChildren(...[['mine', RESULTS.mine], ['bench', RESULTS.bench]].map(([v, t]) => {
      const b = el('button', 'cr-seg-b', t);
      b.type = 'button';
      b.dataset.v = v;
      b.onclick = () => !busy() && show(v);
      return b;
    }));
    play.replaceChildren(mainCol, side);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escClear);
    if (fromSubmit) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      resHead.focus({ preventScroll: true });
    }
    if (!animate) {
      show('mine');
      return;
    }
    /* the lineup: the actor, then the picks in placement order; labels settle; the score counts up in the hero and the
       bar fills; the crossovers pulse once and fade back to the clean board */
    const seqOrder = [...order];
    show('mine', seqOrder);
    setHero(0);
    play.classList.add('cr-pre');
    const landed = 300 + Math.max(0, seqOrder.length - 1) * LAND + 360;
    const finish = () => {
      if (!finishReveal) return;
      finishReveal = null;
      timers.forEach(clearTimeout);
      timers = [];
      io.disconnect();
      play.classList.remove('cr-pre', 'cr-revealing');
      play.classList.add('cr-revealed');
      setHero(mine.total);
      drawLinks([]);
      play.removeEventListener('pointerdown', finish);
      document.removeEventListener('keydown', onKey);
      applySel();
    };
    const onKey = (e) => (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') && finish();
    finishReveal = finish;
    play.addEventListener('pointerdown', finish);
    document.addEventListener('keydown', onKey);
    const run = () => {
      if (!finishReveal) return;
      play.classList.remove('cr-pre');
      play.classList.add('cr-revealing');
      timers.push(setTimeout(() => countUp(setHero, mine.total, 900), landed - 300));
      timers.push(setTimeout(() => drawLinks(mine.crossovers.map((l) => [l.a, l.b]), 'cr-pulse'), landed + 200));
      timers.push(setTimeout(finish, landed + 1500));
    };
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      run();
    }, { threshold: 0.6 });
    io.observe(bwrap);
  }

  renderAll();
  refreshCrossovers();
  if (saved && saved.done) {
    submit.disabled = true;
    try {
      await reveal(false);
    } catch {
      sb.say('Couldn’t score your saved entourage. Reload to try again.', 'error');
    }
  }
}

/* Share or copy a text: the share sheet on a touch screen, else the clipboard, else select it for copying. */
async function sendText(text, node, said, copied) {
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
    said.textContent = copied;
  } catch {
    const r = document.createRange();
    r.selectNodeContents(node);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    said.textContent = 'Select and copy the text above';
  }
}

/* Copy a text to the clipboard (Copy my list), else select it for copying. */
async function copyText(text, node, said) {
  try {
    await navigator.clipboard.writeText(text);
    said.textContent = 'Copied';
  } catch {
    const r = document.createRange();
    r.selectNodeContents(node);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    said.textContent = 'Select and copy the text above';
  }
}

/*
 * A modal dialog (hint overlay, How to play, the challenge sheet): a scrim, a panel with a title and a close button; focus moves in, Tab
 * stays inside, Esc or the scrim closes it, focus returns to what opened it.
 */
function modal({ title, body, label = title, onClose = () => {}, foot: withFoot = true, focus = null }) {
  const back = document.activeElement;
  const scrim = el('div', 'cr-modal-scrim');
  const box = el('div', 'cr-modal');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', label);
  const headEl = el('div', 'cr-modal-head');
  const h = el('h2', 'cr-modal-t', title);
  const x = el('button', 'cr-modal-x', '×');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close');
  headEl.append(h, x);
  const inner = el('div', 'cr-modal-body');
  inner.append(body);
  const foot = el('div', 'cr-modal-foot');
  const ok = el('button', 'cr-submit', 'Close');
  ok.type = 'button';
  foot.append(ok);
  box.append(headEl, inner);
  if (withFoot) box.append(foot);
  else box.classList.add('cr-modal-s');
  scrim.append(box);
  document.body.append(scrim);
  document.body.classList.add('cr-modal-open');
  const focusables = () => [...box.querySelectorAll('button, a[href], input, [tabindex]:not([tabindex="-1"])')].filter((e) => !e.disabled);
  const close = () => {
    scrim.remove();
    document.body.classList.remove('cr-modal-open');
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('hashchange', close);
    if (back && back.isConnected) back.focus({ preventScroll: true });
    onClose();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      const f = focusables();
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) {
        e.preventDefault();
        f[f.length - 1].focus();
      } else if (!e.shiftKey && i === f.length - 1) {
        e.preventDefault();
        f[0].focus();
      }
    }
  };
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('hashchange', close);
  scrim.addEventListener('pointerdown', (e) => e.target === scrim && close());
  x.onclick = close;
  ok.onclick = close;
  (focus || (withFoot ? ok : x)).focus({ preventScroll: true });
  return close;
}

/* How to play: the "?" in the game header; opens by itself once (first visit). */
const HOWTO_SEEN = 'us-crew-howto';
function howToPlay() {
  const body = el('div', 'cr-howto');
  const ol = el('ol', 'cr-howto-steps');
  HOW_TO.steps.forEach(([h, t]) => {
    const li = el('li');
    li.append(el('p', 'cr-howto-h', h), el('p', 'cr-howto-p', t));
    ol.append(li);
  });
  const lv = el('ul', 'cr-howto-levels');
  Object.values(LEVEL_LINE).forEach((t) => lv.append(el('li', '', t)));
  body.append(ol, lv);
  store.set(HOWTO_SEEN, true);
  return modal({ title: HOW_TO.title, body });
}
