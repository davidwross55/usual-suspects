/*
 * "Assemble the crew": the game's rules. Pure and DOM-free, tested in Node (test/crew.test.mjs). Network lives in
 * src/crewData.js, the page in src/crewPage.js.
 *
 * An anchor sits in the center of a 3x3 board (the logo mark); eight squares surround it. The player searches for
 * anyone; a pick is placed by the role they have on the anchor's films (placePick). Four core squares must be filled
 * to submit; the rest are optional. One submission. Scoring:
 *   1. base: projects shared with the anchor (the one counting rule, films only), capped at WEIGHTS.baseCap;
 *   2. hidden link: per pair of picks, +1 per shared film the anchor has no credit on, capped at WEIGHTS.linkCap;
 *   3. deep cut: +WEIGHTS.deepCut for an actor pick outside the benchmark's top WEIGHTS.deepCutTop actors who still
 *      shares WEIGHTS.deepCutMin+ projects with the anchor;
 *   4. hints: WEIGHTS.hintCost per hint used, taken off the total (never below 0);
 *   5. benchmark: the anchor's closest well-known collaborators, one per square, scored by the same rules ("the
 *      strongest crew we found").
 */
import { isCountedCast } from './pairings.js';

/* Starting values; see the tuning notes in CLAUDE.md ("Crew game"). */
export const WEIGHTS = { baseCap: 10, linkCap: 3, deepCut: 2, deepCutTop: 5, deepCutMin: 2, wellScored: 3, hintMax: 3, hintCost: 2 };

/* Slot kinds. role: the credit that places a pick there. */
export const SLOT_KINDS = {
  actor: { role: 'Actor', label: 'Actor', deepCut: true },
  extra: { role: 'Actor', label: 'Extra actor', deepCut: true },
  costar: { role: 'Actor', label: 'Co-star', deepCut: true },
  extraCostar: { role: 'Actor', label: 'Extra co-star', deepCut: true },
  director: { role: 'Director', label: 'Director', deepCut: false },
  composer: { role: 'Composer', label: 'Composer', deepCut: false },
  dp: { role: 'Cinematographer', label: 'Cinematographer', deepCut: false },
};

/*
 * Modes: [board position 0-8 (row-major; 4 is the anchor), kind, core], in fill order: a pick goes to the first empty
 * square of its role in this order. Core squares must be filled to submit.
 * Director anchor: actors top, right, bottom, left (core), then top-left, top-right (extra); composer bottom-left,
 * cinematographer bottom-right. Actor anchor (free play only): the director first, then three co-stars (core), two
 * extra co-stars, the same composer and cinematographer.
 */
export const MODES = {
  standard: {
    name: 'Standard',
    director: [[1, 'actor', 1], [5, 'actor', 1], [7, 'actor', 1], [3, 'actor', 1], [0, 'extra', 0], [2, 'extra', 0], [6, 'composer', 0], [8, 'dp', 0]],
    actor: [[1, 'director', 1], [5, 'costar', 1], [7, 'costar', 1], [3, 'costar', 1], [0, 'extraCostar', 0], [2, 'extraCostar', 0], [6, 'composer', 0], [8, 'dp', 0]],
  },
};
/* The anchor kind for a TMDB known_for_department; null: not playable as an anchor. */
export const anchorKind = (dept) => (dept === 'Directing' ? 'director' : dept === 'Acting' ? 'actor' : null);
export const slotsFor = (kind, mode = 'standard') => MODES[mode][kind].map(([pos, k, core]) => ({ pos, kind: k, core: !!core, ...SLOT_KINDS[k] }));
/* The roles a board takes, in fill priority (ties between roles go to the earlier one). */
export const boardRoles = (slots) => [...new Set(slots.map((s) => s.role))];

/*
 * The anchor's collaborators. anchor.films: [{ id, title, year, poster, votes, people: Map(pid -> Set of roles) }],
 * the anchor's counted films. Roles are the counted ones (Actor, Director, Writer, Composer, Cinematographer, Editor)
 * plus the markers 'Top10' (billed in the top 10) and 'Score' (an "Original Music Composer" or "Composer" credit).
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
 * Benchmark candidates for a board role, best first, before the well-known filter: 2+ films together in that role;
 * actors also billed in the top 10 on at least one of them; composers ranked by score credits only ("Original Music
 * Composer" / "Composer", not "Music", which TMDB also gives to song supervisors and director-composers).
 */
export function candidates(collab, role, names = new Map()) {
  const key = role === 'Composer' ? 'Score' : role;
  const list = rankRole(collab, key, names, 2);
  return role === 'Actor' ? list.filter((p) => (collab.get(p.id).roles.get('Top10') || 0) > 0) : list;
}

/* A role square is closed when nobody has 2+ films with the anchor in that role (only composer / cinematographer). */
export const closedRoles = (slots, collab) =>
  new Set(boardRoles(slots).filter((r) => (r === 'Composer' || r === 'Cinematographer') && !rankRole(collab, r, new Map(), 2).length));

/* ---------- well-known people ---------- */
/*
 * Only recognizable people go into the benchmark, the daily anchor pool and hint clues (players may still pick
 * anyone). Two signals, each a percentile within the person's role (actors, directors, composers and
 * cinematographers are compared with their own kind, because crew are far less "popular" on TMDB than actors):
 *   pop: TMDB person popularity;
 *   kv ("known-for votes"): the summed votes of their 3 most-voted films with a leading credit (billed in the top 4
 *       for actors; the job itself for crew), each divided by the median votes of films from its decade, so a 1950s
 *       classic counts like a modern hit.
 * score = popWeight x pop percentile + (1 - popWeight) x kv percentile, in 0-1; well-known = score >= threshold[role].
 * The percentiles are against everyone with 2+ films in that role with a listed director or reference actor
 * (scripts/build-crew.mjs writes them to crewData.json as 101 quantiles per role). Thresholds were set from that
 * data (Dec 2026); see CLAUDE.md for what they keep.
 */
export const WELL_KNOWN = {
  popWeight: 0.5,
  leadOrder: 3, // cast order 0-3: billed in the top 4
  films: 3,
  threshold: { Actor: 0.6, Director: 0.5, Composer: 0.5, Cinematographer: 0.5 },
};
const LEAD_JOBS = { Director: ['Director'], Composer: ['Original Music Composer', 'Composer'], Cinematographer: ['Director of Photography'] };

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
  return Array.from({ length: 101 }, (_, i) => +s[Math.min(s.length - 1, Math.floor((i / 100) * s.length))].toFixed(3));
}
/* ref: crewData.json's wellKnown ({ decades, roles: { Actor: { pop, kv }, … } }). */
export function wellKnownScore({ pop, kv }, role, ref, W = WELL_KNOWN) {
  const r = ref.roles[role];
  return W.popWeight * below(r.pop, pop) + (1 - W.popWeight) * below(r.kv, kv);
}
export const isWellKnown = (score, role, W = WELL_KNOWN) => score >= W.threshold[role];

/* ---------- placing a pick ---------- */
const JOB_NOUNS = {
  Screenplay: 'writer', Writer: 'writer', Story: 'writer', Novel: 'writer', Author: 'writer', Characters: 'writer', Teleplay: 'writer',
  Producer: 'producer', 'Executive Producer': 'producer', 'Co-Producer': 'producer', 'Associate Producer': 'producer',
  Editor: 'editor', Director: 'director', 'Director of Photography': 'cinematographer',
  'Original Music Composer': 'composer', Music: 'composer', Composer: 'composer',
};
const NOUN_ORDER = ['director', 'writer', 'editor', 'producer'];
/* Someone's main job on the anchor's films (jobs: Map(job -> films)), as a noun: 'editor', 'writer', … */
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

/*
 * Where a pick goes. picks: { [pos]: pid }; jobs: the person's every credit on the anchor's films (anchor.jobs),
 * for the "works on X's films as an editor" message; closed: closedRoles(...).
 * A person who fits several board roles goes where they share the most films with the anchor; on a tie, to a role
 * with a free square, then the earlier role on the board (director, actor, composer, cinematographer).
 * Returns { pos, role } or { error: 'anchor' | 'duplicate' | 'none' | 'otherRole' | 'closed' | 'full', role, job }.
 */
export function placePick({ slots, picks, pid, anchorId, collab, jobs = null, closed = new Set() }) {
  if (pid === anchorId) return { error: 'anchor' };
  if (Object.values(picks).includes(pid)) return { error: 'duplicate' };
  const c = collab.get(pid);
  const roles = boardRoles(slots);
  const fits = c ? roles.filter((r) => (c.roles.get(r) || 0) > 0) : [];
  if (!fits.length) {
    const job = mainJob(jobs);
    return job ? { error: 'otherRole', job } : { error: 'none' };
  }
  const open = fits.filter((r) => !closed.has(r));
  if (!open.length) return { error: 'closed', role: fits[0] };
  const free = (r) => slots.find((s) => s.role === r && picks[s.pos] == null);
  const role = [...open].sort((a, b) => c.roles.get(b) - c.roles.get(a) || !!free(b) - !!free(a) || roles.indexOf(a) - roles.indexOf(b))[0];
  const s = free(role);
  return s ? { pos: s.pos, role } : { error: 'full', role };
}

const article = (noun) => (/^[aeiou]/i.test(noun) ? 'an ' : 'a ') + noun;
const ROLE_NOUN = { Actor: 'actor', Director: 'director', Composer: 'composer', Cinematographer: 'cinematographer' };
/* The player-facing line for a placePick error. kind: the anchor kind ('director' | 'actor'). */
export function pickMessage(res, { name, anchorName, kind }) {
  const crew = kind === 'actor' ? 'a director, co-stars, a composer and a cinematographer' : 'actors, a composer and a cinematographer';
  switch (res.error) {
    case 'anchor': return 'That’s ' + anchorName + ', the center of the board. Try someone else.';
    case 'duplicate': return name + ' is already in your crew.';
    case 'none': return name + ' isn’t part of ' + anchorName + '’s crew. Try someone else.';
    case 'otherRole': return name + ' works on ' + anchorName + '’s films as ' + article(res.job) + ', but this crew is ' + crew + '. Try someone else.';
    case 'closed': return 'No one has worked on two of ' + anchorName + '’s films as ' + article(ROLE_NOUN[res.role]) + ', so that square is closed. Try someone else.';
    case 'full':
      if (res.role === 'Actor') return 'Your ' + (kind === 'actor' ? 'co-star' : 'actor') + ' squares are full. Remove someone to add ' + name + '.';
      return 'Your ' + ROLE_NOUN[res.role] + ' square is full. Remove someone to add ' + name + '.';
    default: return '';
  }
}

/* ---------- scoring ---------- */
/*
 * Score a crew. slots: slotsFor(...); picks: { [pos]: pid | null }; collab: collaborators(anchor);
 * topActors: the benchmark's actors in rank order (the first WEIGHTS.deepCutTop are "the top"); hints: hints used;
 * links(a, b): the films a and b share without the anchor (already filtered: counted, not shorts), best first.
 * Returns { slots: [{ pos, kind, pid, base, deepCut, linked, points }], links: [{ a, b, points, films }], gross,
 * hintCost, total }.
 */
export function scoreCrew({ slots, picks, collab, topActors = [], hints = 0, links = () => [] }, W = WEIGHTS) {
  const top = topActors.slice(0, W.deepCutTop);
  const rows = slots.map((s) => {
    const pid = picks[s.pos] ?? null;
    const row = { pos: s.pos, kind: s.kind, pid, base: 0, deepCut: 0, linked: false, points: 0 };
    if (pid === null) return row;
    const shared = (collab.get(pid) || { projects: 0 }).projects;
    row.base = Math.min(W.baseCap, shared);
    if (s.deepCut && !top.includes(pid) && shared >= W.deepCutMin) row.deepCut = W.deepCut;
    return row;
  });
  const live = rows.filter((r) => r.pid !== null);
  const linkRows = [];
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const films = links(live[i].pid, live[j].pid) || [];
      const points = Math.min(W.linkCap, films.length);
      if (!points) continue;
      linkRows.push({ a: live[i].pid, b: live[j].pid, points, films: films.slice(0, W.linkCap) });
      live[i].linked = live[j].linked = true;
    }
  }
  rows.forEach((r) => (r.points = r.base + r.deepCut));
  const gross = rows.reduce((s, r) => s + r.points, 0) + linkRows.reduce((s, l) => s + l.points, 0);
  const hintCost = hints * W.hintCost;
  return { slots: rows, links: linkRows, gross, hintCost, total: Math.max(0, gross - hintCost) };
}

/* The benchmark crew: per square, the next well-known collaborator in that role (ranked: { Actor: [ids], … },
   best first), no one twice. */
export function benchmarkPicks(slots, ranked) {
  const used = new Set();
  const picks = {};
  slots.forEach((s) => {
    const hit = (ranked[s.role] || []).find((id) => !used.has(id));
    picks[s.pos] = hit ?? null;
    if (hit != null) used.add(hit);
  });
  return picks;
}

export const percentOf = (score, bench) => (bench > 0 ? Math.round((score / bench) * 100) : 100);

/* ---------- hints ---------- */
/* The anchor's films with `pid` in `role`, most-voted first. */
export const sharedFilms = (anchor, pid, role = 'Actor') =>
  anchor.films.filter((f) => f.people.get(pid)?.has(role)).sort((a, b) => (b.votes || 0) - (a.votes || 0) || a.year - b.year);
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
/* The daily eligibility rule: 6+ WELL-KNOWN actor candidates (2+ films, billed in the top 10 on one), so the six
   actor squares of the benchmark are always filled. Composer and cinematographer squares are optional and may be
   empty in the benchmark. The build script adds: a photo, 5+ films directed. */
export const dailyEligible = (c) => c.actors >= 6;

/* ---------- share ---------- */
/* A spoiler-free result: amber anchor, a star for a hidden link or deep cut, purple for a square that scored well,
   white for a miss or an empty square; then the hints used. */
export function shareText({ number, total, percent, result, hints = 0, W = WEIGHTS }) {
  const by = new Map(result.slots.map((r) => [r.pos, r]));
  const cell = (pos) => {
    if (pos === 4) return '🟧';
    const r = by.get(pos);
    if (!r || r.points === 0) return '⬜';
    if (r.deepCut || r.linked) return '⭐';
    return r.base >= W.wellScored ? '🟪' : '⬜';
  };
  const grid = [0, 3, 6].map((row) => [0, 1, 2].map((c) => cell(row + c)).join('')).join('\n');
  const head = 'Usual Suspects Crew ' + (number ? '#' + number : '(free play)') + ' / ' + total + ' pts / ' + percent + '%';
  return head + '\n' + grid + '\nHints: ' + hints;
}
