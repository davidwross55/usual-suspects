/*
 * "Assemble the crew": the game's rules. Pure and DOM-free, tested in Node (test/crew.test.mjs). Network lives in
 * src/crewData.js, the page in src/crewPage.js.
 *
 * Eight squares around a live score card (the logo mark's 3x3; the anchor sits beside the board). The player searches
 * for anyone; a pick is placed by the role they have on the anchor's films (placePick). Four core squares must be
 * filled to submit; the rest are optional. Placing is free; removing a placed person uses one of WEIGHTS.swaps.
 * One submission. Scoring:
 *   1. films together: projects shared with the anchor, capped at WEIGHTS.baseCap (shown live on each square);
 *   2. crossovers: per pair of picks, +1 per film they made together without the anchor, up to WEIGHTS.linkCap;
 *   3. deep cut: +WEIGHTS.deepCut for an actor outside the benchmark's top WEIGHTS.deepCutTop actors who still
 *      shares WEIGHTS.deepCutMin+ projects with the anchor;
 *   4. hints: WEIGHTS.hintCost per hint used, taken off the total (never below 0);
 *   5. benchmark: the anchor's closest well-known collaborators, one per square, scored by the same rules ("the
 *      strongest crew we found").
 */
import { isCountedCast } from './pairings.js';

/* Starting values; see the tuning notes in CLAUDE.md ("Crew game"). */
export const WEIGHTS = { baseCap: 10, linkCap: 3, deepCut: 2, deepCutTop: 5, deepCutMin: 2, wellScored: 3, hintMax: 3, hintCost: 2, swaps: 3 };
/* The daily quality gate: the benchmark must reach this, so "the people he keeps coming back to" is true. */
export const DAILY_MIN_BENCH = 45;
export const SHARE_URL = 'https://usualsuspects-film.vercel.app/#/crew';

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
  anchor.films.forEach((f) => {
    f.people.forEach((roles, pid) => {
      if (pid === anchor.id) return;
      let c = out.get(pid);
      if (!c) out.set(pid, (c = { projects: 0, roles: new Map(), films: [] }));
      c.projects++;
      c.films.push(f.id);
      roles.forEach((r) => c.roles.set(r, (c.roles.get(r) || 0) + 1));
    });
  });
  return out;
}

/* People credited in `role` on films shared with the anchor, best first: films together in that role, then all
   projects together, then name. min: the fewest films in that role. */
export function rankRole(collab, role, names = new Map(), min = 1) {
  return [...collab]
    .filter(([, c]) => (c.roles.get(role) || 0) >= min)
    .map(([id, c]) => ({ id, name: names.get(id) || '', inRole: c.roles.get(role), projects: c.projects }))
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
export function resultMeta(r, anchorFilms = new Set()) {
  const known = (r.knownFor || []).filter((k) => !(k.media !== 'tv' && anchorFilms.has(k.id))).map((k) => k.title).slice(0, 2);
  return [r.dept, known.join(', ')].filter(Boolean).join(' · ');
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

/* The role a placed person holds in their square: the accepted role they have the most films in. */
export function placedRole(slot, collab, pid) {
  const c = collab.get(pid);
  if (!c) return slot.accepts[0];
  return [...slot.accepts].sort((a, b) => (c.roles.get(b) || 0) - (c.roles.get(a) || 0) || slot.accepts.indexOf(a) - slot.accepts.indexOf(b))[0];
}

/*
 * Where a pick goes. picks: { [pos]: pid }; jobs: the person's every credit on the anchor's films (anchor.jobs),
 * for the "works on X's films as a casting director" message.
 * A person who fits several board roles goes where they have the most films with the anchor; on a tie, to a role
 * with a free square, then the earlier role in boardRoles order.
 * Returns { pos, role } or { error: 'anchor' | 'duplicate' | 'none' | 'otherRole' | 'full', role, group, job }.
 */
export function placePick({ slots, picks, pid, anchorId, collab, jobs = null }) {
  if (pid === anchorId) return { error: 'anchor' };
  if (Object.values(picks).includes(pid)) return { error: 'duplicate' };
  const c = collab.get(pid);
  const roles = boardRoles(slots);
  const fits = c ? roles.filter((r) => (c.roles.get(r) || 0) > 0) : [];
  if (!fits.length) {
    const job = mainJob(jobs);
    return job ? { error: 'otherRole', job } : { error: 'none' };
  }
  const free = (r) => slots.find((s) => s.accepts.includes(r) && picks[s.pos] == null);
  const role = [...fits].sort((a, b) => c.roles.get(b) - c.roles.get(a) || !!free(b) - !!free(a) || roles.indexOf(a) - roles.indexOf(b))[0];
  const s = free(role);
  return s ? { pos: s.pos, role } : { error: 'full', role, group: slots.find((x) => x.accepts.includes(role)).group };
}

/* Removing a placed person uses a swap; with none left, nothing can be removed. Returns the new state or
   { error: 'noSwaps' | 'empty' }. */
export function removePick({ picks, swapsUsed = 0 }, pos, W = WEIGHTS) {
  if (picks[pos] == null) return { error: 'empty' };
  if (swapsUsed >= W.swaps) return { error: 'noSwaps' };
  const next = { ...picks };
  delete next[pos];
  return { picks: next, swapsUsed: swapsUsed + 1 };
}
export const swapsLeft = (swapsUsed, W = WEIGHTS) => Math.max(0, W.swaps - swapsUsed);

const article = (noun) => (/^[aeiou]/i.test(noun) ? 'an ' : 'a ') + noun;
/* The player-facing line for a placePick error. kind: the anchor kind ('director' | 'actor'); swaps: swaps left. */
export function pickMessage(res, { name, anchorName, kind, swaps = 1 }) {
  const crew = kind === 'actor'
    ? 'co-stars, a director and crew (composer, cinematographer, editor, writer or producer)'
    : 'actors and crew (composer, cinematographer, editor, writer or producer)';
  switch (res.error) {
    case 'anchor': return 'That’s ' + anchorName + '. Pick the people around them.';
    case 'duplicate': return name + ' is already in your crew.';
    case 'none': return name + ' isn’t part of ' + anchorName + '’s crew. Try someone else.';
    case 'otherRole': return name + ' works on ' + anchorName + '’s films as ' + article(res.job) + ', but this crew is ' + crew + '. Try someone else.';
    case 'full': {
      const what = res.group === 'Actor' ? (kind === 'actor' ? 'co-star' : 'actor') + ' squares are'
        : res.group === 'Director' ? 'director square is' : 'Flex crew ' + (kind === 'actor' ? 'square is' : 'squares are');
      return 'Your ' + what + ' full' + (swaps ? '. Remove someone to add ' + name + '.' : ', and you have no swaps left.');
    }
    default: return '';
  }
}

/* ---------- scoring ---------- */
/* The points a pick shows the moment it is placed: films with the anchor, capped. */
export const livePoints = (collab, pid, W = WEIGHTS) => Math.min(W.baseCap, (collab.get(pid) || { projects: 0 }).projects);

/*
 * Score a crew. slots: slotsFor(...); picks: { [pos]: pid | null }; collab: collaborators(anchor);
 * topActors: the benchmark's actors in rank order (the first WEIGHTS.deepCutTop are "the top"); hints: hints used;
 * shared(a, b): the films a and b made together without the anchor (already filtered: counted, not shorts), best
 * first. Returns { slots: [{ pos, kind, pid, films, base, deepCut, crossover, points }],
 * crossovers: [{ a, b, points, films }], gross, hintCost, total }.
 */
export function scoreCrew({ slots, picks, collab, topActors = [], hints = 0, shared = () => [] }, W = WEIGHTS) {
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
  const hintCost = hints * W.hintCost;
  return { slots: rows, crossovers, gross, hintCost, total: Math.max(0, gross - hintCost) };
}

/* The live total while playing: films together and crossovers, less hints. Deep cuts depend on the hidden benchmark,
   so they are added only at results. */
export const liveTotal = (res) => Math.max(0, res.slots.reduce((s, r) => s + r.base, 0) + res.crossovers.reduce((s, l) => s + l.points, 0) - res.hintCost);

/* The results breakdown, in plain words. */
export function breakdown(res) {
  const sum = (k) => res.slots.reduce((s, r) => s + r[k], 0);
  const sign = (n) => (n < 0 ? '−' + -n : '+' + n);
  return [
    { key: 'films', label: 'Films together', value: sum('base') },
    { key: 'crossovers', label: 'Crossovers', value: res.crossovers.reduce((s, l) => s + l.points, 0) },
    { key: 'deep', label: 'Deep cuts', value: sum('deepCut') },
    { key: 'hints', label: 'Hints', value: -res.hintCost },
  ].map((r) => ({ ...r, text: r.label + ' ' + sign(r.value) }));
}

/* Connectors for the board: one per crossover, between the two squares. */
export function connectorsFor(res) {
  const pos = new Map(res.slots.filter((r) => r.pid != null).map((r) => [r.pid, r.pos]));
  return res.crossovers.map((l) => ({ from: pos.get(l.a), to: pos.get(l.b), points: l.points, films: l.films, a: l.a, b: l.b }));
}

/* The benchmark crew: per square, the next well-known collaborator in its group (ranked: { Actor, Director, Flex:
   [ids] }, best first), no one twice. */
export function benchmarkPicks(slots, ranked) {
  const used = new Set();
  const picks = {};
  slots.forEach((s) => {
    const hit = (ranked[s.group] || []).find((id) => !used.has(id));
    picks[s.pos] = hit ?? null;
    if (hit != null) used.add(hit);
  });
  return picks;
}

export const percentOf = (score, bench) => (bench > 0 ? Math.round((score / bench) * 100) : 100);

/* ---------- hints ---------- */
/* The anchor's films with `pid` (in `role`, or any role), most-voted first. */
export const sharedFilms = (anchor, pid, role = null) =>
  anchor.films.filter((f) => (role ? f.people.get(pid)?.has(role) : f.people.has(pid))).sort((a, b) => (b.votes || 0) - (a.votes || 0) || a.year - b.year);
/*
 * The next hint, or null: aimed at the highest-ranked benchmark actor (targets, best first) not yet picked and not
 * already hinted; the clue is their most-voted film with the anchor, skipping a film an earlier hint showed. A hint
 * is { target, film: { id, title, year, poster } }: the page shows only the film, never the person.
 */
export function nextHint({ targets, picked, hints = [], filmsOf }, W = WEIGHTS) {
  if (hints.length >= W.hintMax) return null;
  const hinted = new Set(hints.map((h) => h.target));
  const shown = new Set(hints.map((h) => h.film.id));
  for (const t of targets) {
    if (picked.has(t) || hinted.has(t)) continue;
    const films = filmsOf(t);
    const f = films.find((x) => !shown.has(x.id)) || films[0];
    if (f) return { target: t, film: { id: f.id, title: f.title, year: f.year, poster: f.poster || null } };
  }
  return null;
}
/* Which hints the player has since answered (picked the person the hint pointed to): one boolean per hint. */
export const foundHints = (hints, picks) => {
  const picked = new Set(Object.values(picks));
  return hints.map((h) => picked.has(h.target));
};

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
 * seeded shuffles of its whole length, so no director repeats until all have been used, and a new deal never starts
 * with the director that ended the previous one. Same date, same anchor.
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
/* The daily quality gate: 6+ WELL-KNOWN actor candidates (2+ films, billed in the top 10 on one) and a benchmark
   crew worth DAILY_MIN_BENCH+ points. The build script adds: a photo, 5+ films directed. */
export const dailyEligible = (c) => c.actors >= 6 && c.bench >= DAILY_MIN_BENCH;
/* "Play again": a random eligible director the player hasn't played today, never today's daily; null when none. */
export function playAgainAnchor(eligible, { daily, played = [] }, rnd = Math.random) {
  const skip = new Set([daily, ...played]);
  const left = eligible.filter((d) => !skip.has(d.id));
  return left.length ? left[Math.floor(rnd() * left.length)] : null;
}

/* ---------- share ---------- */
/* No names: the 3x3 in squares only (amber center, purple = a pick that scored 3+, dark = under 3 or empty), then
   crossovers (points), swaps and hints used, then the link. */
export function shareText({ number, total, percent, result, hints = 0, swaps = 0, url = SHARE_URL, W = WEIGHTS }) {
  const by = new Map(result.slots.map((r) => [r.pos, r]));
  const cell = (pos) => (pos === 4 ? '🟧' : (by.get(pos)?.points || 0) >= W.wellScored ? '🟪' : '⬛');
  const grid = [0, 3, 6].map((row) => [0, 1, 2].map((c) => cell(row + c)).join('')).join('\n');
  const cross = result.crossovers.reduce((s, l) => s + l.points, 0);
  return [
    'Usual Suspects Crew ' + (number ? '#' + number : '(free play)'),
    total + ' pts · ' + percent + '%',
    grid,
    'Crossovers ' + cross + ' · Swaps ' + swaps + ' · Hints ' + hints,
    url,
  ].join('\n');
}
