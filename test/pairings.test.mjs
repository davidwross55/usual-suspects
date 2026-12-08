/* The one counting rule, role pairings, URL state and the filter sentence (src/pairings.js). Plain node:assert. */
import assert from 'node:assert/strict';
import {
  BIT, filmRoles, pairBits, classifyFilm, isShort, isCountedCast, isCountedCrew, summarize, rankPairs, pairSummary,
  connectionWindows, PAIRINGS, pairingById, sentence, connectorFor, pairFilm, countsFor, parseTopParams, serializeTopParams,
} from '../src/pairings.js';
import { indexProfile, projectsWith, rankedConnections } from '../src/model.js';

const cast = (id, order, extra = {}) => ({ id, order, character: 'X', gender: 2, ...extra });
const crew = (id, job) => ({ id, job });

/* ---- excluded credit types ---- */
assert.equal(isCountedCast({ character: 'Mills' }), true);
assert.equal(isCountedCast({ character: 'Self' }), false);
assert.equal(isCountedCast({ character: 'Himself - Host' }), false);
assert.equal(isCountedCast({ character: 'Tyler (archive footage)' }), false);
assert.equal(isCountedCast({ character: 'Brad Pitt (uncredited)' }), false);
assert.equal(isCountedCast({ character: '' }), true, 'a blank character is still a credited cast entry');
assert.equal(isCountedCrew({ job: 'Editor' }), true);
assert.equal(isCountedCrew({ job: 'Producer' }), false, 'only key crew jobs count');
assert.equal(isCountedCrew({ job: 'Casting' }), false);

/* One film: director 1 (and co-director 9), actors 2 (lead), 3 (actress), 4 (billed 40th), composer 5 (original
   music), 6 ("Music"), editor 7, a Self cameo 8, an uncredited cameo 10, a producer 11. */
const film = {
  runtime: 120,
  credits: {
    cast: [cast(2, 0), cast(3, 1, { gender: 1 }), cast(4, 40), cast(8, 2, { character: 'Himself' }), cast(10, 3, { character: 'Bartender (uncredited)' })],
    crew: [crew(1, 'Director'), crew(9, 'Director'), crew(5, 'Original Music Composer'), crew(6, 'Music'), crew(7, 'Editor'), crew(11, 'Producer')],
  },
};
{
  const r = filmRoles(film);
  assert.deepEqual([...r.keys()].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 9], 'no Self, no uncredited, no producer');
  const R = (id) => r.get(id).roles;
  assert.equal(pairBits(R(1), R(2)), BIT.ALL | BIT.AD_B, 'director + lead: any two people, and actors + directors (b acted)');
  assert.equal(pairBits(R(2), R(4)), BIT.ALL | BIT.AA, 'billing never matters: the 40th-billed actor pairs with the lead');
  assert.equal(pairBits(R(1), R(4)), BIT.ALL | BIT.AD_B);
  assert.equal(pairBits(R(1), R(5)), BIT.ALL | BIT.DC_A, 'director + original-music composer');
  assert.equal(pairBits(R(1), R(6)), BIT.ALL | BIT.DC_A, 'a "Music" credit is a composer too (one rule)');
  assert.equal(pairBits(R(1), R(9)), BIT.ALL, 'co-directors: any two people, no role pairing');
  assert.equal(pairBits(R(5), R(7)), BIT.ALL, 'composer + editor: any two people only');
  const pairs = classifyFilm(film);
  assert.equal(pairs.get('3-4').la, 'Actress', 'display roles are gendered');
  assert.equal(pairs.has('1-8') || pairs.has('1-10') || pairs.has('1-11'), false, 'Self, uncredited and producers never pair');
  assert.deepEqual([...classifyFilm(film, (id) => id === 7).keys()].sort(), ['1-7', '2-7', '3-7', '4-7', '5-7', '6-7', '7-9'], 'anchor: only pairs with a seed');
}
/* a director who also acts: with a co-star, both role pairings */
{
  const r = filmRoles({ credits: { cast: [cast(10, 0), cast(11, 1)], crew: [crew(10, 'Director')] } });
  assert.equal(pairBits(r.get(10).roles, r.get(11).roles), BIT.ALL | BIT.AD_B | BIT.AA);
}

/* ---- the pair drawer's per-film check: same classification, roles as credited ---- */
{
  const f = pairFilm(film, 1, 2);
  assert.equal(f.bits, BIT.ALL | BIT.AD_B, 'same bits as classifyFilm (oriented to the lower id)');
  assert.deepEqual(f.roles, { 1: ['Director'], 2: ['as X'] });
  assert.deepEqual(f.kinds, { 1: ['Director'], 2: ['Actor'] });
  assert.equal(pairFilm(film, 1, 10), null, 'an uncredited cameo is not a shared project');
  assert.equal(pairFilm(film, 1, 8), null, 'nor is a Self appearance');
  assert.equal(pairFilm({ ...film, runtime: 12 }, 1, 2), null, 'nor a short');
  assert.equal(countsFor(f.bits, 'actor-director'), true);
  assert.equal(countsFor(f.bits, 'director-composer'), false);
  assert.equal(countsFor(f.bits, 'all'), true);
}

/* ---- shorts ---- */
assert.equal(isShort({ runtime: 22 }), true);
assert.equal(isShort({ runtime: 40 }), false);
assert.equal(isShort({ runtime: 0 }), false, 'unknown runtime is kept');
assert.equal(classifyFilm({ ...film, runtime: 13 }).size, 0, 'a short counts for no pair');

/* ---- the counting function: sequels separately, franchise units for ties ---- */
{
  const s = summarize([{ year: 2001, unit: 'c1' }, { year: 2002, unit: 'c1' }, { year: 2004, unit: 'f3' }]);
  assert.deepEqual(s, { projects: 3, distinct: 2, first: 2001, last: 2004 }, 'two sequels are two projects, one franchise unit');
  assert.deepEqual(summarize([{ first: 2019, last: 2023, unit: 't7' }]), { projects: 1, distinct: 1, first: 2019, last: 2023 }, 'a series spanning years is one project');
}

/* ---- the profile uses the same rule: TV once, shorts and uncredited root credits never count ---- */
{
  const P = (id, name, role = 'as X') => [id, name, null, role, 2];
  const mk = (id, kind, d, extra = {}) => ({ id, kind, title: id, d, ppl: [P(5, 'Pal')], collection: null, companies: [], lanes: { cast: [], dir: [], wri: [], dp: [], mu: [] }, ...extra });
  const prof = indexProfile({ id: 1, name: 'Root', works: [
    mk('m1', 'film', 2001),
    mk('m2', 'film', 2003, { collection: { id: 9, name: 'Saga Collection' } }),
    mk('m3', 'film', 2004, { collection: { id: 9, name: 'Saga Collection' } }),
    mk('t1', 'tv', 2010, { seasons: [{ n: 1 }, { n: 2 }] }), // one series, however many seasons
    mk('m4', 'film', 2012, { counts: false }), // a short, or the root uncredited
  ] });
  const vis = new Set(prof.works.map((w) => w.id));
  const groups = projectsWith(prof, 5, vis);
  assert.deepEqual(groups.map((g) => g.key), ['m1', 'm2', 'm3', 't1'], 'sequels separate, the series once, the uncounted work left out');
  const r = rankedConnections(prof, vis)[0];
  assert.deepEqual([r.projects, r.distinct, r.first, r.last], [4, 3, 2001, 2010], 'same summarize() as the homepage');
}

/* ---- ranking and role pairings on stored pairs ---- */
{
  const W = Object.fromEntries(connectionWindows(2026).map((w) => [w.id, w]));
  const A = { id: 1, name: 'Dee Rector' };
  const B = { id: 2, name: 'Act Tress', g: 1 };
  const AD = BIT.ALL | BIT.AD_B; // a directed, b acted
  const pair = { a: A, b: B, r: ['Director', 'Actress'], films: [[1990, 0, AD], [1995, 0, AD], [1998, 0, BIT.ALL], [2001, 0, BIT.ALL]] };
  const all = pairSummary(pair, W.all, 'all');
  assert.deepEqual([all.projects, all.a.name, ...all.roles], [4, 'Dee Rector', 'Director', 'Actress']);
  const ad = rankPairs([pair], W.all, 'actor-director');
  assert.deepEqual([ad[0].projects, ad[0].a.name, ...ad[0].roles], [2, 'Act Tress', 'Actress', 'Director'], 'the actor comes first');
  assert.equal(rankPairs([pair], W['2000s'], 'actor-director').length, 0, 'below 2 in the era: no row');
  assert.equal(rankPairs([pair], W.all, 'actor-actor').length, 0);
}

/* ---- URL state ---- */
{
  const eras = connectionWindows(2026).map((w) => w.id);
  const q = (s) => new URLSearchParams(s);
  assert.deepEqual(parseTopParams(q(''), eras), { decade: 'all', pairing: 'all' });
  assert.deepEqual(parseTopParams(q('decade=1990s&pairing=actor-actor'), eras), { decade: '1990s', pairing: 'actor-actor' });
  assert.deepEqual(parseTopParams(q('decade=1890s&pairing=grips'), eras), { decade: 'all', pairing: 'all' }, 'invalid values fall back');
  assert.deepEqual(parseTopParams(q('decade=latest'), eras), { decade: 'all', pairing: 'all' }, 'old Latest links fall back');
  assert.equal(serializeTopParams({ decade: 'all', pairing: 'all' }), '#/', 'defaults omitted');
  assert.equal(serializeTopParams({ decade: '1990s', pairing: 'all' }), '#/?decade=1990s');
  assert.equal(serializeTopParams({ decade: 'all', pairing: 'director-composer' }), '#/?pairing=director-composer');
  assert.equal(serializeTopParams({ decade: '2020s', pairing: 'actor-director' }), '#/?decade=2020s&pairing=actor-director');
  const round = { decade: '1970s', pairing: 'actor-actor' };
  assert.deepEqual(parseTopParams(q(serializeTopParams(round).slice(3)), eras), round, 'round trip');
}

/* ---- the filter sentence ---- */
{
  const W = Object.fromEntries(connectionWindows(2026).map((w) => [w.id, w]));
  assert.deepEqual(PAIRINGS.map((p) => [p.id, p.phrase]), [['all', 'all cast & crew'], ['actor-director', 'actors + directors'], ['actor-actor', 'actors + actors'], ['director-composer', 'directors + composers']]);
  assert.deepEqual(connectionWindows(2026).map((w) => w.phrase), ['all time', '2020s', '2010s', '2000s', '1990s', '1980s', '1970s', '1960s'], 'era options carry no preposition');
  assert.equal(connectorFor('all'), 'of', 'all time -> "of"');
  for (const w of connectionWindows(2026).slice(1)) assert.equal(connectorFor(w.id), 'in the', w.id + ' -> "in the"');
  assert.equal(sentence(pairingById('actor-director'), W['1990s']), 'Most projects together between actors + directors in the 1990s');
  assert.equal(sentence(pairingById('all'), W.all), 'Most projects together between all cast & crew of all time');
  assert.equal(sentence(pairingById('director-composer'), W['1990s']), 'Most projects together between directors + composers in the 1990s');
  for (const p of PAIRINGS) for (const w of Object.values(W)) assert.ok(!sentence(p, w).endsWith('.'), 'no period');
}

console.log('pairing classification tests passed');
