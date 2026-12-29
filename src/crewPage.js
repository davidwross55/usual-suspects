/*
 * "Assemble the crew" page (#/crew daily; #/crew/play the free-play picker; #/crew/play/<id>?l=<level> free play with an
 * anchor; #/crew/challenge?a&l&s&p&c&n[&d] a friend's challenge, see parseChallenge in src/crew.js).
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
  WEIGHTS, LEVELS, levelOf, anchorKind, slotsFor, collaborators, placePick, placedRole, pickMessage, removePick,
  swapsLeft, livePoints, scoreCrew, liveTotal, breakdown, connectorsFor, benchmarkPicks, benchNeed, percentOf, dailyAnchor,
  crewNumber, shareText, nextHint, hintPoints, sharedFilms, foundHints, knownFor, resultMeta, playAgainAnchor, SHARE_URL,
  POPULAR, gateCounts, playEligible, ineligibleReason, suggestAnchors, parseChallenge, challengeQuery, challengeText,
  encodeCrew, decodeCrew, crewFits, sanitizeName, headToHead, NAME_MAX,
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
const LEVEL = 'us-crew-level'; // the last level chosen in free play
const NAME = 'us-crew-name'; // the first name last put on a challenge link
const CHALLENGE = 'us-crew-ch-'; // a challenge game in progress, by link (never the daily's own save)
/* a one-line message (and suggested anchors) for the picker after a bad link or an anchor who can't anchor */
let notice = null;
const bounce = (text, suggest = []) => {
  notice = { text, suggest };
  location.replace('#/crew/play');
};
const pronouns = (p) => (p.gender === 2 ? { subj: 'he', obj: 'him', poss: 'his' } : p.gender === 1 ? { subj: 'she', obj: 'her', poss: 'her' } : { subj: p.name, obj: p.name, poss: p.name + '’s' });
/* the anchors we already know can anchor: the daily's actors and the directors list */
const listed = (data, id) => data.daily.some((d) => d.id === id) || (data.directors || []).some((d) => d.id === id);
const anchorPool = (data) => [...data.daily, ...(data.directors || [])];
const playHash = (id, level) => '#/crew/play/' + id + (level && level !== 'standard' ? '?l=' + level : '');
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
const LEVEL_LINE = {
  easy: 'Easy: the Known for posters from the start, unlimited hints at 1 point each, unlimited swaps.',
  standard: 'Standard: 3 hints, 3 swaps. Same rules as the daily.',
  expert: 'Expert: 1 hint, 1 swap, no Known for posters.',
};
const HINT_VERB = { Actor: 'was in', Director: 'directed', Composer: 'scored', Cinematographer: 'shot', Editor: 'edited', Writer: 'wrote', Producer: 'produced' };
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
  game(main, { anchorId: a.id, mode: 'daily', date, number: crewNumber(date), ref: data.wellKnown, level: 'standard' });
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
  const sb = searchBox('Search an actor or a director', async (r) => {
    const my = ++seq;
    sb.show(false);
    sb.say('Checking ' + r.name + '…');
    say('');
    let data;
    let res;
    try {
      data = await loadData();
      if (anchorKind(r.dept) && listed(data, r.id)) return void (location.hash = playHash(r.id, level.id));
      res = await checkAnchor(r.id, data, (n, of) => my === seq && sb.say('Checking ' + r.name + '’s films… ' + n + ' / ' + of), r.dept);
    } catch {
      if (my === seq) sb.say('Couldn’t check ' + r.name + '. Try again in a moment.', 'error');
      return;
    }
    if (my !== seq || !main.isConnected) return;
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
  box.append(levels, levelNote, sb.root, note, popular, deals);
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
  try {
    ({ ranked } = await D.wellKnownRanked(anchor, collab, ref, benchNeed(slots)));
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
  const bench = benchmarkPicks(slots, ranked, collab);
  const topActors = ranked.Actor || [];
  /* hint targets: the benchmark crew, closest first (films together, a franchise counted at most twice), each with
     the role they hold in their square */
  const hintTargets = slots.filter((s) => bench[s.pos] != null)
    .map((s, i) => ({ pid: bench[s.pos], role: placedRole(s, collab, bench[s.pos]), i, n: collab.get(bench[s.pos])?.rank?.get('*') || 0 }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map(({ pid, role }) => ({ pid, role }));
  const people = new Map(); // pid -> { name, photo }
  const who = (pid) => people.get(pid) || { name: anchor.names.get(pid) || '', photo: anchor.photos.get(pid) || null };
  const first = anchor.name;
  const roleOf = (s, pid) => (s.kind === 'flex' ? capital(ROLE_NOUN[placedRole(s, collab, pid)]) : s.label);

  /* header: the premise, and (narrow screens) the anchor strip */
  const title = el('h1', 'cr-title', 'Build ' + first + '’s crew');
  const obj = anchor.gender === 2 ? 'him' : anchor.gender === 1 ? 'her' : first;
  const poss = anchor.gender === 2 ? 'his' : anchor.gender === 1 ? 'her' : first + '’s';
  const subj = anchor.gender === 2 ? 'he' : anchor.gender === 1 ? 'she' : first;
  const lede = el('p', 'cr-lede', 'Pick the people ' + subj + ' keeps working with. The more films they’ve made together, the more points you score.');
  const swapRule = () => (level.swaps === Infinity ? 'Placing is free, and so is removing someone on Easy.'
    : 'Placing is free; removing someone uses ' + (level.swaps === 1 ? 'your one swap.' : 'one of your ' + level.swaps + ' swaps.'));
  const rules = () => (kind === 'director'
    ? 'Fill the four actor squares to submit. Two extra actors and two Flex crew squares (a composer, cinematographer, editor, writer or producer) are optional and score more.'
    : 'Fill the four co-star squares to submit. Two extra co-stars, a director and a Flex crew square (a composer, cinematographer, editor, writer or producer) are optional and score more.')
    + ' Search for anyone and we’ll place them. ' + swapRule() + ' One submission.';
  status.textContent = rules();
  const strip = el('div', 'cr-strip');
  const stripT = el('div', 'cr-strip-t');
  stripT.append(el('span', 'lab cr-strip-l', (kind === 'director' ? 'Director' : 'Actor') + ' · ' + eyebrow), el('span', 'cr-strip-n', first));
  strip.append(face(first, anchor.photo, 'cr-strip-f', 'w185'), stripT);
  head.insertBefore(title, status);
  head.insertBefore(lede, status);
  /* free play: the level chips, under the premise (the daily is always Standard) */
  const levels = el('div', 'cr-levels');
  const levelNote = el('p', 'cr-level-note');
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
        status.textContent = rules();
        renderLevels();
        renderBoard();
      };
      seg.append(b);
    });
    levels.append(el('span', 'lab cr-level-l', 'Level'), seg);
    head.insertBefore(levels, status);
    head.insertBefore(levelNote, status);
  }
  head.append(strip);

  /* state: picks by board position, hints and swaps used; the daily game is saved as it goes */
  const saveKey = mode === 'daily' ? STORE + date : mode === 'challenge' ? opts.key : null; // a challenge never touches the daily's save
  let saved = saveKey ? store.get(saveKey) : null;
  if (saved && saved.anchorId !== anchor.id) saved = null;
  const picks = {};
  if (saved) Object.entries(saved.picks || {}).forEach(([pos, pid]) => pid != null && slotAt(+pos) && (picks[pos] = pid));
  const hints = saved && Array.isArray(saved.hints) ? saved.hints.filter((h) => h && h.type) : [];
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
  const liveRes = () => scoreCrew({ slots, picks: fullPicks(picks), collab, hintPoints: hintPoints(hints), shared });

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
  const hintNote = el('p', 'cr-hint-note');
  const knownEl = el('div', 'cr-known');
  const hintList = el('div', 'cr-hint-list');
  hintCell.append(hintHead, hintNote, knownEl, hintList);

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
  /* a challenge: a short intro first (who scored what, the anchor and level), then the game; the sender's crew stays
     hidden until Submit. A game already under way (or done) skips the intro. */
  const them = ch ? ch.name || 'Your friend' : '';
  const chLine = el('p', 'cr-ch-line');
  const chSay = (done) => ch && (chLine.textContent = them + ' scored ' + ch.score + ' pts (' + ch.percent + '% of the strongest crew) at ' + level.name + '.' + (done ? '' : ' Their crew stays hidden until you submit.'));
  if (ch) {
    const line = chLine;
    chSay(false);
    head.insertBefore(line, status);
    if (!saved) {
      const intro = el('div', 'cr-intro');
      const go = el('button', 'cr-submit cr-intro-go', 'Start');
      go.type = 'button';
      intro.append(el('h1', 'cr-title', them + ' scored ' + ch.score + ' pts.'), el('p', 'cr-lede', 'Build ' + first + '’s crew at ' + level.name + '.'), el('p', 'cr-intro-sub', 'Same anchor, same level, same scoring. ' + (them === 'Your friend' ? 'Their' : them + '’s') + ' crew stays hidden until you submit.'), go);
      const hide = [title, lede, line, status, play];
      hide.forEach((e) => (e.hidden = true));
      head.insertBefore(intro, title);
      go.onclick = () => {
        intro.remove();
        hide.forEach((e) => (e.hidden = false));
        save();
        renderBoard();
        if (!matchMedia('(pointer: coarse)').matches) sb.input.focus();
      };
    }
  }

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
      const left = swapsLeft(swapsUsed, level);
      const b = el(left ? 'button' : 'div', cls + ' cr-filled' + (armed === s.pos ? ' cr-armed' : '') + (left ? '' : ' cr-locked'));
      const photo = photoOf(p, pts);
      if (left) photo.append(el('span', 'cr-rm', '×'));
      if (armed === s.pos) photo.append(el('span', 'cr-confirm', level.swaps === Infinity ? 'Tap again to remove' : 'Tap again to remove. Uses 1 of ' + left + ' swap' + (left === 1 ? '' : 's')));
      b.append(photo, caption(label, p.name, films));
      const desc = label + ': ' + p.name + ', ' + plural(films, 'film') + ', +' + pts + '. ';
      if (left) {
        b.type = 'button';
        b.setAttribute('aria-label', desc + (armed === s.pos ? 'Press again to remove' + (left === Infinity ? '' : ' (uses a swap)') : left === Infinity ? 'Remove' : 'Remove (uses a swap, ' + left + ' left)'));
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
    const left = swapsLeft(swapsUsed, level);
    const n2 = left === Infinity ? 'unlimited' : String(left);
    swapsEl.textContent = 'Swaps left: ' + n2;
    swapsM.textContent = left === Infinity ? 'Swaps ∞' : 'Swaps ' + left;
    swapsM.setAttribute('aria-label', 'Swaps left: ' + n2);
    renderLevels();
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
      sb.say(pickMessage(res, { name: r.name, anchorName: first, kind, swaps: swapsLeft(swapsUsed, level) }), 'error');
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
    const res = removePick({ picks, swapsUsed }, pos, level);
    if (res.error) return sb.say('No swaps left: your crew is locked in.', 'error');
    delete picks[pos];
    swapsUsed = res.swapsUsed;
    renderBoard();
    const left = swapsLeft(swapsUsed, level);
    sb.say('Removed ' + who(pid).name + '. ' + (left === Infinity ? '' : left ? plural(left, 'swap') + ' left.' : 'No swaps left: the rest of your crew is locked in.'));
    board.children[pos]?.focus();
    save();
    refreshCrossovers();
  }

  /* ---- levels: chosen before the game starts; locked after the first pick, hint or swap ---- */
  function renderLevels() {
    if (mode !== 'play') return;
    const locked = Object.keys(picks).length > 0 || hints.length > 0 || swapsUsed > 0;
    levels.querySelectorAll('.cr-seg-b').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.v === level.id));
      b.setAttribute('aria-disabled', String(locked && b.dataset.v !== level.id));
    });
    levels.classList.toggle('cr-locked', locked);
    levelNote.textContent = LEVEL_LINE[level.id] + (locked ? ' Set for this game.' : '');
  }

  /* ---- hints: one-way and cumulative; never a name ---- */
  const posterHint = () => level.posters === 'free' || hints.some((h) => h.type === 'posters');
  const hintNext = () => nextHint({
    level, targets: hintTargets, picked: new Set(Object.values(picks)), hints, who,
    filmsOf: (pid, role) => sharedFilms(anchor, pid, role),
  });
  const ptsText = (n) => (n ? '−' + n + ' pt' + (n === 1 ? '' : 's') : 'free');
  const HINT_STEPS = {
    standard: 'Hint 1: ' + poss + ' best-known films (−1). Hint 2: a close collaborator’s role and one film they made together (−2). Hint 3: that person’s initials and a blurred photo (−2). No hint ever names anyone.',
    easy: 'Each hint shows a close collaborator’s role and one film they made together, then that person’s initials and a blurred photo. 1 point each, as many as you like. No hint ever names anyone.',
    expert: 'One hint: a close collaborator’s role and one film they made together (−2). No hint ever names anyone.',
  };
  function knownStrip() {
    const films = knownFor(anchor);
    const wrap = el('div', 'cr-known-in');
    const top = el('p', 'cr-hc-top');
    top.append(el('span', 'lab cr-hc-n', level.posters === 'free' ? 'Known for' : 'Hint 1 · Known for'));
    if (level.posters === 'free') top.append(el('span', 'cr-chip', 'Free on Easy'));
    const row = el('ol', 'cr-known-row');
    row.setAttribute('aria-label', first + '’s best-known films');
    films.forEach((f) => {
      const li = el('li', 'cr-kf');
      const t = el('span', 'cr-kf-t', f.title);
      li.append(poster(f.poster, 'cr-poster cr-kf-p'), t, el('span', 'cr-kf-y', String(f.year)));
      row.append(li);
    });
    wrap.append(top, row);
    return wrap;
  }
  function hintCard(h, i, found) {
    const n = i + 1;
    const c = el('div', 'cr-hcard' + (found ? ' cr-found' : '') + ' cr-h-' + h.type);
    const t = el('div', 'cr-hc-t');
    const top = el('p', 'cr-hc-top');
    top.append(el('span', 'lab cr-hc-n', 'Hint ' + n));
    if (found) top.append(el('span', 'cr-chip', 'Found'));
    if (h.type === 'film') {
      const role = ROLE_NOUN[h.role] || 'collaborator';
      t.append(top, el('p', 'cr-hc-role', capital(role)));
      const film = el('p', 'cr-hc-film');
      film.append(el('span', 'cr-rc-title', h.film.title), ', ' + h.film.year);
      t.append(film, el('p', 'cr-hc-clue', 'One of ' + poss + ' closest collaborators ' + (HINT_VERB[h.role] || 'worked on') + ' this film.'));
      c.append(poster(h.film.poster), t);
    } else {
      const prev = hints.slice(0, i).reverse().find((x) => x.target === h.target && x.type === 'film');
      t.append(top, el('p', 'cr-hc-role', 'Initials'), el('p', 'cr-hc-ini', h.initials));
      t.append(el('p', 'cr-hc-clue', prev ? 'The ' + (ROLE_NOUN[prev.role] || 'collaborator') + ' from ' + prev.film.title + '.' : 'Another of ' + poss + ' closest collaborators.'));
      const sil = el('span', 'cr-sil');
      if (h.photo && !found) {
        const im = el('img');
        im.src = img(h.photo, 'w92');
        im.alt = '';
        sil.append(im);
      } else if (h.photo) sil.append(face(who(h.target).name, h.photo, 'cr-face', 'w92'));
      c.append(sil, t);
    }
    return c;
  }
  function renderHints() {
    const next = hintNext();
    const used = hints.length;
    const left = level.hintMax === Infinity ? null : level.hintMax - used;
    const cost = next ? ptsText(next.cost) : '';
    const label = !next ? (left === 0 ? 'No hints left' : 'No more hints') : left == null ? 'Hint · ' + cost : 'Hint · ' + left + ' left · ' + cost;
    hintBtn.textContent = label;
    hintBtnM.textContent = !next ? label : left == null ? 'Hint · ' + cost.replace(' pts', '').replace(' pt', '') : 'Hint · ' + left + ' left · ' + cost.replace(' pts', '').replace(' pt', '');
    hintBtn.setAttribute('aria-label', next ? 'Use a hint (' + (next.cost ? 'costs ' + plural(next.cost, 'point') : 'free') + (left == null ? '' : ', ' + left + ' left') + ')' : label);
    hintBtnM.setAttribute('aria-label', hintBtn.getAttribute('aria-label'));
    [hintBtn, hintBtnM].forEach((b) => (b.disabled = !next || play.classList.contains('cr-done')));
    hintNote.textContent = HINT_STEPS[level.id];
    hintCell.classList.toggle('cr-has-hints', used > 0);
    knownEl.replaceChildren(...(posterHint() && level.posters !== 'never' ? [knownStrip()] : []));
    const found = foundHints(hints, picks);
    hintList.replaceChildren(...hints.map((h, i) => (h.type === 'posters' ? null : hintCard(h, i, found[i]))).filter(Boolean));
  }
  const useHint = () => {
    const h = hintNext();
    if (!h) return;
    hints.push(h);
    renderLevels();
    renderHints();
    renderLive();
    save();
    const said = h.type === 'posters' ? 'Hint ' + hints.length + ': ' + poss + ' best-known films.'
      : h.type === 'film' ? 'Hint ' + hints.length + ': a ' + ROLE_NOUN[h.role] + ' from ' + h.film.title + ', ' + h.film.year + '.'
      : 'Hint ' + hints.length + ': initials ' + h.initials;
    sb.say(said + (h.cost ? ' −' + plural(h.cost, 'point') + '.' : ''));
    const c = h.type === 'posters' ? knownEl : hintList.lastChild;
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
    const mine = scoreCrew({ slots, picks: fullPicks(picks), collab, topActors, hintPoints: hintPoints(hints), shared: both });
    const theirs = scoreCrew({ slots, picks: bench, collab, topActors, shared: both });
    const pct = percentOf(mine.total, theirs.total);
    clearTimeout(armTimer);
    armed = null;
    play.classList.add('cr-done');
    chSay(true);
    levels.querySelectorAll('.cr-seg-b').forEach((b) => b.setAttribute('aria-disabled', String(b.dataset.v !== level.id)));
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
    panel.append(ch ? headToHeadBlock(mine, pct) : scoreHero(mine, theirs, pct), breakdownBlock(mine), resultsCrew(mine), shareBlock(mine, pct), challengeBlock(mine, pct));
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
    sec.append(el('p', 'lab cr-eyebrow', (mode === 'daily' ? 'Crew #' + number : 'Free play') + ' · ' + level.name), big, el('p', 'cr-vs', pct + '% of the strongest crew we found (' + theirs.total + ' pts)'));
    if (pct > 100) sec.classList.add('cr-beat');
    return sec;
  }
  /* a challenge's results: both scores and percents, who won, and each square side by side (the sender's names and
     points only: films together plus any deep cut, the same scoring as yours) */
  function headToHeadBlock(mine, pct) {
    const sec = el('div', 'cr-hero cr-h2h');
    const sender = scoreCrew({ slots, picks: theirPicks, collab, topActors });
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
    table.append(cap, thead, tbody);
    sec.append(el('p', 'lab cr-eyebrow', 'Challenge · ' + (number ? 'Daily #' + number + ' · ' : '') + level.name), el('p', 'cr-h2h-win', verdict), scores, table,
      el('p', 'cr-brow-note', 'Each square: films together with ' + first + ' (up to ' + WEIGHTS.baseCap + ') plus any deep cut. Totals also count crossovers, minus hints.'));
    if (h.winner === 'you') sec.classList.add('cr-beat');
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
    const text = shareText({ number: mode === 'daily' ? number : null, total: res.total, percent: pct, result: res, hints: hints.length, swaps: swapsUsed, level, url: mode === 'daily' ? SHARE_URL : SHARE_URL + playHash(anchor.id, level.id).slice('#/crew'.length) });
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
    /* the same kind of anchor (the daily's actors, or directors after a director), the same level */
    again.onclick = () => {
      const a = playAgainAnchor(kind === 'director' ? data.directors || [] : data.daily, { daily: dailyAnchor(date, data.daily)?.id, played: playedToday(date) });
      if (mode === 'play') store.set(LEVEL, level.id);
      location.hash = a ? playHash(a.id, level.id) : '#/crew/play';
    };
    const own = el('a', 'mc-link cr-own', 'pick your own anchor');
    own.href = '#/crew/play';
    const row = el('div', 'cr-share-row');
    row.append(share, again, done);
    const sub = el('p', 'cr-share-sub');
    sub.append(mode === 'daily' ? 'Play again deals a random actor in free play; your daily result stays saved. Or ' : 'Play again deals another random ' + kind + ' at ' + level.name + '. Or ', own, '.');
    sec.append(el('h2', 'lab cr-eyebrow', 'Share'), pre, row, sub);
    return sec;
  }

  /* Challenge a friend: a link with this anchor, level, score, percent and crew (and the date for a daily), sent
     with a line of text; no picks or squares in the text. */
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
    btn.onclick = async () => {
      const name = sanitizeName(input.value);
      input.value = name;
      store.set(NAME, name);
      const link = location.origin + location.pathname + '#/crew/challenge?' + challengeQuery({ a: anchor.id, l: level.id, s: res.total, p: pct, c: encodeCrew(slots, picks), n: name, d: day });
      const text = challengeText({ name, total: res.total, anchorName: first, link });
      out.textContent = text;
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
        said.textContent = 'Link copied';
      } catch {
        const r = document.createRange();
        r.selectNodeContents(out);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
        said.textContent = 'Select and copy the text above';
      }
    };
    const field = el('div', 'cr-chal-row');
    field.append(input, btn, said);
    sec.append(el('h2', 'lab cr-eyebrow', 'Challenge a friend'), el('p', 'cr-share-sub cr-chal-sub', 'They get ' + first + ' at ' + level.name + ' and see your score; your crew stays hidden until they submit.'), lab, field, out);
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
