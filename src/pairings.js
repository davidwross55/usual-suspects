/*
 * Top connections: role-pair classification, counting and ranking. One module, used by both
 * scripts/build-top-connections.mjs (classifying TMDB credits) and the homepage (counting and ranking the stored
 * pairs), so the build's numbers and the page's numbers can never disagree. DOM-free and testable in Node.
 *
 * Pairings (chips, in order):
 *   all                ALL CAST + CREW: the original rule, unchanged. A film's Director plus anyone else on it as
 *                      actor (any billing), composer, editor, cinematographer or writer. Co-directors are not a pair.
 *   actor-director     one is top-billed cast (RULES.topBilledOrder, the inclusion rule), the other the Director.
 *   actor-actor        both are top-billed cast.
 *   director-composer  one is the Director, the other the Original Music Composer.
 * Pairs are unordered and always two different people. A film counts for a pairing only when, on that film, one
 * person holds the first role and the other the second. A pair can qualify for several pairings, with different
 * counts. Every film is its own project (sequels count separately; the crawl is films only, so there is no TV).
 *
 * Storage: each film of a pair is [year, collectionId or 0, bits]. The bits say which pairings the film counts for
 * and which way round (a = the pair's lower person id):
 */
import { RULES } from './config.js';
import { compareConnections } from './model.js';

export const BIT = {
  ALL_A: 1, // all: a is the Director, b the other role
  ALL_B: 2, // all: b is the Director
  AD_A: 4, // actor-director: a is the actor, b the Director
  AD_B: 8, // actor-director: b is the actor
  AA: 16, // actor-actor: both top-billed
  DC_A: 32, // director-composer: a is the Director, b the composer
  DC_B: 64, // director-composer: b is the Director
};

/* first: the bit set when a holds the pairing's first role; second: when b does. */
export const PAIRINGS = [
  { id: 'all', label: 'All cast + crew', first: BIT.ALL_A, second: BIT.ALL_B },
  { id: 'actor-director', label: 'Actor + Director', first: BIT.AD_A, second: BIT.AD_B },
  { id: 'actor-actor', label: 'Actor + Actor', first: BIT.AA, second: BIT.AA },
  { id: 'director-composer', label: 'Director + Composer', first: BIT.DC_A, second: BIT.DC_B },
];
export const pairingById = (id) => PAIRINGS.find((p) => p.id === id) || PAIRINGS[0];
export const maskOf = (pairing) => pairing.first | pairing.second;

/* The original rule's other roles (crew jobs), as before. */
export const ALL_JOBS = {
  'Original Music Composer': 'Composer',
  Music: 'Composer',
  Editor: 'Editor',
  'Director of Photography': 'Cinematographer',
  Screenplay: 'Writer',
  Writer: 'Writer',
};
export const SELF = /\b(self|himself|herself|themselves|archive)\b/i;
const actorWord = (gender) => (gender === 1 ? 'Actress' : 'Actor');

/*
 * Is this film a short (runtime known and under RULES.minRuntimeCreator minutes)? Shorts are left out of the pair
 * counts. A film with no runtime on TMDB is kept.
 */
export const isShort = (details, minutes = RULES.minRuntimeCreator) => (details.runtime || 0) > 0 && details.runtime < minutes;

/*
 * Credited roles on one film, from a TMDB /movie/{id}?append_to_response=credits response (or just its credits).
 *   dir    Directors.
 *   actor  Top-billed cast: billing order <= RULES.topBilledOrder (the inclusion rule's top-billed test), not Self.
 *   comp   Original Music Composers.
 *   other  The original rule's non-director roles: any billed cast (Actor/Actress) first, then ALL_JOBS crew.
 */
export function filmRoles(details, { topBilledOrder = RULES.topBilledOrder } = {}) {
  const cr = details.credits || details;
  const dir = new Set();
  const actor = new Set();
  const comp = new Set();
  const other = new Map();
  (cr.cast || []).forEach((c) => {
    if (SELF.test(c.character || '')) return;
    if ((c.order ?? Infinity) <= topBilledOrder) actor.add(c.id);
    if (!other.has(c.id)) other.set(c.id, actorWord(c.gender));
  });
  (cr.crew || []).forEach((c) => {
    if (c.job === 'Director') dir.add(c.id);
    if (c.job === 'Original Music Composer') comp.add(c.id);
    const role = ALL_JOBS[c.job];
    if (role && !other.has(c.id)) other.set(c.id, role);
  });
  return { dir, actor, comp, other };
}

/* Bits for two different people x < y (x is "a") on a film with these roles. */
export function pairBits(r, x, y) {
  if (x === y) return 0;
  let b = 0;
  if (r.dir.has(x) && r.other.has(y) && !r.dir.has(y)) b |= BIT.ALL_A;
  if (r.dir.has(y) && r.other.has(x) && !r.dir.has(x)) b |= BIT.ALL_B;
  if (r.actor.has(x) && r.dir.has(y)) b |= BIT.AD_A;
  if (r.actor.has(y) && r.dir.has(x)) b |= BIT.AD_B;
  if (r.actor.has(x) && r.actor.has(y)) b |= BIT.AA;
  if (r.dir.has(x) && r.comp.has(y)) b |= BIT.DC_A;
  if (r.dir.has(y) && r.comp.has(x)) b |= BIT.DC_B;
  return b;
}

/*
 * Every pair on one film that counts for at least one pairing: Map "lo-hi" -> { a, b, bits, other }, where other is
 * the original rule's role of the non-director (for the ALL label), if any.
 */
export function classifyFilm(details, opts) {
  const r = filmRoles(details, opts);
  const out = new Map();
  const add = (p, q) => {
    if (p === q) return;
    const a = Math.min(p, q);
    const b = Math.max(p, q);
    const key = a + '-' + b;
    if (out.has(key)) return;
    const bits = pairBits(r, a, b);
    if (!bits) return;
    const other = bits & BIT.ALL_A ? r.other.get(b) : bits & BIT.ALL_B ? r.other.get(a) : null;
    out.set(key, { a, b, bits, other });
  };
  r.dir.forEach((d) => {
    r.other.forEach((_, o) => add(d, o));
    r.actor.forEach((o) => add(d, o));
    r.comp.forEach((o) => add(d, o));
  });
  const actors = [...r.actor];
  actors.forEach((p, i) => actors.slice(i + 1).forEach((q) => add(p, q)));
  return out;
}

/*
 * Top connections windows: All time, then decades (newest first, down to the 1960s). Captions follow the header.
 */
export function connectionWindows(currentYear) {
  const wins = [{ id: 'all', label: 'All time', from: -Infinity, to: Infinity, caption: 'Most projects together' }];
  for (let d = Math.floor(currentYear / 10) * 10; d >= 1960; d -= 10) {
    wins.push({ id: d + 's', label: d + 's', from: d, to: d + 9, caption: 'Most projects together in the ' + d + 's' });
  }
  return wins;
}

/* Row labels: the pairing's roles in display order, gendered for cast. other: the ALL rule's non-director role. */
function roleLabels(pairing, first, second, other) {
  switch (pairing.id) {
    case 'actor-director':
      return [actorWord(first.g), 'Director'];
    case 'actor-actor':
      return [actorWord(first.g), actorWord(second.g)];
    case 'director-composer':
      return ['Director', 'Composer'];
    default:
      return ['Director', other || 'Actor'];
  }
}

/*
 * Rank stored pairs in a window for a pairing. pairs: [{ a, b, other, films: [[year, coll, bits], …] }], where a and
 * b are { id, name, g? }. Counts only films in the window that count for the pairing; a pair needs at least `min`.
 * Ties: compareConnections (distinct franchise units, then the most recent year, then name). Rows list the person
 * with the pairing's first role first (the Director in ALL and Director + Composer, the actor in Actor + Director).
 */
export function rankPairs(pairs, win, pairingId = 'all', { min = 2, limit = Infinity } = {}) {
  const pairing = pairingById(pairingId);
  const mask = maskOf(pairing);
  return pairs
    .map((p) => {
      const inside = p.films.filter(([y, , bits]) => bits & mask && y >= win.from && y <= win.to);
      if (inside.length < min) return null;
      const aFirst = inside.filter(([, , bits]) => bits & pairing.first).length;
      const bFirst = inside.filter(([, , bits]) => bits & pairing.second).length;
      const [first, second] = bFirst > aFirst ? [p.b, p.a] : [p.a, p.b];
      const ys = inside.map(([y]) => y);
      const units = new Set(inside.map(([, c], i) => (c ? 'c' + c : 'f' + i)));
      return {
        a: first,
        b: second,
        roles: roleLabels(pairing, first, second, p.other),
        projects: inside.length,
        distinct: units.size,
        first: Math.min(...ys),
        last: Math.max(...ys),
        name: first.name + ' ' + second.name,
      };
    })
    .filter(Boolean)
    .sort(compareConnections)
    .slice(0, limit)
    .map((p, i) => ({ ...p, rank: i + 1 }));
}
