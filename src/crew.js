/*
 * "Assemble the crew": the game's rules. Pure and DOM-free, tested in Node (test/crew.test.mjs). Network lives in
 * src/crewData.js, the page in src/crewPage.js.
 *
 * An anchor sits in the center of a 3x3 board (the logo mark); eight slots surround it. The player fills the recall
 * slots by search and the optional bonus slots from four options, then submits once. Scoring:
 *   1. base: projects shared with the anchor (the one counting rule, films only), capped at WEIGHTS.baseCap;
 *   2. hidden link: per pair of scored picks, +1 per shared film the anchor has no credit on, capped at
 *      WEIGHTS.linkCap per pair;
 *   3. deep cut: +WEIGHTS.deepCut for an actor pick outside the anchor's top WEIGHTS.deepCutTop actors who still
 *      shares WEIGHTS.deepCutMin+ projects with them;
 *   4. bonus slots: the right answer scores its base points (it takes part in hidden links too); a decoy or a skip
 *      scores 0 and links nothing;
 *   5. benchmark: the anchor's top collaborator per slot, scored by the same rules ("the strongest crew we found").
 */

/* Starting values; see the tuning notes in CLAUDE.md ("Crew game"). */
export const WEIGHTS = { baseCap: 10, linkCap: 3, deepCut: 2, deepCutTop: 5, deepCutMin: 2, wellScored: 3 };

/* Slot kinds. role: the credit a pick must hold on a film shared with the anchor. */
export const SLOT_KINDS = {
  actor: { role: 'Actor', label: 'Actor', bonus: false, deepCut: true },
  costar: { role: 'Actor', label: 'Co-star', bonus: false, deepCut: true },
  director: { role: 'Director', label: 'Director', bonus: false, deepCut: false },
  composer: { role: 'Composer', label: 'Composer', bonus: true, deepCut: false },
  dp: { role: 'Cinematographer', label: 'Cinematographer', bonus: true, deepCut: false },
};

/*
 * Modes: board positions 0-8 (row-major), 4 is the anchor. Only Standard exists; another mode is one more entry.
 * Director anchor: six actors around the top and bottom rows, the two bonus crew either side of the anchor.
 * Actor anchor (free play only): the director above the anchor, five co-stars, the same two bonus crew.
 */
export const MODES = {
  standard: {
    name: 'Standard',
    director: [[0, 'actor'], [1, 'actor'], [2, 'actor'], [3, 'composer'], [5, 'dp'], [6, 'actor'], [7, 'actor'], [8, 'actor']],
    actor: [[0, 'costar'], [1, 'director'], [2, 'costar'], [3, 'composer'], [5, 'dp'], [6, 'costar'], [7, 'costar'], [8, 'costar']],
  },
};
/* The anchor kind for a TMDB known_for_department; null: not playable as an anchor. */
export const anchorKind = (dept) => (dept === 'Directing' ? 'director' : dept === 'Acting' ? 'actor' : null);
export const slotsFor = (kind, mode = 'standard') => MODES[mode][kind].map(([pos, k]) => ({ pos, kind: k, ...SLOT_KINDS[k] }));

/*
 * The anchor's collaborators. anchor.films: [{ id, title, year, poster, people: Map(pid -> Set of roles) }], the
 * anchor's counted films. Returns Map pid -> { projects, roles: Map(role -> count), films: [film ids] }.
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
 * Can `pid` fill `slot`? Returns null when yes, else a short reason. crew: the pids already placed (other slots).
 */
export function validatePick(slot, pid, { anchor, collab, crew = [], anchorName = 'the anchor' }) {
  if (pid === anchor.id) return 'That’s ' + anchorName + ', the anchor.';
  if (crew.includes(pid)) return 'Already in your crew.';
  const c = collab.get(pid);
  if (!c) return 'No film together with ' + anchorName + ' that counts here (50+ votes, no shorts or documentaries).';
  if (!(c.roles.get(slot.role) || 0)) {
    if (slot.role === 'Actor') return 'Not credited as an actor on any film they share with ' + anchorName + '.';
    if (slot.role === 'Director') return 'Didn’t direct any film they share with ' + anchorName + '.';
    return 'Not credited as ' + slot.label.toLowerCase() + ' on any film they share with ' + anchorName + '.';
  }
  return null;
}

/* The real answer for a bonus slot: the top collaborator in that role with 2+ films; null if none. */
export const bonusAnswer = (collab, role, names) => rankRole(collab, role, names, 2)[0] || null;

/*
 * Score a crew. slots: slotsFor(...); picks: { [pos]: pid | null }; collab: collaborators(anchor);
 * topActors: the anchor's top WEIGHTS.deepCutTop people in the actor role (ids); answers: { composer: pid, dp: pid };
 * links(a, b): the films a and b share without the anchor (already filtered: counted, not shorts), best first.
 * Returns { slots: [{ pos, kind, pid, base, deepCut, linked, correct, skipped, points }], links: [{ a, b, points,
 * films }], total }.
 */
export function scoreCrew({ slots, picks, collab, topActors = [], answers = {}, links = () => [] }, W = WEIGHTS) {
  const rows = slots.map((s) => {
    const pid = picks[s.pos] ?? null;
    const row = { pos: s.pos, kind: s.kind, pid, base: 0, deepCut: 0, linked: false, correct: null, skipped: pid === null, points: 0 };
    if (pid === null) return row;
    if (s.bonus) {
      row.correct = pid === answers[s.kind];
      if (!row.correct) return row;
    }
    const shared = (collab.get(pid) || { projects: 0 }).projects;
    row.base = Math.min(W.baseCap, shared);
    if (s.deepCut && !topActors.slice(0, W.deepCutTop).includes(pid) && shared >= W.deepCutMin) row.deepCut = W.deepCut;
    return row;
  });
  /* hidden links between every pair of picks that score (bonus decoys and skips never link) */
  const live = rows.filter((r) => r.pid !== null && r.correct !== false);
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
  const total = rows.reduce((s, r) => s + r.points, 0) + linkRows.reduce((s, l) => s + l.points, 0);
  return { slots: rows, links: linkRows, total };
}

/* The benchmark crew's picks: the top collaborators per slot kind, in board order (no one twice). */
export function benchmarkPicks(slots, collab, names = new Map()) {
  const used = new Set();
  const picks = {};
  slots.forEach((s) => {
    const list = s.bonus ? [bonusAnswer(collab, s.role, names)].filter(Boolean) : rankRole(collab, s.role, names);
    const hit = list.find((p) => !used.has(p.id));
    picks[s.pos] = hit ? hit.id : null;
    if (hit) used.add(hit.id);
  });
  return picks;
}

export const percentOf = (score, bench) => (bench > 0 ? Math.round((score / bench) * 100) : 100);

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
/* The daily eligibility rule, applied by the build script: 6+ actors, a composer and a cinematographer with 2+ films. */
export const dailyEligible = (c) => c.actors >= 6 && c.composers >= 1 && c.dps >= 1;

/* ---------- bonus-slot decoys ---------- */
/*
 * Decoy candidates for a bonus slot, best first: same role (the pool, each { id, name, from, to, n }: n = films in
 * the crawl, a stand-in for prominence), careers overlapping the anchor's by 10+ years (or the whole of a shorter
 * one, and at least 5), never credited with the anchor (`worked`: every id the anchor shares a film with), then the
 * 12 most prominent in a seeded shuffle, then the rest by prominence. The caller still checks each against the
 * anchor's full credits (crewData.js) before using it.
 */
export function decoyCandidates(pool, { from, to }, worked, seed) {
  const near = pool
    .filter((p) => !worked.has(p.id))
    .filter((p) => Math.min(to, p.to) - Math.max(from, p.from) >= Math.max(Math.min(5, to - from), Math.min(10, to - from, p.to - p.from)))
    .sort((a, b) => b.n - a.n || a.id - b.id);
  return [...shuffled(near.slice(0, 12), seed), ...near.slice(12)];
}
/* The four options for a bonus slot, in seeded order. */
export const bonusOptions = (answer, decoys, seed) => shuffled([answer, ...decoys.slice(0, 3)], seed);

/* ---------- share ---------- */
/* A spoiler-free result: amber anchor, purple for a slot that scored well, a star for a bonus, gray for a miss. */
export function shareText({ number, total, percent, result, W = WEIGHTS }) {
  const by = new Map(result.slots.map((r) => [r.pos, r]));
  const cell = (pos) => {
    if (pos === 4) return '🟧';
    const r = by.get(pos);
    if (!r || r.points === 0) return '⬜';
    if (r.deepCut || r.linked) return '⭐';
    return r.base >= W.wellScored || r.correct ? '🟪' : '⬜';
  };
  const grid = [0, 3, 6].map((row) => [0, 1, 2].map((c) => cell(row + c)).join('')).join('\n');
  const head = 'Usual Suspects Crew ' + (number ? '#' + number : '(free play)') + ' / ' + total + ' pts / ' + percent + '%';
  return head + '\n' + grid;
}
