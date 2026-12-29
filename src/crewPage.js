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
  crewNumber, shareText, nextHint, hintPoints, sharedFilms, knownFor, resultMeta, playAgainAnchor, closestOf, reconcile,
  POPULAR, gateCounts, playEligible, ineligibleReason, suggestAnchors, parseChallenge, challengeQuery, challengeText,
  encodeCrew, decodeCrew, crewFits, sanitizeName, headToHead, NAME_MAX,
  PLAY_ROUTES, playHash,
} from './crew.js';
import { connectionLine, CLOSEST, LEVEL_LINE, HOW_TO } from './crewCopy.js';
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
  document.title = 'Assemble the crew · ' + chrome.appName;
  /* How to play opens by itself once, on the first visit to the game */
  if (!store.get(HOWTO_SEEN)) setTimeout(() => main.isConnected && !document.querySelector('.cr-modal') && howToPlay(), 0);

  if (DEMO) {
    main.append(el('p', 'band cr-note', 'The crew game needs TMDB data. Add VITE_TMDB_TOKEN to .env.'));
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
const BAD_LINK = 'That challenge link doesn’t work: it may have been changed or cut short. Pick an anchor to play instead.';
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
  const status = el('p', 'band cr-note', 'Dealing today’s anchor…');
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
  head.append(el('p', 'lab cr-eyebrow', 'Assemble the crew · Free play'), el('h1', 'cr-title', 'Pick an anchor'), el('p', 'cr-lede', 'Any actor or director with enough well-known collaborators. You’ll build the crew around them.'));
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
    checkLine.textContent = 'Checking whether ' + r.name + ' has a crew…';
    checking.hidden = false;
    let data;
    let res;
    try {
      data = await loadData();
      if (my !== seq) return;
      if (anchorKind(r.dept) && listed(data, r.id)) return void (location.hash = playHash(r.id, level.id));
      res = await checkAnchor(r.id, data, (n, of) => my === seq && (checkLine.textContent = 'Checking whether ' + r.name + ' has a crew… ' + n + ' / ' + of + ' films'), r.dept);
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
  const title = el('h1', 'cr-title', 'Build ' + first + '’s crew');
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
  const submit = el('button', 'cr-submit', 'Submit crew');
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
  const chSay = (done) => ch && (chLine.textContent = them + ' scored ' + ch.score + ' pts (' + ch.percent + '% of the strongest crew) at ' + level.name + '.' + (done ? '' : ' Their crew stays hidden until you submit.'));
  if (ch) {
    chSay(false);
    head.insertBefore(chLine, status);
    if (!saved) {
      const intro = el('div', 'cr-intro');
      const go = el('button', 'cr-submit cr-intro-go', 'Start');
      go.type = 'button';
      intro.append(el('h1', 'cr-title', them + ' scored ' + ch.score + ' pts.'), el('p', 'cr-lede', 'Build ' + first + '’s crew at ' + level.name + '.'), el('p', 'cr-intro-sub', 'Same anchor, same level, same scoring. ' + (them === 'Your friend' ? 'Their' : them + '’s') + ' crew stays hidden until you submit.'), go);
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
      await reveal(!reduced());
    } catch {
      submit.textContent = 'Submit crew';
      submit.disabled = false;
      sb.say('Scoring didn’t work. Try again.', 'error');
      return;
    }
    save(true);
  };

  /* the reveal grid: board, connectors, pills */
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
  const skipNote = el('p', 'cr-skip-note', 'Tap to skip');
  boardCell.append(seg, bwrap, legend, xinfo, skipNote);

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
      /* never outside the score card: a pill may sit on another pill, never on a face or a name */
      const padX = Math.max(12, w * 0.09);
      const padY = Math.max(9, w * 0.065);
      x = Math.min(c.x1 - padX, Math.max(c.x0 + padX, x));
      y = Math.min(c.y1 - padY, Math.max(c.y0 + padY, y));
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
  function tileFor(r, s) {
    const c = el('div', 'cr-cell cr-tile ' + (s.core ? 'cr-core' : 'cr-extra') + (r.pid == null ? ' cr-miss' : '') + (r.pid != null && isClosest(r.pid) ? ' cr-closest' : ''));
    if (r.pid == null) {
      c.append(el('span', 'cr-plus', '–'), el('span', 'lab cr-role', s.label), el('span', 'cr-opt', 'Empty'));
      return c;
    }
    const p = who(r.pid);
    const label = roleOf(s, r.pid);
    const ph = el('span', 'cr-photo');
    ph.append(face(p.name, p.photo), pill(r.points));
    const cap = el('span', 'cr-cap');
    const metaRow = el('span', 'cr-meta');
    metaRow.append(el('span', 'lab cr-role', label), el('span', 'cr-films cr-settle', connectionLine(r.films)));
    if (r.deepCut) metaRow.append(el('span', 'cr-chip cr-chip-s', 'Deep cut'));
    cap.append(el('span', 'cr-name', p.name), metaRow);
    c.append(ph, cap);
    if (isClosest(r.pid)) c.append(el('span', 'cr-close-tag', 'Closest'));
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', label + ': ' + p.name + ', ' + connectionLine(r.films) + ', ' + r.points + ' points' + (r.crossover ? ', crossover' : '') + (r.deepCut ? ', deep cut' : '') + (isClosest(r.pid) ? ', ' + CLOSEST.chip.toLowerCase() : ''));
    return c;
  }
  /* the board for a result; with `seq`, the squares land in that order (positions), one by one */
  function renderResultBoard(res, sub, seq = null) {
    board.classList.add('cr-done');
    board.replaceChildren(...Array.from({ length: 9 }, (_, pos) => {
      if (pos === 4) return scoreCard(seq ? 0 : res.total, sub);
      const c = tileFor(res.slots.find((r) => r.pos === pos), slotAt(pos));
      if (seq) {
        const k = seq.indexOf(pos);
        c.classList.add('cr-rev');
        c.style.setProperty('--d', (k < 0 ? 0 : 300 + k * LAND) + 'ms');
        if (k < 0) c.classList.add('cr-rev-empty');
      }
      return c;
    }));
  }
  const LAND = 340; // ms between squares landing
  let timers = [];
  let skipReveal = null;
  function countUp(to, ms) {
    const n = board.children[4]?.querySelector('.cr-sc-pts');
    if (!n) return;
    const t0 = performance.now();
    const step = (t) => {
      if (!n.isConnected) return;
      const k = Math.min(1, (t - t0) / ms);
      n.textContent = String(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1 && skipReveal) requestAnimationFrame(step);
      else n.textContent = String(to);
    };
    requestAnimationFrame(step);
  }

  /* ---- results ---- */
  const resultsList = el('div', 'cr-crewlist');
  async function reveal(animate) {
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
    chSay(true);
    levels.querySelectorAll('.cr-seg-b').forEach((b) => b.setAttribute('aria-disabled', String(b.dataset.v !== level.id)));
    const show = (which, seqOrder) => {
      const res = which === 'mine' ? mine : theirs;
      shownRes = res;
      activeLink = null;
      renderResultBoard(res, which === 'mine' ? pct + '% of the strongest' : 'Strongest crew', seqOrder);
      board.setAttribute('aria-label', which === 'mine' ? 'Your crew' : 'The strongest crew we found');
      [...seg.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === which)));
    };
    seg.replaceChildren(...[['mine', 'Your crew'], ['bench', 'Strongest crew']].map(([v, t]) => {
      const b = el('button', 'cr-seg-b', t);
      b.type = 'button';
      b.dataset.v = v;
      b.onclick = () => {
        show(v, null);
        drawLinks(shownRes);
      };
      return b;
    }));
    const panel = el('div', 'cr-panel-res');
    const missedLine = closestMissed();
    panel.append(ch ? headToHeadBlock(mine, pct, sender) : scoreHero(mine, theirs, pct));
    if (missedLine) panel.append(missedLine);
    panel.append(breakdownBlock(mine), resultsCrew(mine), shareBlock(mine, pct), challengeBlock(mine, pct));
    play.replaceChildren(anchorCell, boardCell, panel);
    if (!animate) {
      show('mine', null);
      seg.hidden = false;
      drawLinks(mine);
      return;
    }
    /* the lineup: squares land in placement order, then connectors draw, pills pop, labels settle, the total counts up */
    const seqOrder = [...order];
    show('mine', seqOrder);
    const landed = 300 + Math.max(0, seqOrder.length - 1) * LAND + 380;
    const total = landed + 900;
    play.classList.add('cr-revealing');
    panel.classList.add('cr-wait');
    countUp(mine.total, total);
    const finish = () => {
      if (!skipReveal) return;
      skipReveal = null;
      timers.forEach(clearTimeout);
      timers = [];
      play.classList.remove('cr-revealing');
      play.classList.add('cr-revealed');
      board.querySelectorAll('.cr-rev').forEach((c) => c.classList.remove('cr-rev'));
      const n = board.children[4]?.querySelector('.cr-sc-pts');
      if (n) n.textContent = String(mine.total);
      if (!svg.childNodes.length) drawLinks(mine);
      svg.classList.remove('cr-draw');
      pills.classList.remove('cr-pop');
      panel.classList.remove('cr-wait');
      seg.hidden = false;
      play.removeEventListener('pointerdown', finish);
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') && finish();
    skipReveal = finish;
    play.addEventListener('pointerdown', finish);
    document.addEventListener('keydown', onKey);
    timers.push(setTimeout(() => {
      svg.classList.add('cr-draw');
      pills.classList.add('cr-pop');
      drawLinks(mine);
    }, landed));
    timers.push(setTimeout(finish, total + 400));
  }

  function closestMissed() {
    if (!closest.ids.size || Object.values(picks).some(isClosest)) return null;
    const pid = [...closest.ids][0];
    const p = el('p', 'cr-closest-miss');
    p.append(el('span', 'cr-chip cr-chip-close', CLOSEST.chip), ' ', CLOSEST.missed(who(pid).name, closest.films));
    return p;
  }
  function scoreHero(mine, theirs, pct) {
    const sec = el('div', 'cr-hero');
    const big = el('p', 'cr-total');
    big.append(el('span', 'cr-pts', String(mine.total)), el('span', 'cr-unit', ' pts'));
    sec.append(el('p', 'lab cr-eyebrow', (mode === 'daily' ? 'Crew #' + number : 'Free play') + ' · ' + level.name), big, el('p', 'cr-vs', pct + '% of the strongest crew we found (' + theirs.total + ' pts)'));
    if (pct > 100) sec.classList.add('cr-beat');
    return sec;
  }
  /* a challenge's results: who won, both scores and percents, square by square, then the lines that make each total
     (the sender's only when the link carries them; otherwise their total as shared, and the gap) */
  function headToHeadBlock(mine, pct, sender) {
    const sec = el('div', 'cr-hero cr-h2h');
    const h = headToHead(mine.total, ch.score);
    const verdict = h.winner === 'tie' ? 'A tie at ' + plural(mine.total, 'point') + '.'
      : h.winner === 'you' ? 'You win by ' + plural(h.by, 'point') + '.' : them + ' wins by ' + plural(h.by, 'point') + '.';
    const scores = el('div', 'cr-h2h-sc');
    [['You', mine.total, pct, h.winner === 'you'], [them, ch.score, ch.percent, h.winner === 'them']].forEach(([name, pts, p, won]) => {
      const c = el('div', 'cr-h2h-side' + (won ? ' cr-won' : ''));
      const big = el('p', 'cr-total');
      big.append(el('span', 'cr-pts', String(pts)), el('span', 'cr-unit', ' pts'));
      c.append(el('p', 'lab cr-h2h-who', name), big, el('p', 'cr-vs', p + '% of the strongest'));
      scores.append(c);
    });
    const table = el('table', 'cr-h2h-t');
    const cap = el('caption', 'lab cr-eyebrow', 'Square by square');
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
    /* the lines that reconcile each player's squares with their total */
    const sum = (res) => res.slots.reduce((s, r) => s + r.points, 0);
    const cross = (res) => res.crossovers.reduce((s, l) => s + l.points, 0);
    const rec = reconcile({ squares: sum(sender), crossovers: cross(sender), hints: ch.hints, misses: ch.misses, shared: ch.score });
    const tfoot = el('tbody', 'cr-h2h-sum');
    const line = (label, a, b, cls = '') => {
      const tr = el('tr', cls);
      const th = el('th', 'cr-h2h-sq', label);
      th.scope = 'row';
      const ta = el('td', 'cr-h2h-v', a);
      const tb = el('td', 'cr-h2h-v', b);
      tr.append(th, ta, tb);
      tfoot.append(tr);
    };
    const sg = (n) => (n < 0 ? '−' + -n : n > 0 ? '+' + n : '0');
    line('Squares', sg(sum(mine)), sg(sum(sender)));
    line('Crossovers', sg(cross(mine)), sg(cross(sender)));
    line('Hints', sg(-mine.hintCost), rec.known ? sg(-ch.hints) : 'not in link');
    line('Misses', sg(-mine.missCost), rec.known ? sg(-ch.misses) : 'not in link');
    line('Total', String(mine.total), rec.known && !rec.gap ? String(ch.score) : ch.score + ' as shared', 'cr-h2h-total');
    table.append(cap, thead, tbody, tfoot);
    sec.append(el('p', 'lab cr-eyebrow', 'Challenge · ' + (number ? 'Daily #' + number + ' · ' : '') + level.name), el('p', 'cr-h2h-win', verdict), scores, table,
      el('p', 'cr-brow-note', 'Each square: films together with ' + first + ' (up to ' + WEIGHTS.baseCap + ') plus any deep cut.'));
    if (!rec.known) sec.append(el('p', 'cr-h2h-gap', them + '’s link was made before hints and misses were recorded, so we show their total as shared. ' + (rec.gap ? plural(Math.abs(rec.gap), 'point') + ' of it ' + (rec.gap > 0 ? 'isn’t' : 'is more than') + ' explained by their squares and crossovers.' : 'Their squares and crossovers add up to it.')));
    else if (rec.gap) sec.append(el('p', 'cr-h2h-gap', them + '’s lines add up to ' + plural(rec.total, 'point') + ', not the ' + ch.score + ' in the link: ' + (rec.gap > 0 ? plural(rec.gap, 'point') + ' more' : plural(-rec.gap, 'point') + ' fewer') + ' than these films explain. The film data may have changed since, or the link was edited.'));
    if (h.winner === 'you') sec.classList.add('cr-beat');
    return sec;
  }
  function breakdownBlock(res) {
    const sec = el('div', 'cr-break');
    sec.append(el('h2', 'lab cr-eyebrow', 'Breakdown'));
    breakdown(res).forEach((b) => {
      const row = el('div', 'cr-brow');
      row.append(el('span', 'cr-brow-k', b.key === 'misses' ? 'Misses (' + missed.length + ')' : b.key === 'hints' ? 'Hints (' + hints.length + ')' : b.label), el('span', 'cr-brow-v', b.text.slice(b.label.length + 1)));
      sec.append(row);
      if (b.key === 'crossovers') {
        sec.append(el('p', 'cr-brow-note', 'Two people in your crew who also made a film together without ' + first + '. +1 per film, up to +' + WEIGHTS.linkCap + ' per pair.'));
        res.crossovers.forEach((l) => l.films.forEach((f) => sec.append(receipt(l, f))));
      }
      if (b.key === 'deep') sec.append(el('p', 'cr-brow-note', 'Deep cut: an actor who keeps coming back but isn’t one of ' + poss + ' five best-known regulars, +' + WEIGHTS.deepCut + '.'));
      if (b.key === 'misses' && missed.length) sec.append(el('p', 'cr-brow-note', 'Picks who never worked with ' + first + ' in a crew role: ' + missed.map((id) => who(id).name || 'someone').join(', ') + '.'));
    });
    return sec;
  }
  function resultsCrew(res) {
    const sec = el('div', 'cr-rcrew');
    sec.append(el('h2', 'lab cr-eyebrow', 'Your crew'), resultsList);
    const rows = slots.map((s) => [s, res.slots.find((x) => x.pos === s.pos)]).filter(([, x]) => x.pid != null);
    resultsList.replaceChildren(...rows.map(([s, x]) => pickRow(s, x, res, true)));
    return sec;
  }
  /* links and share text use this page's own address: the preview on a preview, production once merged */
  const here = location.origin + location.pathname; // links use this page's origin (previews link to previews)
  function shareBlock(res, pct) {
    const sec = el('div', 'cr-share');
    const text = shareText({ number: mode === 'daily' ? number : null, total: res.total, percent: pct, result: res, hints: hints.length, misses: missed.length, level, url: here + (mode === 'daily' ? PLAY_ROUTES.daily : playHash(anchor.id, level.id)) });
    const pre = el('pre', 'cr-share-t', text);
    const share = el('button', 'cr-submit', 'Share');
    share.type = 'button';
    const done = el('span', 'cr-copied');
    done.setAttribute('aria-live', 'polite');
    share.onclick = () => sendText(text, pre, done, 'Copied');
    const again = el('button', 'cr-ghost cr-again-b', 'Play again');
    again.type = 'button';
    /* the same kind of anchor (the daily's actors, or directors after a director), the same level */
    again.onclick = () => {
      const a = playAgainAnchor(kind === 'director' ? data.directors || [] : data.daily, { daily: dailyAnchor(featuredDateKey(), data.daily)?.id, played: playedToday(date) });
      if (mode === 'play') store.set(LEVEL, level.id);
      location.hash = a ? playHash(a.id, level.id) : PLAY_ROUTES.play;
    };
    const own = el('a', 'mc-link cr-own', 'pick your own anchor');
    own.href = PLAY_ROUTES.play;
    const row = el('div', 'cr-share-row');
    row.append(share, again, done);
    const sub = el('p', 'cr-share-sub');
    sub.append(mode === 'daily' ? 'Play again deals a random actor in free play; your daily result stays saved. Or ' : 'Play again deals another random ' + kind + ' at ' + level.name + '. Or ', own, '.');
    sec.append(el('h2', 'lab cr-eyebrow', 'Share'), pre, row, sub);
    return sec;
  }
  /* Challenge a friend: a link with this anchor, level, score, percent, crew, hint and miss points (and the date for a
     daily), sent with a line of text; no picks or squares in the text. */
  function challengeBlock(res, pct) {
    const sec = el('div', 'cr-chal');
    const fid = 'cr-chal-n-' + anchor.id;
    const lab = el('label', 'lab cr-chal-l', 'Your first name (optional)');
    lab.htmlFor = fid;
    const input = el('input', 'cr-chal-in');
    input.id = fid;
    input.maxLength = NAME_MAX;
    input.autocomplete = 'given-name';
    input.value = sanitizeName(store.get(NAME) || '');
    const btn = el('button', 'cr-submit', 'Challenge a friend');
    btn.type = 'button';
    const said = el('span', 'cr-copied');
    said.setAttribute('aria-live', 'polite');
    const out = el('p', 'cr-chal-link');
    const day = mode === 'daily' ? date : ch?.date || null;
    btn.onclick = () => {
      const name = sanitizeName(input.value);
      input.value = name;
      store.set(NAME, name);
      const link = here + PLAY_ROUTES.challenge + '?' + challengeQuery({ a: anchor.id, l: level.id, s: res.total, p: pct, c: encodeCrew(slots, picks), h: res.hintCost, m: res.missCost, n: name, d: day });
      const text = challengeText({ name, total: res.total, anchorName: first, link });
      out.textContent = text;
      sendText(text, out, said, 'Link copied');
    };
    const field = el('div', 'cr-chal-row');
    field.append(input, btn, said);
    sec.append(el('h2', 'lab cr-eyebrow', 'Challenge a friend'), el('p', 'cr-share-sub cr-chal-sub', 'They get ' + first + ' at ' + level.name + ' and see your score; your crew stays hidden until they submit.'), lab, field, out);
    return sec;
  }

  renderAll();
  refreshCrossovers();
  if (saved && saved.done) {
    submit.disabled = true;
    try {
      await reveal(false);
    } catch {
      sb.say('Couldn’t score your saved crew. Reload to try again.', 'error');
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

/*
 * A modal dialog (hint overlay, How to play): a scrim, a panel with a title and a close button; focus moves in, Tab
 * stays inside, Esc or the scrim closes it, focus returns to what opened it.
 */
function modal({ title, body, label = title, onClose = () => {} }) {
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
  box.append(headEl, inner, foot);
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
  ok.focus({ preventScroll: true });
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
