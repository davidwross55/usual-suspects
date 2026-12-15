/* "Assemble the crew": rules (src/crew.js) and the data layer (src/crewData.js) against a fake TMDB. node:assert. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  WEIGHTS, slotsFor, anchorKind, collaborators, rankRole, validatePick, bonusAnswer, scoreCrew, benchmarkPicks,
  percentOf, dailyAnchor, dailyEligible, crewNumber, decoyCandidates, bonusOptions, shareText, CREW_EPOCH,
} from '../src/crew.js';
import { crewData } from '../src/crewData.js';

/* ---------- a small anchor: director 1; actors 10-19; composer 30, 31; cinematographer 40 ---------- */
const roles = (...r) => new Set(r);
const film = (id, people) => ({ id, title: 'F' + id, year: 1990 + id, poster: null, people: new Map([[1, roles('Director')], ...people]) });
const films = [];
/* actor 10 in 14 films (cap test), 11..15 in 7..3, 16 in 2 films (deep cut candidate), 17 in 1 film; 18 only as crew */
for (let i = 0; i < 14; i++) films.push(film(100 + i, [[10, roles('Actor')], [30, roles('Composer')], [40, roles('Cinematographer')]]));
[[11, 7], [12, 6], [13, 5], [14, 4], [15, 3], [16, 2], [17, 1]].forEach(([pid, n]) => {
  for (let i = 0; i < n; i++) films[i].people.set(pid, roles('Actor'));
});
films[0].people.set(18, roles('Editor'));
films[1].people.set(31, roles('Composer'));
const anchor = { id: 1, films, allFilmIds: new Set([...films.map((f) => f.id), 999]) };
const names = new Map([[10, 'Ten'], [11, 'Eleven'], [12, 'Twelve'], [13, 'Thirteen'], [14, 'Fourteen'], [15, 'Fifteen'], [16, 'Sixteen'], [17, 'Seventeen'], [30, 'Comp'], [31, 'Comp B'], [40, 'Dop']]);
const collab = collaborators(anchor);
const slots = slotsFor('director');

/* modes */
assert.equal(anchorKind('Directing'), 'director');
assert.equal(anchorKind('Acting'), 'actor');
assert.equal(anchorKind('Sound'), null);
assert.deepEqual(slots.map((s) => s.kind), ['actor', 'actor', 'actor', 'composer', 'dp', 'actor', 'actor', 'actor']);
assert.ok(!slots.some((s) => s.pos === 4), 'the anchor sits in the center');
assert.deepEqual(slotsFor('actor').map((s) => s.kind).sort(), ['composer', 'costar', 'costar', 'costar', 'costar', 'costar', 'director', 'dp']);

/* ranking */
assert.equal(collab.get(10).projects, 14);
assert.deepEqual(rankRole(collab, 'Actor', names).slice(0, 3).map((p) => p.id), [10, 11, 12]);
assert.equal(bonusAnswer(collab, 'Composer', names).id, 30);
assert.equal(bonusAnswer(collab, 'Cinematographer', names).id, 40);
assert.equal(bonusAnswer(collaborators({ id: 1, films: films.slice(0, 1) }), 'Composer', names), null, 'a bonus answer needs 2+ films in the role');

/* role validation and duplicates */
const actorSlot = slots[0];
const ctx = { anchor, collab, anchorName: 'Anchor' };
assert.equal(validatePick(actorSlot, 11, ctx), null);
assert.match(validatePick(actorSlot, 18, ctx), /Not credited as an actor on any film they share/);
assert.match(validatePick(actorSlot, 30, ctx), /Not credited as an actor/);
assert.match(validatePick(actorSlot, 77, ctx), /No film together/);
assert.match(validatePick(actorSlot, 1, ctx), /the anchor/);
assert.match(validatePick(actorSlot, 11, { ...ctx, crew: [11] }), /Already in your crew/);
const dirSlot = slotsFor('actor').find((s) => s.kind === 'director');
const actorAnchor = { id: 10, films };
assert.equal(validatePick(dirSlot, 1, { anchor: actorAnchor, collab: collaborators(actorAnchor), anchorName: 'Ten' }), null);
assert.match(validatePick(dirSlot, 11, { anchor: actorAnchor, collab: collaborators(actorAnchor), anchorName: 'Ten' }), /Didn’t direct/);

/* scoring: base cap 10, deep cut, bonus decoy 0, skip 0 */
const top = rankRole(collab, 'Actor', names).slice(0, WEIGHTS.deepCutTop).map((p) => p.id); // 10..14
const answers = { composer: 30, dp: 40 };
const picks = { 0: 10, 1: 11, 2: 16, 3: 31, 5: null, 6: 12, 7: 13, 8: 17 };
const none = scoreCrew({ slots, picks, collab, topActors: top, answers });
const at = (r, pos) => r.slots.find((x) => x.pos === pos);
assert.equal(at(none, 0).base, 10, '14 projects cap at 10');
assert.equal(at(none, 1).base, 7);
assert.equal(at(none, 2).deepCut, WEIGHTS.deepCut, 'outside the top 5 with 2 films: deep cut');
assert.equal(at(none, 8).deepCut, 0, 'outside the top 5 with 1 film: no deep cut');
assert.equal(at(none, 0).deepCut, 0, 'top 5: no deep cut');
assert.equal(at(none, 3).correct, false);
assert.equal(at(none, 3).points, 0, 'a decoy scores 0');
assert.equal(at(none, 5).skipped, true);
assert.equal(at(none, 5).points, 0, 'a skip scores 0');
assert.equal(none.total, 10 + 7 + (2 + 2) + 6 + 5 + 1);
const right = scoreCrew({ slots, picks: { ...picks, 3: 30 }, collab, topActors: top, answers });
assert.equal(at(right, 3).points, 10, 'a right bonus pick scores its base points (capped)');

/* hidden links: capped per pair, counted once per pair, decoys and skips never link */
const shared = { '10-11': [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }], '11-12': [{ id: 6 }], '11-31': [{ id: 7 }, { id: 8 }] };
const links = (a, b) => shared[Math.min(a, b) + '-' + Math.max(a, b)] || [];
const linked = scoreCrew({ slots, picks, collab, topActors: top, answers, links });
assert.deepEqual(linked.links.map((l) => [l.a, l.b, l.points]), [[10, 11, 3], [11, 12, 1]], 'cap 3 per pair; the decoy (31) links nothing');
assert.equal(linked.links[0].films.length, 3, 'receipts: the films that scored');
assert.equal(linked.total, none.total + 4);
assert.ok(at(linked, 0).linked && at(linked, 1).linked && !at(linked, 3).linked);

/* benchmark: the top per slot, no one twice, bonus = the answer */
const bench = benchmarkPicks(slots, collab, names);
assert.deepEqual([0, 1, 2, 6, 7, 8].map((p) => bench[p]), [10, 11, 12, 13, 14, 15]);
assert.equal(bench[3], 30);
assert.equal(bench[5], 40);
const bs = scoreCrew({ slots, picks: bench, collab, topActors: top, answers });
assert.equal(at(bs, 8).deepCut, WEIGHTS.deepCut, 'the 6th actor is outside the top 5');
assert.equal(percentOf(50, 40), 125);
assert.equal(percentOf(0, 0), 100);

/* daily anchor: same date, same anchor; a full deal before any repeat; no repeat across deals; eligibility */
const list = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, name: 'D' + i }));
const day = (n) => new Date(Date.parse(CREW_EPOCH + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
assert.deepEqual(dailyAnchor('2027-01-05', list), dailyAnchor('2027-01-05', list));
assert.equal(crewNumber(CREW_EPOCH), 1);
assert.equal(crewNumber(day(9)), 10);
for (let deal = 0; deal < 6; deal++) {
  const seen = new Set(Array.from({ length: 7 }, (_, i) => dailyAnchor(day(deal * 7 + i), list).id));
  assert.equal(seen.size, 7, 'every director once per deal');
}
for (let n = 1; n < 60; n++) assert.notEqual(dailyAnchor(day(n), list).id, dailyAnchor(day(n - 1), list).id, 'never the same anchor two days running');
assert.ok(dailyEligible({ actors: 6, composers: 1, dps: 1 }));
assert.ok(!dailyEligible({ actors: 5, composers: 1, dps: 1 }) && !dailyEligible({ actors: 9, composers: 0, dps: 1 }) && !dailyEligible({ actors: 9, composers: 1, dps: 0 }));
const data = JSON.parse(readFileSync(new URL('../src/crewData.json', import.meta.url)));
assert.ok(data.daily.length >= 50, 'the daily list is built');
assert.ok(data.daily.some((d) => d.id === dailyAnchor('2026-12-15', data.daily).id));
assert.ok(data.composers.length >= 50 && data.dps.length >= 50, 'decoy pools are built');

/* decoys: same era, never anyone who worked with the anchor, seeded order */
const pool = [
  { id: 30, name: 'Comp', from: 1990, to: 2010, n: 20 },
  { id: 50, name: 'Era', from: 1985, to: 2015, n: 12 },
  { id: 51, name: 'Old', from: 1940, to: 1965, n: 30 },
  { id: 52, name: 'Era 2', from: 1992, to: 2020, n: 8 },
  { id: 53, name: 'Era 3', from: 1995, to: 2005, n: 9 },
];
const cands = decoyCandidates(pool, { from: 1990, to: 2010 }, new Set(collab.keys()), 's');
assert.ok(!cands.some((c) => c.id === 30), 'a collaborator is never a decoy');
assert.ok(!cands.some((c) => c.id === 51), 'other eras are left out');
assert.deepEqual(cands, decoyCandidates(pool, { from: 1990, to: 2010 }, new Set(collab.keys()), 's'));
const opts = bonusOptions(30, [50, 52, 53], 'seed');
assert.deepEqual([...opts].sort(), [30, 50, 52, 53]);
assert.deepEqual(opts, bonusOptions(30, [50, 52, 53], 'seed'), 'same seed, same order');

/* ---------- the data layer against a fake TMDB ---------- */
const credit = (id, votes = 500, extra = {}) => ({ id, title: 'M' + id, release_date: '2001-01-01', vote_count: votes, genre_ids: [], poster_path: null, ...extra });
const FAKE = {
  '/person/1/movie_credits': { cast: [], crew: [{ ...credit(900), job: 'Director' }, { ...credit(999, 3), job: 'Director' }] },
  /* A and B share 900 (the anchor's), 999 (the anchor's, few votes), 901-905; 906 is a short; 907 a documentary */
  '/person/2/movie_credits': { cast: [900, 999, 901, 902, 903, 904, 905, 906].map((i) => ({ ...credit(i), character: 'X' })).concat([{ ...credit(907, 500, { genre_ids: [99] }), character: 'X' }]), crew: [] },
  '/person/3/movie_credits': { cast: [900, 999, 901, 902, 903, 904, 905, 906, 907].map((i) => ({ ...credit(i), character: 'Y' })), crew: [] },
  /* C shares only uncredited or Self appearances with A */
  '/person/4/movie_credits': { cast: [{ ...credit(901), character: 'Waiter (uncredited)' }, { ...credit(902), character: 'Himself' }], crew: [] },
  '/person/60/movie_credits': { cast: [], crew: [{ ...credit(999), job: 'Original Music Composer' }] }, // worked with the anchor on a low-vote film
  '/person/61/movie_credits': { cast: [], crew: [{ ...credit(950), job: 'Original Music Composer' }] },
  '/person/62/movie_credits': { cast: [], crew: [{ ...credit(951), job: 'Original Music Composer' }] },
  '/person/63/movie_credits': { cast: [], crew: [{ ...credit(952), job: 'Original Music Composer' }] },
};
for (let i = 900; i < 960; i++) FAKE['/movie/' + i] = { id: i, runtime: i === 906 ? 12 : 100 };
const fake = async (path) => {
  if (!(path in FAKE)) throw new Error('404 ' + path);
  return FAKE[path];
};
const D = crewData(fake, { today: '2026-12-15' });
const fakeAnchor = { id: 1, allFilmIds: new Set([900, 999]) };
const hl = await D.hiddenLinks([2, 3, 4], fakeAnchor);
assert.deepEqual(hl.get('2-3').map((f) => f.id).sort(), [901, 902, 903], 'never a film the anchor was part of (any votes); max 3');
const hl9 = await D.hiddenLinks([2, 3], fakeAnchor, 9);
assert.deepEqual(hl9.get('2-3').map((f) => f.id).sort(), [901, 902, 903, 904, 905], 'no shorts, no documentaries');
assert.deepEqual(hl.get('2-4'), [], 'uncredited and Self credits never link');
const dec = await D.decoys([{ id: 60, name: 'Sneaky', from: 1990, to: 2010, n: 50 }, { id: 61, name: 'A', from: 1990, to: 2010, n: 40 }, { id: 62, name: 'B', from: 1990, to: 2010, n: 30 }, { id: 63, name: 'C', from: 1990, to: 2010, n: 20 }], { ...fakeAnchor, from: 1990, to: 2010 }, new Map(), 'x');
assert.deepEqual(dec.map((d) => d.id).sort(), [61, 62, 63], 'a decoy who shares any film with the anchor (even a low-vote one) is dropped');

/* share: no names, the 3x3 grid, amber center */
const text = shareText({ number: 12, total: linked.total, percent: 84, result: linked });
const lines = text.split('\n');
assert.equal(lines[0], 'Usual Suspects Crew #12 / ' + linked.total + ' pts / 84%');
assert.equal(lines.length, 4);
assert.equal([...lines[2]][1], '🟧');
assert.ok(lines.slice(1).every((l) => [...l].length === 3));
assert.ok(![...names.values()].some((n) => text.includes(n)), 'no names in the share text');
assert.equal([...lines[1]][2], '⭐', 'a deep cut earns a star');
assert.equal([...lines[2]][0], '⬜', 'a decoy is a miss');

console.log('crew tests passed');
