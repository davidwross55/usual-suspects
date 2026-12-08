/*
 * Counting "projects together", in one place. Used by scripts/build-top-connections.mjs (classifying TMDB credits),
 * the homepage (Featured connections and Top connections) and the profile page (src/model.js: drawer, rings,
 * collaborator strip), so no two surfaces can count differently. DOM-free and testable in Node. Imports only config.
 *
 * ONE RULE. A project counts for two different people when both are credited on it:
 *   - credited cast or crew in a key role: actor (any billing), director, writer, cinematographer, composer, editor
 *     (ROLE_OF_JOB). Self, archive footage and uncredited entries never count (isCountedCast / isCountedCrew).
 *   - shorts under RULES.minRuntimeCreator (40) minutes never count (isShort).
 *   - every film is its own project (sequels separate); a TV series is one project however many seasons (the
 *     profile groups seasons; the homepage crawl is films only).
 * Pairings (homepage filter) only choose WHICH role combination a film must show; they never change the rule:
 *   all                all cast & crew (any two people, any key roles)
 *   actor-director     one acted, the other directed
 *   actor-actor        both acted
 *   director-composer  one directed, the other composed
 * Top billing is a display choice on the timeline only; it never affects a count.
 *
 * Storage (topConnections.json): each pair's films are [year, collectionId or 0, bits]; the bits say which pairings
 * the film counts for and which way round (a = the pair's lower person id).
 */
import { RULES } from './config.js';

/* ---------- the credit rule ---------- */

/* Crew jobs that are key roles, and the role they count as. */
export const ROLE_OF_JOB = {
  Director: 'Director',
  Screenplay: 'Writer',
  Writer: 'Writer',
  Story: 'Writer',
  Teleplay: 'Writer',
  Creator: 'Writer',
  'Director of Photography': 'Cinematographer',
  'Original Music Composer': 'Composer',
  Music: 'Composer',
  Composer: 'Composer',
  Editor: 'Editor',
};
export const KEY_JOBS = Object.keys(ROLE_OF_JOB);
/* Self, archive footage, uncredited: never a credit that counts. */
const NOT_COUNTED = /\b(self|himself|herself|themselves)\b|\barchiv|\buncredited\b/i;
export const isCountedCast = (c) => !NOT_COUNTED.test(c.character || '');
export const isCountedCrew = (c) => !!ROLE_OF_JOB[c.job] && !NOT_COUNTED.test(c.job || '');
/* A root's role string on a profile work ('as Waiter (uncredited)', 'Director'): does it count? */
export const isCountedRole = (role) => !NOT_COUNTED.test(role || '');
/* Runtime known and under RULES.minRuntimeCreator minutes. A film with no runtime on TMDB is kept. */
export const isShort = (details, minutes = RULES.minRuntimeCreator) => (details.runtime || 0) > 0 && details.runtime < minutes;

/* ---------- the counting function ---------- */

/*
 * Summarize one pair's shared projects. items: [{ year, unit }] (or { first, last, unit } for a project that spans
 * years, like a TV series), one per project, where
 * unit is the franchise unit (a TMDB collection counts once) for the sequel-tie damping.
 * Returns { projects, distinct, first, last }. Every surface's count is .projects from here.
 */
export function summarize(items) {
  if (!items.length) return { projects: 0, distinct: 0, first: null, last: null };
  return {
    projects: items.length,
    distinct: new Set(items.map((i) => i.unit)).size,
    first: Math.min(...items.map((i) => i.first ?? i.year)),
    last: Math.max(...items.map((i) => i.last ?? i.year)),
  };
}

/*
 * Ranking "projects together" (the drawer stepper, the co-stars lane, the strip and the homepage table).
 * Primary: projects together. Tie-break 1 (RULES.dampenSequelTies): distinct franchise units, descending, so 4 films
 * across 4 projects outrank 4 films of one franchise. Then the most recent shared year, then name. Displayed counts
 * never change; this only orders. Items: { projects, distinct, last, name }.
 */
export function compareConnections(a, b) {
  return (
    b.projects - a.projects ||
    (RULES.dampenSequelTies ? (b.distinct || 0) - (a.distinct || 0) : 0) ||
    (b.last || 0) - (a.last || 0) ||
    String(a.name || '').localeCompare(String(b.name || ''))
  );
}

/* ---------- role pairings ---------- */

export const BIT = {
  ALL: 1, // all cast & crew (any two people)
  AD_A: 4, // actor-director: a acted, b directed
  AD_B: 8, // actor-director: b acted, a directed
  AA: 16, // actor-actor
  DC_A: 32, // director-composer: a directed, b composed
  DC_B: 64, // director-composer: b directed, a composed
};

/*
 * id: URL value; phrase: the sentence filter's words; first/second: the bit set when a / b holds the first role.
 */
export const PAIRINGS = [
  { id: 'all', phrase: 'all cast & crew', scope: 'All cast & crew', first: BIT.ALL, second: BIT.ALL },
  { id: 'actor-director', phrase: 'actors + directors', scope: 'Actor + Director', first: BIT.AD_A, second: BIT.AD_B },
  { id: 'actor-actor', phrase: 'actors + actors', scope: 'Actor + Actor', first: BIT.AA, second: BIT.AA },
  { id: 'director-composer', phrase: 'directors + composers', scope: 'Director + Composer', first: BIT.DC_A, second: BIT.DC_B },
];
export const pairingById = (id) => PAIRINGS.find((p) => p.id === id) || PAIRINGS[0];
export const maskOf = (pairing) => pairing.first | pairing.second;

/* Display order for a person's role on a film: the first one they hold. */
export const ROLE_ORDER = ['Director', 'Actor', 'Writer', 'Composer', 'Cinematographer', 'Editor'];
export const gendered = (role, gender) => (role === 'Actor' && gender === 1 ? 'Actress' : role);

/*
 * Credited key roles on one film, from a TMDB /movie/{id}?append_to_response=credits response (or its credits):
 * Map id -> { roles: Set of ROLE_ORDER names, gender }.
 */
export function filmRoles(details) {
  const cr = details.credits || details;
  const out = new Map();
  const add = (p, role) => {
    let r = out.get(p.id);
    if (!r) out.set(p.id, (r = { roles: new Set(), gender: p.gender || 0 }));
    r.roles.add(role);
  };
  (cr.cast || []).forEach((c) => isCountedCast(c) && add(c, 'Actor'));
  (cr.crew || []).forEach((c) => isCountedCrew(c) && add(c, ROLE_OF_JOB[c.job]));
  return out;
}

/* Bits for two different people with these role sets (ra is a, the lower id). */
export function pairBits(ra, rb) {
  if (!ra || !rb || !ra.size || !rb.size) return 0;
  let b = BIT.ALL;
  if (ra.has('Actor') && rb.has('Director')) b |= BIT.AD_A;
  if (rb.has('Actor') && ra.has('Director')) b |= BIT.AD_B;
  if (ra.has('Actor') && rb.has('Actor')) b |= BIT.AA;
  if (ra.has('Director') && rb.has('Composer')) b |= BIT.DC_A;
  if (rb.has('Director') && ra.has('Composer')) b |= BIT.DC_B;
  return b;
}
const primary = (roles) => ROLE_ORDER.find((r) => roles.has(r));

/*
 * Every counted pair on one film: Map "lo-hi" -> { a, b, bits, la, lb } (la/lb: each person's display role there).
 * anchor(id): optional; only pairs with at least one anchored person (the build script's seeds) are returned.
 * Shorts return nothing.
 */
export function classifyFilm(details, anchor = null) {
  const out = new Map();
  if (isShort(details)) return out;
  const roles = filmRoles(details);
  const ids = [...roles.keys()];
  const pivots = anchor ? ids.filter(anchor) : ids;
  pivots.forEach((p) => {
    ids.forEach((q) => {
      if (p === q) return;
      const a = Math.min(p, q);
      const b = Math.max(p, q);
      const key = a + '-' + b;
      if (out.has(key)) return;
      const ra = roles.get(a);
      const rb = roles.get(b);
      const bits = pairBits(ra.roles, rb.roles);
      if (bits) out.set(key, { a, b, bits, la: gendered(primary(ra.roles), ra.gender), lb: gendered(primary(rb.roles), rb.gender) });
    });
  });
  return out;
}

/*
 * One film for one pair (the pair drawer), with the same classification as the build script: null when the film
 * doesn't count for them (a short, Self/archive/uncredited, no key role), else
 * { bits (oriented to the lower id, like the stored films), roles: { [id]: ['as Mills', 'Director'] } (counted
 * credits as TMDB lists them), kinds: { [id]: ['Director', 'Actor'] } (ROLE_ORDER names) }.
 */
export function pairFilm(details, a, b) {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const pr = classifyFilm(details, (id) => id === a || id === b).get(lo + '-' + hi);
  if (!pr) return null;
  const cr = details.credits || details;
  const roles = { [a]: [], [b]: [] };
  const kinds = { [a]: new Set(), [b]: new Set() };
  (cr.cast || []).forEach((c) => {
    if (!(c.id in roles) || !isCountedCast(c)) return;
    roles[c.id].push(c.character ? 'as ' + c.character : 'Actor');
    kinds[c.id].add('Actor');
  });
  (cr.crew || []).forEach((c) => {
    if (!(c.id in roles) || !isCountedCrew(c)) return;
    if (!roles[c.id].includes(c.job)) roles[c.id].push(c.job);
    kinds[c.id].add(ROLE_OF_JOB[c.job]);
  });
  const order = (s) => ROLE_ORDER.filter((r) => s.has(r));
  return { bits: pr.bits, roles, kinds: { [a]: order(kinds[a]), [b]: order(kinds[b]) } };
}
/* Does a film (bits oriented to the lower id) count for this pairing? */
export const countsFor = (bits, pairingId) => (bits & maskOf(pairingById(pairingId))) !== 0;

/* ---------- eras, ranking, URL and sentence ---------- */

/* All time, then decades (newest first, down to the 1960s). phrase: the era select's option label; connector: the
   static words before the select ("of all time", "in the 1990s"). */
export function connectionWindows(currentYear) {
  const wins = [{ id: 'all', label: 'All time', phrase: 'all time', connector: 'of', from: -Infinity, to: Infinity }];
  for (let d = Math.floor(currentYear / 10) * 10; d >= 1960; d -= 10) {
    wins.push({ id: d + 's', label: d + 's', phrase: d + 's', connector: 'in the', from: d, to: d + 9 });
  }
  return wins;
}
export const ALL_TIME = connectionWindows(2000)[0];

/* The filter sentence: "Most projects together between actors + directors in the 1990s" (no period). */
export const connectorFor = (eraId) => (eraId === 'all' ? 'of' : 'in the');
export const sentence = (pairing, win) => 'Most projects together between ' + pairing.phrase + ' ' + connectorFor(win.id) + ' ' + win.phrase;

/*
 * One stored pair inside a window, for a pairing: its summary plus display order and role labels, or null when no
 * film counts. pair: { a, b, r: [roleA, roleB], films: [[year, coll, bits], …] }, a/b: { id, name, g? }.
 */
export function pairSummary(pair, win, pairingId = 'all') {
  const pairing = pairingById(pairingId);
  const mask = maskOf(pairing);
  const inside = pair.films.filter(([y, , bits]) => bits & mask && y >= win.from && y <= win.to);
  if (!inside.length) return null;
  const s = summarize(inside.map(([y, c], i) => ({ year: y, unit: c ? 'c' + c : 'f' + i })));
  const [ra, rb] = pair.r || ['', ''];
  let swap;
  let roles;
  if (pairing.id === 'all') {
    /* the person whose role comes first in ROLE_ORDER leads (Director before Actor …) */
    const rank = (r) => ROLE_ORDER.indexOf(r === 'Actress' ? 'Actor' : r);
    swap = rank(rb) < rank(ra);
    roles = swap ? [rb, ra] : [ra, rb];
  } else {
    swap = inside.filter(([, , bits]) => bits & pairing.second).length > inside.filter(([, , bits]) => bits & pairing.first).length;
    const [x, y] = swap ? [pair.b, pair.a] : [pair.a, pair.b];
    roles = pairing.id === 'actor-director' ? [gendered('Actor', x.g), 'Director'] : pairing.id === 'actor-actor' ? [gendered('Actor', x.g), gendered('Actor', y.g)] : ['Director', 'Composer'];
  }
  const [first, second] = swap ? [pair.b, pair.a] : [pair.a, pair.b];
  return { ...s, a: first, b: second, roles, name: first.name + ' ' + second.name };
}

/* Rank stored pairs in a window for a pairing (at least `min` projects), ties by compareConnections. */
export function rankPairs(pairs, win, pairingId = 'all', { min = 2, limit = Infinity } = {}) {
  return pairs
    .map((p) => pairSummary(p, win, pairingId))
    .filter((s) => s && s.projects >= min)
    .sort(compareConnections)
    .slice(0, limit)
    .map((p, i) => ({ ...p, rank: i + 1 }));
}

/* URL state: #/?decade=1990s&pairing=actor-actor, defaults omitted; anything invalid falls back to the default. */
export function parseTopParams(params, eraIds) {
  const d = params.get('decade');
  const p = params.get('pairing');
  return { decade: eraIds.includes(d) ? d : 'all', pairing: PAIRINGS.some((x) => x.id === p) ? p : 'all' };
}
/* A choice from the sentence: the new selection (a pairing with no pairs in the era falls back to all cast & crew)
   and the hash to push. hasPairs(sel): does this combination have any pairs? */
export function applyChoice(next, hasPairs = () => true) {
  const sel = hasPairs(next) ? next : { ...next, pairing: 'all' };
  return { sel, hash: serializeTopParams(sel) };
}
export function serializeTopParams({ decade, pairing }) {
  const q = new URLSearchParams();
  if (decade && decade !== 'all') q.set('decade', decade);
  if (pairing && pairing !== 'all') q.set('pairing', pairing);
  const s = q.toString();
  return '#/' + (s ? '?' + s : '');
}
