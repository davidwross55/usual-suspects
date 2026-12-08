/* Role-pair classification and counting (src/pairings.js). Plain node:assert. */
import assert from 'node:assert/strict';
import { BIT, filmRoles, pairBits, classifyFilm, isShort, rankPairs, connectionWindows, PAIRINGS } from '../src/pairings.js';

const cast = (id, order, extra = {}) => ({ id, order, character: 'X', gender: 2, ...extra });
const crew = (id, job) => ({ id, job });

/* One film: Director 1 (and co-director 9), top-billed 2 and 3, low-billed 4, Original Music Composer 5,
   "Music" 6, Editor 7, a Self cameo 8. */
const film = {
  runtime: 120,
  credits: {
    cast: [cast(2, 0), cast(3, 1, { gender: 1 }), cast(4, 10), cast(8, 2, { character: 'Himself' })],
    crew: [crew(1, 'Director'), crew(9, 'Director'), crew(5, 'Original Music Composer'), crew(6, 'Music'), crew(7, 'Editor')],
  },
};

{
  const r = filmRoles(film);
  assert.deepEqual([...r.dir].sort(), [1, 9]);
  assert.deepEqual([...r.actor].sort(), [2, 3], 'top-billed = order <= RULES.topBilledOrder (4); Self is never cast');
  assert.deepEqual([...r.comp], [5], 'composer = Original Music Composer only');
  assert.equal(r.other.get(3), 'Actress', 'the original rule genders cast');
  assert.equal(r.other.get(6), 'Composer', 'the original rule still counts the "Music" job');
  assert.equal(r.other.has(8), false, 'Self/archive roles are dropped');

  assert.equal(pairBits(r, 1, 2), BIT.ALL_A | BIT.AD_B, 'director + top-billed actor: ALL and Actor + Director (b is the actor)');
  assert.equal(pairBits(r, 2, 3), BIT.AA, 'two top-billed actors: Actor + Actor only (no director in the pair)');
  assert.equal(pairBits(r, 1, 4), BIT.ALL_A, 'a low-billed actor counts for ALL, not for Actor + Director');
  assert.equal(pairBits(r, 1, 5), BIT.ALL_A | BIT.DC_A, 'director + original-music composer');
  assert.equal(pairBits(r, 1, 6), BIT.ALL_A, 'a "Music" credit counts for ALL only');
  assert.equal(pairBits(r, 1, 7), BIT.ALL_A, 'editor: ALL only');
  assert.equal(pairBits(r, 1, 9), 0, 'co-directors are not a pair');
  assert.equal(pairBits(r, 2, 4), 0, 'a top-billed and a low-billed actor are not an Actor + Actor pair');
  assert.equal(pairBits(r, 2, 2), 0, 'a pair is two different people');
  assert.equal(pairBits(r, 5, 6), 0, 'two composers are no pairing');

  const pairs = classifyFilm(film);
  assert.equal(pairs.get('1-2').bits, BIT.ALL_A | BIT.AD_B);
  assert.equal(pairs.get('2-3').bits, BIT.AA);
  assert.equal(pairs.get('1-3').other, 'Actress');
  assert.equal(pairs.has('1-9'), false);
  assert.equal(pairs.has('1-8'), false, 'no Self pairs');
  assert.equal(pairs.has('2-4'), false);
}

/* A director who also stars (Eastwood in Unforgiven): with a top-billed co-star they are both Actor + Director
   and Actor + Actor; the original rule's "other" must not be a director. */
{
  const f = { credits: { cast: [cast(10, 0), cast(11, 1)], crew: [crew(10, 'Director')] } };
  const r = filmRoles(f);
  assert.equal(pairBits(r, 10, 11), BIT.ALL_A | BIT.AD_B | BIT.AA);
}

/* Shorts: runtime known and under 40 minutes. */
assert.equal(isShort({ runtime: 22 }), true);
assert.equal(isShort({ runtime: 40 }), false);
assert.equal(isShort({ runtime: 0 }), false, 'unknown runtime is kept');

/* Counting: a pair counts only the films of the chosen pairing; rows list the first role first. */
{
  const W = Object.fromEntries(connectionWindows(2026).map((w) => [w.id, w]));
  const A = { id: 1, name: 'Dee Rector' };
  const B = { id: 2, name: 'Act Tress', g: 1 };
  const AD = BIT.AD_B | BIT.ALL_A; // a directs, b is top-billed
  const pairs = [{ a: A, b: B, other: 'Actress', films: [[1990, 0, AD], [1995, 0, AD], [1998, 0, BIT.ALL_A], [2001, 0, BIT.ALL_A]] }];
  const all = rankPairs(pairs, W.all, 'all');
  assert.equal(all[0].projects, 4);
  assert.deepEqual([all[0].a.name, ...all[0].roles], ['Dee Rector', 'Director', 'Actress']);
  const ad = rankPairs(pairs, W.all, 'actor-director');
  assert.equal(ad[0].projects, 2, 'Actor + Director counts only the films where she was top-billed');
  assert.deepEqual([ad[0].a.name, ...ad[0].roles], ['Act Tress', 'Actress', 'Director'], 'the actor comes first');
  assert.equal(rankPairs(pairs, W['2000s'], 'actor-director').length, 0, 'below 2 in the window: no row');
  assert.equal(rankPairs(pairs, W.all, 'actor-actor').length, 0);
  assert.deepEqual(PAIRINGS.map((p) => p.id), ['all', 'actor-director', 'actor-actor', 'director-composer']);
}

console.log('pairing classification tests passed');
