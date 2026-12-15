/* Daily Featured connections: the pool (src/featured.js) and the rotation (src/rotation.js). Plain node:assert. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEATURED_POOL, FEATURED_PINS } from '../src/featured.js';
import { pickFeatured, pickFeaturedIndices, featuredDateKey, featuredDay, addDays, isDateKey, pinIndex, ROTATION_EPOCH, FEATURED_SLOTS } from '../src/rotation.js';
import { assessPair, relation, densest, addMonths, isBuzz } from '../scripts/featured-rules.mjs';
import { pairSummary, ALL_TIME } from '../src/pairings.js';

const data = JSON.parse(readFileSync(new URL('../src/topConnections.json', import.meta.url)));
const pk = (p) => Math.min(p.a.id, p.b.id) + '-' + Math.max(p.a.id, p.b.id);
const people = (pairs) => pairs.flatMap((p) => [p.a.id, p.b.id]);

/* the pool: unique pairs, stored in topConnections.json, only actor × director / actor × actor, two tags */
const ALLOWED = ['actor-director', 'actor-actor'];
const classic = FEATURED_POOL.filter((f) => f.tag === 'classic');
const buzz = FEATURED_POOL.filter((f) => f.tag === 'buzz');
assert.equal(classic.length + buzz.length, FEATURED_POOL.length, 'every pair is classic or buzz');
assert.ok(classic.length >= 10 && buzz.length >= 10, 'about 12 classic and 14+ buzz');
assert.equal(new Set(FEATURED_POOL.map(pk)).size, FEATURED_POOL.length, 'no duplicate pairs in the pool');
for (const f of FEATURED_POOL) {
  const name = f.a.name + ' × ' + f.b.name;
  assert.ok(Number.isInteger(f.a.id) && Number.isInteger(f.b.id) && f.a.id !== f.b.id, 'ids: ' + name);
  assert.ok(ALLOWED.includes(f.kind), 'pairing allowed: ' + name);
  const p = data.pairs.find((x) => pk(x) === pk(f));
  assert.ok(p, 'stored in topConnections.json: ' + name);
  /* the stored data agrees: 3+ films in the pair's own roles (any billing; top-5 billing was checked at curation) */
  assert.ok(pairSummary(p, ALL_TIME, f.kind).projects >= 3, 'three ' + f.kind + ' films: ' + name);
  const total = pairSummary(p, ALL_TIME, 'all').projects;
  if (f.tag === 'classic') assert.ok(total >= 6 && p.films.at(-1)[0] - p.films[0][0] >= 10, 'classic numbers: ' + name);
  else assert.ok(total >= 6 || densest(p.films.map((x) => x[0])).n >= 3, 'buzz depth: ' + name);
}
/* the last --refresh-buzz check found every buzz pair still qualifying */
if (data.buzz) for (const f of buzz) assert.ok(data.buzz.pairs.some((x) => pk(x) === pk(f)), 'still buzz at the last check: ' + f.a.name + ' × ' + f.b.name);
assert.deepEqual(FEATURED_PINS, [], 'no pins by default');

/* the rules (scripts/featured-rules.mjs) */
const film = (date, top5, dir, counted = true) => ({ title: 'F' + date, date, counted, top5, dir });
assert.equal(relation(film('2020-01-01', [1, 2], [3]), 1, 3), 'ad');
assert.equal(relation(film('2020-01-01', [1, 2], [3]), 1, 2), 'aa');
assert.equal(relation(film('2020-01-01', [1, 4, 5, 6, 7], [3]), 1, 2), null, 'billed sixth or lower: no relation');
assert.deepEqual(densest([2001, 2003, 2005, 2006, 2012]), { n: 3, from: 2001, to: 2005 }, "the earliest densest window");
assert.equal(densest([2001, 2003, 2006]).n, 2, 'a 5-year window is 5 calendar years');
assert.equal(addMonths('2026-12-14', -24), '2024-12-14');
const cameo = [2010, 2011, 2012].map((y) => film(y + '-05-01', [1], [], true)); // 2 never top-5
assert.equal(assessPair(1, 2, { years: [2010, 2011, 2012], films: cameo, today: '2026-12-14' }).kind, null, 'cameo-only pairs never qualify');
const streak = [film('2023-01-01', [1], [2]), film('2024-01-01', [1], [2]), film('2025-10-01', [1], [2]), film('2027-03-01', [1], [2], false)];
const st = assessPair(1, 2, { years: [2023, 2024, 2025], films: streak, today: '2026-12-14' });
assert.equal(st.kind, 'actor-director');
assert.ok(st.depth && !st.classicNumbers, 'density alone is enough for depth');
assert.equal(st.recent.date, '2027-03-01', 'an upcoming film counts as recent, votes or not');
assert.equal(assessPair(1, 2, { years: [2023, 2024, 2025], films: streak.slice(0, 3), today: '2028-12-14' }).recent, null, 'stale after 24 months');
const ok = { popularity: 3, profile_path: '/x.jpg' };
assert.ok(isBuzz(st, ok, ok));
assert.ok(!isBuzz(st, ok, { ...ok, popularity: 0.5 }), 'popularity threshold');
assert.ok(!isBuzz(st, ok, { ...ok, deathday: '2001-01-01' }), 'no buzz for the dead (archive releases)');
assert.ok(!isBuzz(st, ok, { ...ok, profile_path: null }), 'photo required');

/* dates */
assert.equal(featuredDateKey(new Date('2026-12-15T03:00:00Z')), '2026-12-14', 'New York is still on the 14th at 22:00');
assert.equal(featuredDateKey(new Date('2026-12-15T05:30:00Z')), '2026-12-15');
assert.equal(featuredDateKey(new Date('2026-07-01T03:59:00Z')), '2026-06-30', 'EDT is UTC-4');
assert.equal(addDays('2026-12-31', 1), '2027-01-01');
assert.equal(addDays('2026-03-01', -1), '2026-02-28');
assert.ok(isDateKey('2026-12-25') && !isDateKey('2026-13-45') && !isDateKey('tomorrow'));

/* same date, same three, same order */
const d0 = '2026-12-14';
assert.deepEqual(pickFeatured(d0, FEATURED_POOL), pickFeatured(d0, FEATURED_POOL));
assert.equal(pickFeatured(d0, FEATURED_POOL).length, 3);
assert.notDeepEqual(pickFeatured(d0, FEATURED_POOL), pickFeatured(addDays(d0, 1), FEATURED_POOL), 'consecutive days differ');

/* 60 days: 2 buzz then 1 classic, no person twice in a day, no pair on consecutive days, allowed pairings only */
let prev = null;
for (let i = 0; i < 60; i++) {
  const day = addDays(d0, i);
  const pick = pickFeatured(day, FEATURED_POOL);
  assert.deepEqual(pick.map((p) => p.tag), FEATURED_SLOTS, '2 buzz + 1 classic, in that order, on ' + day);
  assert.equal(new Set(people(pick)).size, 6, 'no person twice on ' + day);
  assert.ok(pick.every((p) => ALLOWED.includes(p.kind)), 'pairings on ' + day);
  if (prev) assert.ok(!pick.some((p) => prev.includes(p)), 'no repeat from the day before on ' + day);
  prev = pick;
}
/* uniform within a tag: over a year every buzz and every classic pair shows up */
const seen = new Set();
for (let i = 0; i < 365; i++) pickFeaturedIndices(addDays(d0, i), FEATURED_POOL).forEach((x) => seen.add(x));
assert.equal(seen.size, FEATURED_POOL.length, 'every pool pair appears within a year');
/* the chain is consistent across the epoch and for any start: yesterday's result is the one shown yesterday */
const y = pickFeaturedIndices(addDays(ROTATION_EPOCH, 5), FEATURED_POOL);
const t = pickFeaturedIndices(addDays(ROTATION_EPOCH, 6), FEATURED_POOL);
assert.ok(!t.some((i) => y.includes(i)));

/* fallback: too few buzz pairs after the exclusions -> classic fills the buzz slots */
const thin = [...classic, buzz[0], buzz[1]];
for (let i = 0; i < 30; i++) {
  const pick = pickFeatured(addDays(d0, i), thin);
  assert.equal(pick.length, 3);
  assert.equal(new Set(people(pick)).size, 6);
  assert.equal(pick[2].tag, 'classic', 'the last slot is always classic');
  assert.ok(pick.filter((p) => p.tag === 'buzz').length <= 2);
}
assert.ok(Array.from({ length: 30 }, (_, i) => pickFeatured(addDays(d0, i), thin)).some((p) => p[1].tag === 'classic'), 'a buzz slot does fall back to classic');
assert.equal(pickFeatured(d0, classic).length, 3, 'no buzz at all: three classics');

/* pins: by index and by ids (either order) take the first slot that day only; the rules still hold around them */
const pinDay = '2026-12-25';
const free = pickFeaturedIndices(pinDay, FEATURED_POOL);
const target = FEATURED_POOL.findIndex((f, i) => f.tag === 'classic' && !free.includes(i));
const byIndex = pickFeaturedIndices(pinDay, FEATURED_POOL, [{ date: pinDay, pair: target }]);
assert.equal(byIndex[0], target);
assert.deepEqual(byIndex.slice(1).map((i) => FEATURED_POOL[i].tag), ['buzz', 'classic'], 'after a pin: the next buzz slot, then classic');
assert.equal(new Set(people(byIndex.map((i) => FEATURED_POOL[i]))).size, 6);
const ids = [FEATURED_POOL[target].b.id, FEATURED_POOL[target].a.id];
assert.deepEqual(pickFeaturedIndices(pinDay, FEATURED_POOL, [{ date: pinDay, pair: ids }]), byIndex);
assert.deepEqual(pickFeaturedIndices('2026-12-20', FEATURED_POOL, [{ date: pinDay, pair: target }]), pickFeaturedIndices('2026-12-20', FEATURED_POOL));
assert.equal(pinIndex(FEATURED_POOL, [1, 2]), -1, 'a pin outside the pool is ignored');
assert.deepEqual(pickFeaturedIndices(pinDay, FEATURED_POOL, [{ date: pinDay, pair: [1, 2] }]), free);
assert.ok(!pickFeaturedIndices(addDays(pinDay, 1), FEATURED_POOL, [{ date: pinDay, pair: target }]).includes(target), 'the day after a pin avoids it');

/* ?date: honoured only when the caller says it is a dev build */
const now = new Date('2026-12-14T17:00:00Z');
assert.equal(featuredDay('?date=2027-01-05', true, now), '2027-01-05');
assert.equal(featuredDay('?date=2027-01-05', false, now), '2026-12-14', 'production ignores ?date');
assert.equal(featuredDay('?date=nonsense', true, now), '2026-12-14');

console.log('featured tests passed');
