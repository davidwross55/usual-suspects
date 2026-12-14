/*
 * Daily Featured connections (homepage). Pure and DOM-free, tested in Node (test/featured.test.mjs).
 *
 * The three pairs for a day come from a seeded PRNG (mulberry32, seeded by a hash of the date string), so every
 * visitor sees the same three on the same day. The day is the America/New_York date (featuredDateKey), whatever the
 * visitor's own time zone. Rules, in order of priority:
 *   1. no person twice among the three;
 *   2. none of yesterday's three pairs;
 *   3. at least two different role pairings (pool `kind`), when the pool allows it.
 * A pin for the day takes the first slot. Within those rules the pick is uniform over the pool (a seeded shuffle,
 * then the first pairs that fit).
 *
 * "Yesterday's three" must be what was actually shown yesterday, which itself excluded the day before, so the
 * picks are a chain: each day is computed from ROTATION_EPOCH forward (a few hundred cheap steps per year). Changing
 * the pool or the pins re-deals every day from then on, which is fine: only today is ever shown.
 */
export const ROTATION_EPOCH = '2026-12-01';
const TZ = 'America/New_York';

/* YYYY-MM-DD for `now` in New York */
export function featuredDateKey(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export const isDateKey = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
/* the date key `days` after (or before) `key`; calendar arithmetic in UTC, so no DST surprises */
export function addDays(key, days) {
  const d = new Date(key + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/* 32-bit FNV-1a of the date string, then mulberry32 */
function seedOf(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* a pin's pool index, or -1 (pair: pool index, or [id, id] in either order) */
export function pinIndex(pool, pair) {
  if (Number.isInteger(pair)) return pair >= 0 && pair < pool.length ? pair : -1;
  if (Array.isArray(pair) && pair.length === 2) {
    const [x, y] = pair;
    return pool.findIndex((p) => (p.a.id === x && p.b.id === y) || (p.a.id === y && p.b.id === x));
  }
  return -1;
}

/* one day's pool indices, given the indices to avoid (yesterday's) */
function dayPick(key, pool, n, pins, avoid) {
  const rnd = mulberry32(seedOf(key));
  const order = pool.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const pin = pins.find((p) => p.date === key);
  const first = pin ? pinIndex(pool, pin.pair) : -1;
  const kinds = new Set(pool.map((p) => p.kind));
  const ids = (i) => [pool[i].a.id, pool[i].b.id];
  /* fill around the pin; relax the softer rules only if the pool can't meet them */
  const fill = (useAvoid, useKinds) => {
    const out = first >= 0 ? [first] : [];
    for (const i of order) {
      if (out.length >= n) break;
      if (out.includes(i)) continue;
      if (useAvoid && avoid.has(i)) continue;
      const taken = new Set(out.flatMap(ids));
      if (ids(i).some((id) => taken.has(id))) continue;
      if (useKinds && kinds.size > 1 && out.length === n - 1 && n > 1 && out.every((o) => pool[o].kind === pool[i].kind)) continue;
      out.push(i);
    }
    return out.length === Math.min(n, pool.length) ? out : null;
  };
  return fill(true, true) || fill(true, false) || fill(false, false) || order.slice(0, n);
}

/* The day's pairs (pool objects, in slot order). Same date in, same pairs out. */
export function pickFeatured(dateKey, pool, n = 3, pins = []) {
  return pickFeaturedIndices(dateKey, pool, n, pins).map((i) => pool[i]);
}
export function pickFeaturedIndices(dateKey, pool, n = 3, pins = []) {
  if (!pool.length) return [];
  let day = dateKey < ROTATION_EPOCH ? dateKey : ROTATION_EPOCH;
  let avoid = new Set();
  for (;;) {
    const pick = dayPick(day, pool, n, pins, avoid);
    if (day === dateKey) return pick;
    avoid = new Set(pick);
    day = addDays(day, 1);
  }
}
