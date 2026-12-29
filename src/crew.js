/*
 * "Assemble the crew": the game's rules. Pure and DOM-free, tested in Node (test/crew.test.mjs). Network lives in
 * src/crewData.js, the page in src/crewPage.js.
 *
 * Eight squares around a live score card (the logo mark's 3x3; the anchor sits beside the board). The player searches
 * for anyone; a pick is placed by the role they have on the anchor's films (placePick) and locks at once (no removal,
 * no swaps). Four core squares must be filled to submit; the rest are optional. One submission. Scoring:
 *   1. films together: projects shared with the anchor, capped at WEIGHTS.baseCap (shown live on each square);
 *   2. crossovers: per pair of picks, +1 per film they made together without the anchor, up to WEIGHTS.linkCap;
 *   3. deep cut: +WEIGHTS.deepCut for an actor outside the benchmark's top WEIGHTS.deepCutTop actors who still
 *      shares WEIGHTS.deepCutMin+ projects with the anchor;
 *   4. hints and misses: each hint's cost and each miss (a pick who never worked with the anchor in a board role)
 *      taken off the total (LEVELS; misses at most MISS_CAP in all; never below 0);
 *   5. benchmark: the anchor's closest well-known collaborators, one per square, scored by the same rules ("the
 *      strongest crew we found").
 */
import { isCountedCast } from './pairings.js';
export { CONNECTION_LABELS, connectionLabel } from './crewCopy.js';

/* Starting values; see the tuning notes in CLAUDE.md ("Crew game"). */
export const WEIGHTS = { baseCap: 10, linkCap: 3, deepCut: 2, deepCutTop: 5, deepCutMin: 2, wellScored: 3 };
/* The daily quality gate: the benchmark must reach this, so "the people he keeps coming back to" is true. */
export const DAILY_MIN_BENCH = 40;
/* A daily anchor whose benchmark is under this is flagged "thin" in the build report (still eligible). */
export const THIN_BENCH = 45;
/* The daily anchor is a household-name actor: a well-known score (WELL_KNOWN, the Actor role) of TIER1 or more. */
export const TIER1 = 0.9;
export const isTier1 = (score) => score >= TIER1;
/* Ranking for hints and deep cuts counts at most this many films per TMDB collection, so a franchise co-star doesn't
   outrank a long-time collaborator there; points still count every film. */
export const RANK_PER_COLLECTION = 2;
/* The benchmark ranks by real shared films, but takes at most this many people whose shared films mostly (more than
   half) come from one collection: Ving Rhames and Simon Pegg can both join Cruise's strongest crew, a third Mission:
   Impossible regular can't. */
export const BENCH_PER_COLLECTION = 2;
/* Misses: the total taken off for misses never goes past this. */
export const MISS_CAP = 6;

/*
 * Difficulty levels (free play; the daily is always Standard). No level has swaps: picks lock.
 *   hintMax: hints a game may use; hintCost: the nth hint's cost (the last value repeats);
 *   hintOrder: which film a hint shows first ('famous': most votes first, for casual film watchers; 'obscure': least
 *   known first, so a hint is a real clue); miss: points per miss; posters: the anchor's Known for strip, free, on
 *   the anchor card. Scores compare only within a level.
 */
export const LEVELS = {
  easy: { id: 'easy', name: 'Easy', hintMax: Infinity, hintCost: [1], hintOrder: 'famous', miss: 0, posters: true },
  standard: { id: 'standard', name: 'Standard', hintMax: 3, hintCost: [1, 2, 3], hintOrder: 'obscure', miss: 1, posters: false },
  expert: { id: 'expert', name: 'Expert', hintMax: 1, hintCost: [1], hintOrder: 'obscure', miss: 2, posters: false },
};
/* the cost of hint number i (0-based) on a level */
export const hintCostAt = (L, i) => L.hintCost[Math.min(i, L.hintCost.length - 1)];
/* what n misses cost on a level, capped */
export const missPoints = (n, L = LEVELS.standard) => Math.min(MISS_CAP, n * L.miss);
/* A miss: a pick with no qualifying shared project (never credited with the anchor, or only off the board).
   Duplicates, the anchor and full squares aren't misses. */
export const isMiss = (res) => res.error === 'none' || res.error === 'otherRole';
export const levelOf = (id) => LEVELS[id] || LEVELS.standard;
export const KNOWN_FOR = 5; // posters in the "Known for" strip
export const SHARE_URL = 'https://usualsuspects-film.vercel.app/#/play/daily';

/*
 * The game's hash routes (Dec 2026): #/play → #/play/daily; #/play/daily; #/play/freeplay (the picker), a game is
 * #/play/freeplay?a=<id>&l=<level>; #/play/challenge?… (parseChallenge). The old #/crew routes redirect forever, query
 * kept: #/crew → #/play/daily, #/crew/play → #/play/freeplay, #/crew/play/<id>?l=x → #/play/freeplay?a=<id>&l=x,
 * #/crew/challenge?… → #/play/challenge?…. Returns { redirect: hash } (use location.replace), { mode: 'daily' | 'play'
 * | 'challenge', id, params } or null (not a game route). Internal mode names and storage keys are unchanged.
 */
export const PLAY_ROUTES = { daily: '#/play/daily', play: '#/play/freeplay', challenge: '#/play/challenge' };
export function gameRoute(hash) {
  const m = /^#\/(play|crew)(?:\/([^?]*?))?\/?(?:\?(.*))?$/.exec(hash || '');
  if (!m) return null;
  const [, root, rest = '', query = ''] = m;
  const q = query ? '?' + query : '';
  if (root === 'crew') {
    const old = /^(?:(play|challenge)(?:\/(\d+))?|(\d+))?$/.exec(rest);
    if (!old) return null;
    if (old[1] === 'play' && old[2]) {
      const params = new URLSearchParams(query);
      params.delete('a');
      const tail = params.toString();
      return { redirect: PLAY_ROUTES.play + '?a=' + old[2] + (tail ? '&' + tail : '') };
    }
    return { redirect: PLAY_ROUTES[old[1] || 'daily'] + q };
  }
  if (rest === '') return { redirect: PLAY_ROUTES.daily + q };
  const mode = { daily: 'daily', freeplay: 'play', challenge: 'challenge' }[rest];
  if (!mode) return null;
  const params = new URLSearchParams(query);
  const id = mode === 'play' && /^\d+$/.test(params.get('a') || '') ? params.get('a') : null;
  return { mode, id, params };
}
/* a free-play game's hash: #/play/freeplay?a=<id>, plus &l=<level> unless Standard */
export const playHash = (id, level) => PLAY_ROUTES.play + '?a=' + id + (level && level !== 'standard' ? '&l=' + level : '');

/* Crew roles a Flex square takes, in tie-break order. */
export const FLEX_ROLES = ['Composer', 'Cinematographer', 'Editor', 'Writer', 'Producer'];
/* Slot kinds. accepts: the credits that place a pick there; group: the benchmark list it draws from. */
export const SLOT_KINDS = {
  actor: { accepts: ['Actor'], group: 'Actor', label: 'Actor', deepCut: true },
  extra: { accepts: ['Actor'], group: 'Actor', label: 'Extra actor', deepCut: true },
  costar: { accepts: ['Actor'], group: 'Actor', label: 'Co-star', deepCut: true },
  extraCostar: { accepts: ['Actor'], group: 'Actor', label: 'Extra co-star', deepCut: true },
  director: { accepts: ['Director'], group: 'Director', label: 'Director', deepCut: false },
  flex: { accepts: FLEX_ROLES, group: 'Flex', label: 'Flex crew', deepCut: false },
};

/*
 * Modes: [board position 0-8 (row-major; 4 is the score card), kind, core], in fill order: a pick goes to the first
 * empty square that accepts its role, in this order. Core squares must be filled to submit.
 * Director anchor: actors top, right, bottom, left (core), top-left, top-right (extra); Flex crew bottom-left and
 * bottom-right. Actor anchor (free play): co-stars in the same order, the director bottom-left, one Flex bottom-right.
 */
export const MODES = {
  standard: {
    name: 'Standard',
    director: [[1, 'actor', 1], [5, 'actor', 1], [7, 'actor', 1], [3, 'actor', 1], [0, 'extra', 0], [2, 'extra', 0], [6, 'flex', 0], [8, 'flex', 0]],
    actor: [[1, 'costar', 1], [5, 'costar', 1], [7, 'costar', 1], [3, 'costar', 1], [0, 'extraCostar', 0], [2, 'extraCostar', 0], [6, 'director', 0], [8, 'flex', 0]],
  },
};
/* The anchor kind for a TMDB known_for_department; null: not playable as an anchor. */
export const anchorKind = (dept) => (dept === 'Directing' ? 'director' : dept === 'Acting' ? 'actor' : null);
export const slotsFor = (kind, mode = 'standard') => MODES[mode][kind].map(([pos, k, core]) => ({ pos, kind: k, core: !!core, ...SLOT_KINDS[k] }));
/* The roles a board takes, in tie-break order. */
export const boardRoles = (slots) => [...new Set(slots.flatMap((s) => s.accepts))];

/*
 * The anchor's collaborators. anchor.films: [{ id, title, year, poster, votes, people: Map(pid -> Set of roles) }],
 * the anchor's counted films. Roles are the counted ones (Actor, Director, Writer, Composer, Cinematographer, Editor),
 * 'Producer' (a "Producer" credit; it counts only so a producer can fill a Flex square), and the markers 'Top10'
 * (billed in the top 10) and 'Score' (an "Original Music Composer" or "Composer" credit).
 * Returns Map pid -> { projects, roles: Map(role -> films), films: [film ids] }.
 */
export function collaborators(anchor) {
  const out = new Map();
  const units = new Map(); // pid -> role -> unit (collection, or the film) -> films
  anchor.films.forEach((f) => {
    const unit = f.collection ? 'c' + f.collection : 'f' + f.id;
    f.people.forEach((roles, pid) => {
      if (pid === anchor.id) return;
      let c = out.get(pid);
      if (!c) {
        out.set(pid, (c = { projects: 0, roles: new Map(), films: [], rank: new Map() }));
        units.set(pid, new Map());
      }
      c.projects++;
      c.films.push(f.id);
      const u = units.get(pid);
      [...roles, '*'].forEach((r) => {
        if (r !== '*') c.roles.set(r, (c.roles.get(r) || 0) + 1);
        if (!u.has(r)) u.set(r, new Map());
        u.get(r).set(unit, (u.get(r).get(unit) || 0) + 1);
      });
    });
  });
  /* rank: films per role counting at most RANK_PER_COLLECTION per collection ('*': any role) */
  units.forEach((byRole, pid) => byRole.forEach((m, r) => out.get(pid).rank.set(r, [...m.values()].reduce((s, n) => s + Math.min(RANK_PER_COLLECTION, n), 0))));
  return out;
}

/* People credited in `role` on films shared with the anchor, best first: films together in that role, then all
   projects together, then name, each counting at most RANK_PER_COLLECTION films per collection (inRole, projects);
   min: the fewest (real) films in that role. */
export function rankRole(collab, role, names = new Map(), min = 1) {
  const rk = (c, r) => (c.rank ? c.rank.get(r) || 0 : r === '*' ? c.projects : c.roles.get(r) || 0);
  return [...collab]
    .filter(([, c]) => (c.roles.get(role) || 0) >= min)
    .map(([id, c]) => ({ id, name: names.get(id) || '', inRole: rk(c, role), projects: rk(c, '*') }))
    .sort((a, b) => b.inRole - a.inRole || b.projects - a.projects || a.name.localeCompare(b.name));
}

/*
 * Benchmark candidates for a role, best first, before the well-known filter: 2+ films together in that role; actors
 * also billed in the top 10 on at least one of them; composers by score credits only ("Original Music Composer" /
 * "Composer", not "Music", which TMDB also gives to song supervisors and director-composers).
 */
export function candidates(collab, role, names = new Map()) {
  const key = role === 'Composer' ? 'Score' : role;
  const list = rankRole(collab, key, names, 2);
  return role === 'Actor' ? list.filter((p) => (collab.get(p.id).roles.get('Top10') || 0) > 0) : list;
}

/* ---------- well-known people ---------- */
/*
 * Only recognizable people go into the benchmark, the daily anchor pool and hint clues (players may still pick
 * anyone). Two signals, each a percentile within the person's role (actors, directors and each crew role are
 * compared with their own kind, because crew are far less "popular" on TMDB than actors):
 *   pop: TMDB person popularity;
 *   kv ("known-for votes"): the summed votes of their 3 most-voted films with a leading credit (billed in the top 4
 *       for actors; the job itself for crew), each divided by the median votes of credits from its decade, so a
 *       1950s classic counts like a modern hit.
 * score = popWeight x pop percentile + (1 - popWeight) x kv percentile, in 0-1; well-known = score >= threshold[role].
 * The percentiles are against everyone with 2+ films in that role with a listed director or reference actor
 * (scripts/build-crew.mjs writes them to crewData.json as 101 quantiles per role). Thresholds were set from that
 * data (Dec 2026); see CLAUDE.md for what they keep.
 */
export const WELL_KNOWN = {
  popWeight: 0.5,
  leadOrder: 3, // cast order 0-3: billed in the top 4
  films: 3,
  threshold: { Actor: 0.6, Director: 0.5, Composer: 0.5, Cinematographer: 0.5, Editor: 0.5, Writer: 0.5, Producer: 0.5 },
};
const LEAD_JOBS = {
  Director: ['Director'], Composer: ['Original Music Composer', 'Composer'], Cinematographer: ['Director of Photography'],
  Editor: ['Editor'], Writer: ['Screenplay', 'Writer'], Producer: ['Producer'],
};

/* Known-for votes from a person's /movie_credits (see WELL_KNOWN). decades: { 1950: median votes, … }. */
export function knownForVotes(mc, role, decades, today = '9999') {
  const ok = (x) => x.release_date && x.release_date <= today && (x.vote_count || 0) >= 50 && !(x.genre_ids || []).includes(99);
  const list = role === 'Actor'
    ? (mc.cast || []).filter((x) => ok(x) && isCountedCast(x) && (x.order ?? 99) <= WELL_KNOWN.leadOrder)
    : (mc.crew || []).filter((x) => ok(x) && LEAD_JOBS[role].includes(x.job));
  const fallback = Object.values(decades).pop() || 100;
  const seen = new Set();
  const vals = [];
  list.forEach((x) => {
    if (seen.has(x.id)) return;
    seen.add(x.id);
    vals.push(x.vote_count / (decades[Math.floor(+x.release_date.slice(0, 4) / 10) * 10] || fallback));
  });
  return vals.sort((a, b) => b - a).slice(0, WELL_KNOWN.films).reduce((s, v) => s + v, 0);
}
/* Share of a sorted quantile list strictly below x (0-1). */
export const below = (q, x) => (q.length ? q.filter((v) => v < x).length / q.length : 0);
/* Quantiles 0..100 of a list of numbers (the build script stores these). */
export function quantiles(list) {
  const s = [...list].sort((a, b) => a - b);
  return Array.from({ length: 101 }, (_, i) => +(s.length ? s[Math.min(s.length - 1, Math.floor((i / 100) * s.length))] : 0).toFixed(3));
}
/* ref: crewData.json's wellKnown ({ decades, roles: { Actor: { pop, kv }, … } }). */
export function wellKnownScore({ pop, kv }, role, ref, W = WELL_KNOWN) {
  const r = ref.roles[role];
  if (!r) return 0;
  return W.popWeight * below(r.pop, pop) + (1 - W.popWeight) * below(r.kv, kv);
}
export const isWellKnown = (score, role, W = WELL_KNOWN) => score >= W.threshold[role];

/* ---------- search results: no connection info ---------- */
/* The line under a search result: the department and known-for titles, leaving out any film the anchor was part of,
   so the search never says who worked with the anchor. r: data.js search() row; anchorFilms: anchor.allFilmIds. */
const DEPT_NOUN = { Acting: 'Actor', Directing: 'Director', Writing: 'Writer', Sound: 'Music', Camera: 'Camera', Editing: 'Editor', Production: 'Producer', Art: 'Art', 'Costume & Make-Up': 'Costume', Crew: 'Crew', Lighting: 'Lighting', 'Visual Effects': 'Visual effects' };
export function resultMeta(r, anchorFilms = new Set()) {
  const known = (r.knownFor || []).filter((k) => !(k.media !== 'tv' && anchorFilms.has(k.id))).map((k) => k.title)[0];
  return [DEPT_NOUN[r.dept] || r.dept, known].filter(Boolean).join(' · ');
}

/* ---------- placing a pick ---------- */
const JOB_NOUNS = {
  Screenplay: 'writer', Writer: 'writer', Story: 'writer', Teleplay: 'writer',
  Novel: 'source author', Author: 'source author', Characters: 'source author', 'Original Story': 'source author',
  'Production Design': 'production designer', 'Art Direction': 'art director', 'Costume Design': 'costume designer',
  'Set Decoration': 'set decorator', 'Sound Designer': 'sound designer', 'Casting Director': 'casting director',
  Producer: 'producer',
  Editor: 'editor', Director: 'director', Casting: 'casting director', 'Director of Photography': 'cinematographer',
  'Original Music Composer': 'composer', Music: 'composer', Composer: 'composer',
};
const NOUN_ORDER = ['director', 'writer', 'editor', 'producer'];
/* Someone's main job on the anchor's films (jobs: Map(job -> films)), as a noun: 'casting director', … */
export function mainJob(jobs) {
  const by = new Map();
  (jobs || new Map()).forEach((n, job) => {
    if (job === 'Actor') return;
    const noun = JOB_NOUNS[job] || job.toLowerCase();
    by.set(noun, (by.get(noun) || 0) + n);
  });
  const rank = (x) => (NOUN_ORDER.includes(x) ? NOUN_ORDER.indexOf(x) : 99);
  return [...by].sort((a, b) => b[1] - a[1] || rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))[0]?.[0] || null;
}

/* The role a placed person holds in their square: the accepted role they have the most films in (secondary roles
   only if nothing else fits, as in roleFor). */
export function placedRole(slot, collab, pid) {
  const c = collab.get(pid);
  if (!c) return slot.accepts[0];
  const has = slot.accepts.filter((r) => (c.roles.get(r) || 0) > 0);
  const primary = has.filter((r) => !SECONDARY_ROLES.includes(r));
  return [...(primary.length ? primary : has.length ? has : slot.accepts)].sort((a, b) => (c.roles.get(b) || 0) - (c.roles.get(a) || 0) || slot.accepts.indexOf(a) - slot.accepts.indexOf(b))[0];
}

/* Writer and producer credits usually ride along with directing: they place someone only when they have no other
   board role (Adam McKay on Will Ferrell's films is the director, not a producer). */
export const SECONDARY_ROLES = ['Writer', 'Producer'];
/*
 * The board role a person fills: among their board roles (secondary ones only if there is nothing else), the one
 * with the most films with the anchor; on a tie, one with a free square (free(role) says), then a crew role before
 * acting (a director who cameos in his own films is the director), then board order. null: no board role.
 */
export function roleFor(slots, c, free = () => true) {
  if (!c) return null;
  const roles = boardRoles(slots);
  const all = roles.filter((r) => (c.roles.get(r) || 0) > 0);
  const primary = all.filter((r) => !SECONDARY_ROLES.includes(r));
  const fits = primary.length ? primary : all;
  const order = (r) => (r === 'Actor' ? 99 : roles.indexOf(r));
  return [...fits].sort((a, b) => c.roles.get(b) - c.roles.get(a) || !!free(b) - !!free(a) || order(a) - order(b))[0] || null;
}
/*
 * Where a pick goes. picks: { [pos]: pid }; jobs: the person's every credit on the anchor's films (anchor.jobs),
 * for the "works on X's films as a casting director" message. The role is roleFor's.
 * Returns { pos, role } or { error: 'anchor' | 'duplicate' | 'none' | 'otherRole' | 'full', role, group, job }.
 */
export function placePick({ slots, picks, pid, anchorId, collab, jobs = null }) {
  if (pid === anchorId) return { error: 'anchor' };
  if (Object.values(picks).includes(pid)) return { error: 'duplicate' };
  const c = collab.get(pid);
  const free = (r) => slots.find((s) => s.accepts.includes(r) && picks[s.pos] == null);
  const role = roleFor(slots, c, free);
  if (!role) {
    const job = mainJob(jobs);
    return job ? { error: 'otherRole', job } : { error: 'none' };
  }
  const s = free(role);
  return s ? { pos: s.pos, role } : { error: 'full', role, group: slots.find((x) => x.accepts.includes(role)).group };
}


const article = (noun) => (/^[aeiou]/i.test(noun) ? 'an ' : 'a ') + noun;
/* The player-facing line for a placePick error. kind: the anchor kind ('director' | 'actor'); missCost: what this
   miss cost (0 adds nothing; past the cap it says so). */
export function pickMessage(res, { name, anchorName, kind, missCost = 0, capped = false }) {
  const cost = isMiss(res) ? (missCost ? ' −' + missCost + '.' : capped ? ' (Misses are capped: no more points off.)' : '') : '';
  const crew = kind === 'actor'
    ? 'co-stars, a director and crew (composer, cinematographer, editor, writer or producer)'
    : 'actors and crew (composer, cinematographer, editor, writer or producer)';
  switch (res.error) {
    case 'anchor': return 'That’s ' + anchorName + '. Pick the people around them.';
    case 'duplicate': return name + ' is already in your crew.';
    case 'none': return name + ' isn’t part of ' + anchorName + '’s crew. Try someone else.' + cost;
    case 'otherRole': return name + ' works on ' + anchorName + '’s films as ' + article(res.job) + ', but this crew is ' + crew + '. Try someone else.' + cost;
    case 'full': {
      const what = res.group === 'Actor' ? (kind === 'actor' ? 'co-star' : 'actor') + ' squares are'
        : res.group === 'Director' ? 'director square is' : 'Flex crew ' + (kind === 'actor' ? 'square is' : 'squares are');
      return 'Your ' + what + ' full, so ' + name + ' can’t join. Picks are locked in. No points off.';
    }
    default: return '';
  }
}

/* ---------- scoring ---------- */
/* The points a pick shows the moment it is placed: films with the anchor, capped. */
export const livePoints = (collab, pid, W = WEIGHTS) => Math.min(W.baseCap, (collab.get(pid) || { projects: 0 }).projects);

/*
 * Score a crew. slots: slotsFor(...); picks: { [pos]: pid | null }; collab: collaborators(anchor);
 * topActors: the well-known actors in rank order (the first WEIGHTS.deepCutTop are "the top"); hintPoints: what
 * the hints used cost (hintPoints()); missPoints: what the misses cost (missPoints());
 * shared(a, b): the films a and b made together without the anchor (already filtered: counted, not shorts), best
 * first. Returns { slots: [{ pos, kind, pid, films, base, deepCut, crossover, points }],
 * crossovers: [{ a, b, points, films }], gross, hintCost, missCost, total }.
 */
export function scoreCrew({ slots, picks, collab, topActors = [], hintPoints = 0, missPoints = 0, shared = () => [] }, W = WEIGHTS) {
  const top = topActors.slice(0, W.deepCutTop);
  const rows = slots.map((s) => {
    const pid = picks[s.pos] ?? null;
    const row = { pos: s.pos, kind: s.kind, pid, films: 0, base: 0, deepCut: 0, crossover: false, points: 0 };
    if (pid === null) return row;
    row.films = (collab.get(pid) || { projects: 0 }).projects;
    row.base = Math.min(W.baseCap, row.films);
    if (s.deepCut && !top.includes(pid) && row.films >= W.deepCutMin) row.deepCut = W.deepCut;
    return row;
  });
  const live = rows.filter((r) => r.pid !== null);
  const crossovers = [];
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const films = shared(live[i].pid, live[j].pid) || [];
      const points = Math.min(W.linkCap, films.length);
      if (!points) continue;
      crossovers.push({ a: live[i].pid, b: live[j].pid, points, films: films.slice(0, W.linkCap) });
      live[i].crossover = live[j].crossover = true;
    }
  }
  rows.forEach((r) => (r.points = r.base + r.deepCut));
  const gross = rows.reduce((s, r) => s + r.points, 0) + crossovers.reduce((s, l) => s + l.points, 0);
  const hintCost = hintPoints;
  const missCost = missPoints;
  return { slots: rows, crossovers, gross, hintCost, missCost, total: Math.max(0, gross - hintCost - missCost) };
}

/* The live total while playing: films together and crossovers, less hints and misses. Deep cuts depend on the hidden
   benchmark, so they are added only at results. */
export const liveTotal = (res) => Math.max(0, res.slots.reduce((s, r) => s + r.base, 0) + res.crossovers.reduce((s, l) => s + l.points, 0) - res.hintCost - (res.missCost || 0));

/* The results breakdown, in plain words. */
export function breakdown(res) {
  const sum = (k) => res.slots.reduce((s, r) => s + r[k], 0);
  const sign = (n) => (n < 0 ? '−' + -n : n > 0 ? '+' + n : '0');
  return [
    { key: 'films', label: 'Films together', value: sum('base') },
    { key: 'crossovers', label: 'Crossovers', value: res.crossovers.reduce((s, l) => s + l.points, 0) },
    { key: 'deep', label: 'Deep cuts', value: sum('deepCut') },
    { key: 'hints', label: 'Hints', value: -res.hintCost },
    { key: 'misses', label: 'Misses', value: -(res.missCost || 0) },
  ].map((r) => ({ ...r, text: r.label + ' ' + sign(r.value) }));
}

/* Connectors for the board: one per crossover, between the two squares. */
export function connectorsFor(res) {
  const pos = new Map(res.slots.filter((r) => r.pid != null).map((r) => [r.pid, r.pos]));
  return res.crossovers.map((l) => ({ from: pos.get(l.a), to: pos.get(l.b), points: l.points, films: l.films, a: l.a, b: l.b }));
}

/* How many well-known people to find per group for a board: one per square, plus one spare (someone whose best role is
   another square, like a director with acting credits, is skipped). The page and the build use the same numbers. */
export function benchNeed(slots) {
  const need = {};
  slots.forEach((s) => (need[s.group] = (need[s.group] || 1) + 1));
  return need;
}
/* The board role a person would be placed in on an empty board (placePick's roleFor). */
export const bestRole = (slots, collab, pid) => roleFor(slots, collab.get(pid));
/*
 * The collection most of someone's films with the anchor come from (more than half of them), or null: "a franchise
 * regular". anchor.films carry `collection`; collab: collaborators(anchor).
 */
export function franchiseOf(anchor, collab) {
  const coll = new Map(anchor.films.map((f) => [f.id, f.collection || null]));
  const memo = new Map();
  return (pid) => {
    if (memo.has(pid)) return memo.get(pid);
    const films = collab.get(pid)?.films || [];
    const n = new Map();
    films.forEach((id) => coll.get(id) && n.set(coll.get(id), (n.get(coll.get(id)) || 0) + 1));
    const top = [...n].sort((a, b) => b[1] - a[1])[0];
    const out = top && top[1] * 2 > films.length ? top[0] : null;
    memo.set(pid, out);
    return out;
  };
}
/* The benchmark crew: per square, the next well-known collaborator in its group (ranked: { Actor, Director, Flex:
   [ids] }, best first: real films together), no one twice, and at most BENCH_PER_COLLECTION franchise regulars per
   collection (franchise: franchiseOf(anchor, collab)). With collab, only someone a search would place there
   (bestRole): a director with a few acting credits fills the director square, not a co-star one. */
export function benchmarkPicks(slots, ranked, collab = null, franchise = () => null) {
  const used = new Set();
  const perColl = new Map();
  const picks = {};
  slots.forEach((s) => {
    const hit = (ranked[s.group] || []).find((id) => !used.has(id) && (!collab || s.accepts.includes(bestRole(slots, collab, id)))
      && (franchise(id) == null || (perColl.get(franchise(id)) || 0) < BENCH_PER_COLLECTION));
    picks[s.pos] = hit ?? null;
    if (hit != null) {
      used.add(hit);
      if (franchise(hit) != null) perColl.set(franchise(hit), (perColl.get(franchise(hit)) || 0) + 1);
    }
  });
  return picks;
}

export const percentOf = (score, bench) => (bench > 0 ? Math.round((score / bench) * 100) : 100);

/* ---------- hints ---------- */
/* The anchor's films with `pid` (in `role`, or any role), most-voted first. */
export const sharedFilms = (anchor, pid, role = null) =>
  anchor.films.filter((f) => (role ? f.people.get(pid)?.has(role) : f.people.has(pid))).sort((a, b) => (b.votes || 0) - (a.votes || 0) || a.year - b.year);
/* "Known for": the anchor's best-known films (most votes), one per collection (two Hunger Games posters say less
   than one), for the poster strip. */
export function knownFor(anchor, n = KNOWN_FOR) {
  const seen = new Set();
  return [...anchor.films].sort((a, b) => (b.votes || 0) - (a.votes || 0) || a.year - b.year)
    .filter((f) => !f.collection || (!seen.has(f.collection) && seen.add(f.collection)))
    .slice(0, n)
    .map((f) => ({ id: f.id, title: f.title, year: f.year, poster: f.poster || null }));
}
/*
 * The next hint for a level, or null: ONE of the anchor's films (poster, title, year), never a person, role,
 * initials or photo. The film is one the anchor made with at least 2 of the strongest crew who are still unplaced
 * (else 1), not shown before; Standard and Expert show the least known first (fewest votes), Easy the best known.
 * crew: the strongest crew's ids; picked: Set of placed ids. Returns { type: 'film', cost, film: { id, title, year,
 * poster } }.
 */
export function nextHint({ level = LEVELS.standard, anchor, crew, picked, hints = [] }) {
  if (hints.length >= level.hintMax) return null;
  const shown = new Set(hints.map((h) => h.film && h.film.id));
  const open = crew.filter((id) => id != null && !picked.has(id));
  const scored = anchor.films.filter((f) => !shown.has(f.id)).map((f) => ({ f, n: open.filter((id) => f.people.has(id)).length }));
  const pool = scored.some((x) => x.n >= 2) ? scored.filter((x) => x.n >= 2) : scored.filter((x) => x.n >= 1);
  const dir = level.hintOrder === 'famous' ? -1 : 1;
  const pick = pool.sort((a, b) => dir * ((a.f.votes || 0) - (b.f.votes || 0)) || a.f.year - b.f.year || a.f.id - b.f.id)[0];
  if (!pick) return null;
  const f = pick.f;
  return { type: 'film', cost: hintCostAt(level, hints.length), film: { id: f.id, title: f.title, year: f.year, poster: f.poster || null } };
}
/* What the hints used cost, in points. */
export const hintPoints = (hints) => hints.reduce((s, h) => s + (h.cost || 0), 0);

/* ---------- connection labels and the closest collaborator ---------- */
/* The anchor's closest collaborators: the most films together across all roles, among people who can fill a square
   on this board (ties share it). Returns { ids: Set, films }. */
export function closestOf(collab, slots) {
  let films = 0;
  let ids = new Set();
  collab.forEach((c, pid) => {
    if (!roleFor(slots, c)) return;
    if (c.projects > films) {
      films = c.projects;
      ids = new Set([pid]);
    } else if (c.projects === films) ids.add(pid);
  });
  return { ids: films ? ids : new Set(), films };
}

/* ---------- seeded randomness (same generator as the Featured rotation) ---------- */
export function seedOf(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
export function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffled(list, seed) {
  const rnd = mulberry32(seedOf(String(seed)));
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/* ---------- daily anchor ---------- */
export const CREW_EPOCH = '2026-12-15'; // Crew #1
const dayNumber = (key) => Math.round((Date.parse(key + 'T00:00:00Z') - Date.parse(CREW_EPOCH + 'T00:00:00Z')) / 864e5);
/* "Crew #n" for a date key (1 on the epoch day) */
export const crewNumber = (key) => dayNumber(key) + 1;
/*
 * Today's anchor from the eligible list (src/crewData.json, built by scripts/build-crew.mjs): the list is dealt in
 * seeded shuffles of its whole length, so no anchor repeats until all have been used, and a new deal never starts
 * with the anchor that ended the previous one. Same date, same anchor.
 */
export function dailyAnchor(key, eligible) {
  if (!eligible.length) return null;
  const n = Math.max(0, dayNumber(key));
  const L = eligible.length;
  const deal = (k) => {
    const d = shuffled(eligible.map((_, i) => i), 'crew-deal-' + k);
    if (k > 0 && L > 1) {
      const prev = shuffled(eligible.map((_, i) => i), 'crew-deal-' + (k - 1));
      if (d[0] === prev[L - 1]) [d[0], d[1]] = [d[1], d[0]];
    }
    return d;
  };
  return eligible[deal(Math.floor(n / L))[n % L]];
}
/* The daily quality gate: 6+ WELL-KNOWN co-star candidates (2+ films, billed in the top 10 on one), at least one
   well-known director with 2+ films together, and a benchmark crew worth DAILY_MIN_BENCH+ points. The build script
   adds: a Tier 1 actor (isTier1) with a photo. Director anchors (free play's random deal) skip the director rule. */
export const dailyEligible = (c, kind = 'actor') => c.actors >= 6 && (kind !== 'actor' || c.directors >= 1) && c.bench >= DAILY_MIN_BENCH;
/* "Play again": a random eligible anchor the player hasn't played today, never today's daily; null when none. */
export function playAgainAnchor(eligible, { daily, played = [] }, rnd = Math.random) {
  const skip = new Set([daily, ...played]);
  const left = eligible.filter((d) => !skip.has(d.id));
  return left.length ? left[Math.floor(rnd() * left.length)] : null;
}

/* ---------- share ---------- */
/* No names: the level, the 3x3 in squares only (amber center, purple = a pick that scored 3+, dark = under 3 or
   empty), then crossovers (points), misses and hints, then the link. */
export function shareText({ number, total, percent, result, hints = 0, misses = 0, level = LEVELS.standard, url = SHARE_URL, W = WEIGHTS }) {
  const by = new Map(result.slots.map((r) => [r.pos, r]));
  const cell = (pos) => (pos === 4 ? '🟧' : (by.get(pos)?.points || 0) >= W.wellScored ? '🟪' : '⬛');
  const grid = [0, 3, 6].map((row) => [0, 1, 2].map((c) => cell(row + c)).join('')).join('\n');
  const cross = result.crossovers.reduce((s, l) => s + l.points, 0);
  return [
    'Usual Suspects Crew ' + (number ? '#' + number : '(free play)') + ' · ' + level.name,
    total + ' pts · ' + percent + '%',
    grid,
    'Crossovers ' + cross + ' · Misses ' + misses + ' · Hints ' + hints,
    url,
  ].join('\n');
}

/* ---------- free play: who can anchor a crew (round 3c) ---------- */
/* The Popular chips on the free-play picker: Tier 1 actors from the daily list (ids from src/crewData.json; a test
   checks each is there). */
export const POPULAR = [31, 380, 287, 1204, 1245, 1532, 3, 1158, 1461, 2231, 6193, 1892];
/* Well-known collaborators who hold a board square: co-stars (actors whose best board role is Actor) and directors,
   from wellKnownRanked's lists. The build counts the daily gate the same way. */
export function gateCounts(slots, collab, ranked) {
  const n = (role) => (ranked[role] || []).filter((id) => bestRole(slots, collab, id) === role).length;
  return { actors: n('Actor'), directors: n('Director') };
}
/* Free play's gate: the collaborator half of the daily gate (6+ well-known actors; an actor anchor also needs a
   well-known director with 2+ films together). No Tier 1 and no minimum benchmark: those are for the daily. */
export const PLAY_MIN_ACTORS = 6;
export const playEligible = (c, kind) => c.films > 0 && c.actors >= PLAY_MIN_ACTORS && (kind !== 'actor' || c.directors >= 1);
/* Why someone can't anchor, in plain words. pron: { obj: 'him' }. */
export function ineligibleReason(c, kind, name, pron = { obj: 'them' }) {
  if (!kind) return name + ' is known for ' + String(c.dept || 'other work').toLowerCase() + ', and a crew is built around an actor or a director.';
  if (!c.films) return 'We found too few of ' + name + '’s films to build a crew.';
  const who = kind === 'actor' ? 'co-stars' : 'actors';
  if (c.actors < PLAY_MIN_ACTORS) return name + ' has ' + (c.actors ? 'only ' + c.actors : 'no') + ' well-known ' + who + ' with 2+ films together, and a crew needs ' + PLAY_MIN_ACTORS + '.';
  return 'No well-known director has made 2+ films with ' + pron.obj + ', and a crew needs one.';
}
/*
 * The closest eligible anchors to someone who can't anchor: the eligible people they made the most films with
 * (collab), then the Popular list. pool: [{ id, name }] (the daily's actors and the directors). skip: ids to leave out.
 */
export function suggestAnchors({ collab = new Map(), pool, skip = [], n = 3 }) {
  const no = new Set(skip);
  const byId = new Map(pool.map((p) => [p.id, p]));
  const close = pool.filter((p) => !no.has(p.id) && (collab.get(p.id)?.projects || 0) > 0)
    .sort((a, b) => collab.get(b.id).projects - collab.get(a.id).projects || a.name.localeCompare(b.name));
  const fill = POPULAR.map((id) => byId.get(id)).filter((p) => p && !no.has(p.id));
  return [...new Map([...close, ...fill].map((p) => [p.id, p])).values()].slice(0, n);
}

/* ---------- Challenge a friend (round 3c) ---------- */
/* The most a crew can score: every square at the cap plus a deep cut, every pair of picks at the crossover cap. */
export const MAX_SCORE = (() => {
  const squares = 8;
  return squares * (WEIGHTS.baseCap + WEIGHTS.deepCut) + ((squares * (squares - 1)) / 2) * WEIGHTS.linkCap;
})();
export const MAX_PERCENT = 999;
export const NAME_MAX = 12;
/* A first name from a link or a field: tags dropped whole, then letters (any script), marks, spaces, apostrophes, hyphens and periods,
   collapsed and trimmed, at most NAME_MAX characters. Anything else is dropped. */
export function sanitizeName(raw) {
  const s = String(raw ?? '').normalize('NFC').replace(/<[^>]*>/g, ' ').replace(/[^\p{L}\p{M} '’.-]/gu, '').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, NAME_MAX).join('').trim();
}
/* A crew in a link: one entry per square in fill order, base-36 person ids, empty for an empty square, joined by
   "." ("1ab..2c" = squares 1 and 3 filled). Trailing empties are dropped. */
export function encodeCrew(slots, picks) {
  const parts = slots.map((s) => (picks[s.pos] != null ? Number(picks[s.pos]).toString(36) : ''));
  while (parts.length && !parts[parts.length - 1]) parts.pop();
  return parts.join('.');
}
/* Back to { pos: pid } for every square, or null when the string is malformed (too many squares, not base 36,
   the same person twice). Whether each person really fits their square is checked against the anchor's films
   (crewFits). */
export function decodeCrew(str, slots) {
  if (str == null || str === '') return Object.fromEntries(slots.map((s) => [s.pos, null]));
  const parts = String(str).split('.');
  if (parts.length > slots.length || parts.some((p) => p && !/^[0-9a-z]{1,8}$/.test(p))) return null;
  const ids = parts.map((p) => (p ? parseInt(p, 36) : null));
  const real = ids.filter((x) => x != null);
  if (new Set(real).size !== real.length) return null;
  return Object.fromEntries(slots.map((s, i) => [s.pos, ids[i] ?? null]));
}
/* Every pick worked with the anchor in a role its square takes (the anchor never). */
export const crewFits = (slots, picks, collab, anchorId) =>
  slots.every((s) => picks[s.pos] == null || (picks[s.pos] !== anchorId && s.accepts.some((r) => collab.get(picks[s.pos])?.roles?.get(r) > 0)));
/* The link's query (no hash part): a anchor, l level, s score, p percent, c crew, h hint points, m miss points (3d;
   links made before 3d have neither), n name, d the daily's date key. */
export function challengeQuery({ a, l, s, p, c = '', h = null, m = null, n = '', d = null }) {
  const q = new URLSearchParams();
  q.set('a', String(a));
  q.set('l', l);
  q.set('s', String(s));
  q.set('p', String(p));
  if (c) q.set('c', c);
  if (h != null) q.set('h', String(h));
  if (m != null) q.set('m', String(m));
  const name = sanitizeName(n);
  if (name) q.set('n', name);
  if (d) q.set('d', d);
  return q.toString();
}
const intIn = (v, lo, hi) => (/^\d{1,4}$/.test(v ?? '') && +v >= lo && +v <= hi ? +v : null);
const validKey = (k) => /^\d{4}-\d{2}-\d{2}$/.test(k || '') && new Date(k + 'T00:00:00Z').toISOString().slice(0, 10) === k;
/*
 * Check a challenge link's parameters. today: the New York date key. Returns { ok: true, anchorId, level, score,
 * percent, crew (the raw c string), name, date } or { ok: false, why }. What can only be checked with data (the
 * anchor can anchor a crew, the date's anchor, the crew fits) is checked by the page.
 */
export function parseChallenge(query, today) {
  const q = query instanceof URLSearchParams ? query : new URLSearchParams(query || '');
  const bad = (why) => ({ ok: false, why });
  const anchorId = intIn(q.get('a'), 1, 99999999);
  if (anchorId == null) return bad('anchor');
  const level = q.get('l');
  if (!Object.hasOwn(LEVELS, level)) return bad('level');
  const score = intIn(q.get('s'), 0, MAX_SCORE);
  if (score == null) return bad('score');
  const percent = intIn(q.get('p'), 0, MAX_PERCENT);
  if (percent == null) return bad('percent');
  const date = q.get('d');
  if (date != null) {
    if (!validKey(date) || date < CREW_EPOCH || date > today) return bad('date');
    if (level !== 'standard') return bad('level');
  }
  const crew = q.get('c') ?? '';
  if (crew && !/^[0-9a-z.]{1,80}$/.test(crew)) return bad('crew');
  /* hints and misses: optional (older links); when present they must be sane */
  const opt = (k, hi) => (q.has(k) ? intIn(q.get(k), 0, hi) : undefined);
  const hints = opt('h', MAX_SCORE);
  const misses = opt('m', MISS_CAP);
  if (hints === null) return bad('hints');
  if (misses === null) return bad('misses');
  return { ok: true, anchorId, level, score, percent, crew, hints: hints ?? null, misses: misses ?? null, name: sanitizeName(q.get('n')), date: date || null };
}
/* The share text for a challenge: no picks, no squares. */
export const challengeText = ({ name, total, anchorName, link }) => (sanitizeName(name) || 'I') + ' scored ' + total + ' pts as ' + anchorName + '’s crew. Beat it? ' + link;
/*
 * The sender's side of the head-to-head, from what the link carries: squares (films together plus deep cuts,
 * recomputed from c) and crossovers (recomputed) always; hints and misses only if the link has them (3d+). Returns
 * { known: true, total } when every line is known (total: what they add up to; gap = the shared score minus that), or
 * { known: false, gap } (the part of the shared score the link can't explain: older links' hints and misses).
 */
export function reconcile({ squares, crossovers, hints = null, misses = null, shared }) {
  if (hints == null || misses == null) return { known: false, gap: shared - (squares + crossovers) };
  const total = Math.max(0, squares + crossovers - hints - misses);
  return { known: true, total, gap: shared - total };
}
/* Who won: { winner: 'you' | 'them' | 'tie', by } */
export const headToHead = (you, them) => ({ winner: you > them ? 'you' : you < them ? 'them' : 'tie', by: Math.abs(you - them) });
