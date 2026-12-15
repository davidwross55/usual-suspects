/*
 * Daily Featured connections (homepage). Pure and DOM-free, tested in Node (test/featured.test.mjs).
 *
 * Each day shows 3 pool pairs: 2 tagged buzz, then 1 tagged classic, in that order. A seeded PRNG (mulberry32, seeded
 * by a hash of the date string) shuffles each tag's pairs, so every visitor sees the same three on the same day; the
 * day is the America/New_York date (featuredDateKey), whatever the visitor's own time zone. Within a tag the pick is
 * uniform (the pool is curated, so no weighting); the first shuffled pairs that fit win. Rules:
 *   1. no person twice among the three;
 *   2. none of yesterday's three pairs;
 *   3. if fewer than 2 buzz pairs fit after rules 1-2 (a tiny buzz pool, or pins), the empty buzz slots are filled
 *      from classic pairs, then the classic slot as usual. With the Dec 2026 pool (14 buzz) this cannot happen; the
 *      tests exercise it with a cut-down pool. Rule 2 is dropped only if the whole pool can't fill the day.
 * A pin for the day takes the first slot (whatever its tag); the other two follow the usual order around it.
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

/* the slots of a day, in display order */
export const FEATURED_SLOTS = ['buzz', 'buzz', 'classic'];

/* one day's pool indices, given the indices to avoid (yesterday's) */
function dayPick(key, pool, pins, avoid) {
  const rnd = mulberry32(seedOf(key));
  const order = pool.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const pin = pins.find((p) => p.date === key);
  const first = pin ? pinIndex(pool, pin.pair) : -1;
  const ids = (i) => [pool[i].a.id, pool[i].b.id];
  const fill = (useAvoid) => {
    const out = first >= 0 ? [first] : [];
    const fits = (i) => !out.includes(i) && !(useAvoid && avoid.has(i)) && !ids(i).some((id) => out.some((o) => ids(o).includes(id)));
    const take = (tag) => order.find((i) => pool[i].tag === tag && fits(i));
    for (let s = out.length; s < FEATURED_SLOTS.length; s++) {
      const tag = FEATURED_SLOTS[s];
      /* a buzz slot falls back to classic; the classic slot to anything left */
      let i = take(tag);
      if (i === undefined && tag === 'buzz') i = take('classic');
      if (i === undefined) i = order.find(fits);
      if (i === undefined) return null;
      out.push(i);
    }
    return out;
  };
  return fill(true) || fill(false) || order.slice(0, FEATURED_SLOTS.length);
}

/* The day's pairs (pool objects, in slot order). Same date in, same pairs out. */
export function pickFeatured(dateKey, pool, pins = []) {
  return pickFeaturedIndices(dateKey, pool, pins).map((i) => pool[i]);
}
export function pickFeaturedIndices(dateKey, pool, pins = []) {
  if (!pool.length) return [];
  let day = dateKey < ROTATION_EPOCH ? dateKey : ROTATION_EPOCH;
  let avoid = new Set();
  for (;;) {
    const pick = dayPick(day, pool, pins, avoid);
    if (day === dateKey) return pick;
    avoid = new Set(pick);
    day = addDays(day, 1);
  }
}

/* The day to show: today in New York, or (dev builds only: the caller passes import.meta.env.DEV) ?date=YYYY-MM-DD. */
export function featuredDay(search, dev, now = new Date()) {
  if (dev) {
    const d = new URLSearchParams(search).get('date');
    if (isDateKey(d)) return d;
  }
  return featuredDateKey(now);
}
