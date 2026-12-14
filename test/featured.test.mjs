/* Daily Featured connections: the pool (src/featured.js) and the rotation (src/rotation.js). Plain node:assert. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEATURED_POOL, FEATURED_PINS } from '../src/featured.js';
import { pickFeatured, pickFeaturedIndices, featuredDateKey, addDays, isDateKey, pinIndex, ROTATION_EPOCH } from '../src/rotation.js';
import { pairSummary, ALL_TIME } from '../src/pairings.js';

const data = JSON.parse(readFileSync(new URL('../src/topConnections.json', import.meta.url)));
const pk = (p) => Math.min(p.a.id, p.b.id) + '-' + Math.max(p.a.id, p.b.id);
const people = (pairs) => pairs.flatMap((p) => [p.a.id, p.b.id]);

/* the pool: unique pairs, stored in topConnections.json, kind matching the data */
assert.ok(FEATURED_POOL.length >= 20, 'pool has ~30 pairs');
assert.equal(new Set(FEATURED_POOL.map(pk)).size, FEATURED_POOL.length, 'no duplicate pairs in the pool');
for (const f of FEATURED_POOL) {
  assert.ok(Number.isInteger(f.a.id) && Number.isInteger(f.b.id) && f.a.id !== f.b.id, 'ids: ' + f.a.name + ' × ' + f.b.name);
  const p = data.pairs.find((x) => pk(x) === pk(f));
  assert.ok(p, 'stored in topConnections.json: ' + f.a.name + ' × ' + f.b.name);
  const s = pairSummary(p, ALL_TIME, 'all');
  assert.ok(s.projects >= 2, 'counts: ' + f.a.name);
  const kind = s.roles.map((r) => r.replace('Actress', 'Actor').toLowerCase()).sort().join('-');
  assert.equal(f.kind, kind, 'kind of ' + f.a.name + ' × ' + f.b.name);
}
for (const name of ['Jason Schwartzman', 'Thelma Schoonmaker', 'Johnny Depp']) assert.ok(FEATURED_POOL.some((f) => f.a.name === name || f.b.name === name), 'kept: ' + name);
assert.deepEqual(FEATURED_PINS, [], 'no pins by default');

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

/* 60 days: no person twice in a day, no pair on consecutive days, at least two role pairings */
let prev = null;
for (let i = 0; i < 60; i++) {
  const day = addDays(d0, i);
  const pick = pickFeatured(day, FEATURED_POOL);
  assert.equal(pick.length, 3, day);
  assert.equal(new Set(people(pick)).size, 6, 'no person twice on ' + day);
  assert.ok(new Set(pick.map((p) => p.kind)).size >= 2, 'two pairings on ' + day);
  if (prev) {
    assert.ok(!pick.some((p) => prev.includes(p)), 'no repeat from the day before on ' + day);
    assert.notDeepEqual(pick, prev, 'consecutive days differ: ' + day);
  }
  prev = pick;
}
/* the chain is consistent across the epoch and for any start: yesterday's result is the one shown yesterday */
const y = pickFeaturedIndices(addDays(ROTATION_EPOCH, 5), FEATURED_POOL);
const t = pickFeaturedIndices(addDays(ROTATION_EPOCH, 6), FEATURED_POOL);
assert.ok(!t.some((i) => y.includes(i)));

/* pins: by index and by ids (either order) take the first slot that day only; the rules still hold around them */
const pinDay = '2026-12-25';
const free = pickFeaturedIndices(pinDay, FEATURED_POOL);
const target = FEATURED_POOL.findIndex((_, i) => !free.includes(i));
const byIndex = pickFeaturedIndices(pinDay, FEATURED_POOL, 3, [{ date: pinDay, pair: target }]);
assert.equal(byIndex[0], target);
assert.equal(new Set(people(byIndex.map((i) => FEATURED_POOL[i]))).size, 6);
const ids = [FEATURED_POOL[target].b.id, FEATURED_POOL[target].a.id];
assert.deepEqual(pickFeaturedIndices(pinDay, FEATURED_POOL, 3, [{ date: pinDay, pair: ids }]), byIndex);
assert.deepEqual(pickFeaturedIndices('2026-12-20', FEATURED_POOL, 3, [{ date: pinDay, pair: target }]), pickFeaturedIndices('2026-12-20', FEATURED_POOL));
assert.equal(pinIndex(FEATURED_POOL, [1, 2]), -1, 'a pin outside the pool is ignored');
assert.deepEqual(pickFeaturedIndices(pinDay, FEATURED_POOL, 3, [{ date: pinDay, pair: [1, 2] }]), free);
/* the day after a pin still avoids the pinned pair */
assert.ok(!pickFeaturedIndices(addDays(pinDay, 1), FEATURED_POOL, 3, [{ date: pinDay, pair: target }]).includes(target));

/* a pool where every pair has one kind: still 3 pairs, rule relaxed */
const mono = FEATURED_POOL.filter((f) => f.kind === 'composer-director');
assert.equal(pickFeatured(d0, mono).length, 3);

console.log('featured tests passed');
