/* "Assemble the crew": rules (src/crew.js) and the data layer (src/crewData.js) against a fake TMDB. node:assert. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  WEIGHTS, WELL_KNOWN, FLEX_ROLES, slotsFor, anchorKind, boardRoles, collaborators, rankRole, candidates, placePick,
  placedRole, pickMessage, mainJob, isMiss, missPoints, MISS_CAP, livePoints, scoreCrew, liveTotal, breakdown, connectorsFor,
  benchmarkPicks, franchiseOf, BENCH_PER_COLLECTION, THIN_BENCH, percentOf, nextHint, hintCostAt, sharedFilms, knownForVotes, wellKnownScore, isWellKnown, quantiles,
  below, dailyAnchor, dailyEligible, playAgainAnchor, crewNumber, shareText, resultMeta, CREW_EPOCH, DAILY_MIN_BENCH,
  SHARE_URL, PLAY_ROUTES, gameRoute, playHash, LEVELS, levelOf, hintPoints, knownFor, closestOf, reconcile, TIER1, isTier1, RANK_PER_COLLECTION,
  POPULAR, gateCounts, playEligible, ineligibleReason, suggestAnchors, MAX_SCORE, sanitizeName, encodeCrew, decodeCrew,
  crewFits, challengeQuery, parseChallenge, challengeText, headToHead,
} from '../src/crew.js';
import { crewData, flexCandidates } from '../src/crewData.js';
import { CONNECTION_LABELS, connectionLabel, connectionLine } from '../src/crewCopy.js';

/* ---------- a small anchor: director 1 ----------
   actors 10-17 (10 in 14 films, 11..15 in 7..3, 16 in 2, 17 in 1); 18 an editor, 19 a producer, 20 a writer;
   30 a composer ("Original Music Composer"), 31 credited only for "Music"; 40 a cinematographer; 50 acted twice
   and composed twice (a tie); 51 acted once and composed three times. */
const roles = (...r) => new Set(r);
const film = (id, people) => ({ id, title: 'F' + id, year: 1990 + id - 100, poster: 'p' + id, votes: 1000 + id, people: new Map([[1, roles('Director')], ...people]) });
const films = [];
for (let i = 0; i < 14; i++) films.push(film(100 + i, [[10, roles('Actor', 'Top10')], [30, roles('Composer', 'Score')], [40, roles('Cinematographer')]]));
[[11, 7], [12, 6], [13, 5], [14, 4], [15, 3], [16, 2], [17, 1]].forEach(([pid, n]) => {
  for (let i = 0; i < n; i++) films[i].people.set(pid, roles('Actor', 'Top10'));
});
films[0].people.set(18, roles('Editor'));
films[0].people.set(19, roles('Producer'));
films[1].people.set(20, roles('Writer'));
films[2].people.set(20, roles('Writer'));
films[1].people.set(31, roles('Composer'));
films[2].people.set(31, roles('Composer'));
films[3].people.set(50, roles('Actor', 'Composer'));
films[4].people.set(50, roles('Actor', 'Composer'));
films[5].people.set(51, roles('Actor', 'Composer'));
films[6].people.set(51, roles('Composer'));
films[7].people.set(51, roles('Composer'));
const anchor = { id: 1, films, allFilmIds: new Set([...films.map((f) => f.id), 999]) };
const names = new Map([[10, 'Ten'], [11, 'Eleven'], [12, 'Twelve'], [13, 'Thirteen'], [14, 'Fourteen'], [15, 'Fifteen'], [16, 'Sixteen'], [17, 'Seventeen'], [30, 'Comp'], [31, 'Music Only'], [40, 'Dop'], [50, 'Tie'], [51, 'Mostly Composer']]);
const collab = collaborators(anchor);
const slots = slotsFor('director');
const aSlots = slotsFor('actor');

/* slots: fill order, core squares, Flex */
assert.equal(anchorKind('Directing'), 'director');
assert.equal(anchorKind('Acting'), 'actor');
assert.equal(anchorKind('Sound'), null);
assert.deepEqual(slots.map((s) => s.pos), [1, 5, 7, 3, 0, 2, 6, 8], 'actors top, right, bottom, left, then top-left, top-right; Flex crew at the bottom corners');
assert.deepEqual(slots.filter((s) => s.core).map((s) => s.pos), [1, 5, 7, 3], 'the four core actor squares');
assert.deepEqual(slots.map((s) => s.label), ['Actor', 'Actor', 'Actor', 'Actor', 'Extra actor', 'Extra actor', 'Flex crew', 'Flex crew']);
assert.ok(!slots.some((s) => s.pos === 4), 'the center is the score card');
assert.deepEqual(aSlots.filter((s) => s.core).map((s) => [s.pos, s.kind]), [[1, 'costar'], [5, 'costar'], [7, 'costar'], [3, 'costar']], 'actor anchor: four core co-stars');
assert.deepEqual(aSlots.filter((s) => !s.core).map((s) => [s.pos, s.label]), [[0, 'Extra co-star'], [2, 'Extra co-star'], [6, 'Director'], [8, 'Flex crew']], 'two extra co-stars, the director bonus bottom-left, one Flex bottom-right');
assert.deepEqual(boardRoles(slots), ['Actor', ...FLEX_ROLES]);
assert.deepEqual(FLEX_ROLES, ['Composer', 'Cinematographer', 'Editor', 'Writer', 'Producer']);
assert.deepEqual(boardRoles(aSlots), ['Actor', 'Director', ...FLEX_ROLES]);

/* auto-placement: order, roles, removal and refill, full squares */
const place = (picks, pid, extra = {}) => placePick({ slots, picks, pid, anchorId: 1, collab, ...extra });
const picks = {};
for (const [pid, pos] of [[10, 1], [11, 5], [12, 7], [13, 3], [14, 0], [15, 2]]) {
  const r = place(picks, pid);
  assert.deepEqual(r, { pos, role: 'Actor' }, 'actor ' + pid + ' goes to ' + pos);
  picks[r.pos] = pid;
}
assert.deepEqual(place(picks, 16), { error: 'full', role: 'Actor', group: 'Actor' });
const fullMsg = (res, name, kind = 'director') => pickMessage(res, { name, anchorName: 'Anchor', kind });
assert.equal(fullMsg(place(picks, 16), 'Sixteen'), 'Your actor squares are full, so Sixteen can’t join. Picks are locked in. No points off.');
assert.equal(fullMsg({ error: 'full', group: 'Actor' }, 'X', 'actor'), 'Your co-star squares are full, so X can’t join. Picks are locked in. No points off.');
assert.equal(fullMsg({ error: 'full', group: 'Flex' }, 'X', 'actor'), 'Your Flex crew square is full, so X can’t join. Picks are locked in. No points off.');
assert.ok(!isMiss(place(picks, 16)), 'a full square isn’t a miss');
delete picks[5]; // remove a core square
assert.deepEqual(place(picks, 16), { pos: 5, role: 'Actor' }, 'the next pick fills the first empty square in order');
delete picks[1];
delete picks[0];
assert.equal(place(picks, 17).pos, 1, 'a core square before an extra one');
/* Flex: any crew credited with the anchor */
assert.deepEqual(place({}, 30), { pos: 6, role: 'Composer' }, 'a composer goes to the first Flex square (bottom-left)');
assert.deepEqual(place({ 6: 30 }, 40), { pos: 8, role: 'Cinematographer' }, 'a cinematographer to the next one (bottom-right)');
assert.deepEqual(place({}, 18), { pos: 6, role: 'Editor' }, 'an editor fills a Flex square');
assert.deepEqual(place({}, 19), { pos: 6, role: 'Producer' }, 'a producer fills a Flex square');
assert.deepEqual(place({}, 20), { pos: 6, role: 'Writer' }, 'a writer fills a Flex square');
assert.equal(place({}, 31).pos, 6, 'a "Music" credit still places a composer');
assert.deepEqual(place({ 6: 30, 8: 40 }, 18), { error: 'full', role: 'Editor', group: 'Flex' });
assert.equal(placedRole(slots.find((s) => s.pos === 6), collab, 51), 'Composer', 'a Flex square shows the role they have the most films in');
/* roles and ties */
assert.deepEqual(place({}, 51), { pos: 6, role: 'Composer' }, 'several roles: the one with the most films together');
assert.deepEqual(place({}, 50), { pos: 6, role: 'Composer' }, 'a tie with free squares in both: the crew role (a composer who cameos is the composer)');
const actorsFull = { 1: 10, 5: 11, 7: 12, 3: 13, 0: 14, 2: 15 };
assert.deepEqual(place(actorsFull, 50), { pos: 6, role: 'Composer' }, 'a tie: the role with a free square wins');
assert.deepEqual(place({ 6: 30, 8: 40 }, 50), { pos: 1, role: 'Actor' }, 'a tie: the role with a free square wins (Flex full)');
assert.deepEqual(place({ ...actorsFull, 6: 30, 8: 40 }, 50), { error: 'full', role: 'Composer', group: 'Flex' });
/* writer and producer credits place someone only when nothing else fits */
const dual = collaborators({ id: 9, films: films.slice(0, 10).map((f, i) => ({ ...f, people: new Map([[9, roles('Actor')], [70, i < 6 ? roles('Director', 'Writer', 'Producer', 'Actor') : roles('Writer', 'Producer')], [71, roles('Producer')]]) })) });
const dualPlace = (pid) => placePick({ slots: aSlots, picks: {}, pid, anchorId: 9, collab: dual });
assert.deepEqual(dualPlace(70), { pos: 6, role: 'Director' }, 'directed 6, wrote and produced 10, acted 6: the director square');
assert.deepEqual(dualPlace(71), { pos: 8, role: 'Producer' }, 'only produced: Flex as producer');
/* the actor board: co-stars first, the director bonus square */
const aAnchor = { id: 10, films };
const aCollab = collaborators(aAnchor);
assert.deepEqual(placePick({ slots: aSlots, picks: {}, pid: 11, anchorId: 10, collab: aCollab }), { pos: 1, role: 'Actor' }, 'the first co-star goes above the anchor');
assert.deepEqual(placePick({ slots: aSlots, picks: {}, pid: 1, anchorId: 10, collab: aCollab }), { pos: 6, role: 'Director' }, 'the director goes bottom-left');
assert.deepEqual(placePick({ slots: aSlots, picks: {}, pid: 30, anchorId: 10, collab: aCollab }), { pos: 8, role: 'Composer' }, 'crew go to the one Flex square');

/* levels (3d): no swaps; misses and hints by level */
assert.ok(Object.values(LEVELS).every((L) => !('swaps' in L)), 'no level has swaps');
assert.deepEqual(Object.values(LEVELS).map((L) => L.miss), [0, 1, 2], 'misses: Easy free, Standard −1, Expert −2');
assert.deepEqual([0, 1, 2, 3].map((i) => hintCostAt(LEVELS.standard, i)), [1, 2, 3, 3], 'Standard hints −1, −2, −3');
assert.deepEqual([0, 5].map((i) => hintCostAt(LEVELS.easy, i)), [1, 1], 'Easy hints 1 each');
assert.equal(MISS_CAP, 6);
assert.equal(missPoints(4, LEVELS.standard), 4);
assert.equal(missPoints(9, LEVELS.standard), 6, 'capped at 6');
assert.equal(missPoints(4, LEVELS.expert), 6, 'Expert: 2 each, capped');
assert.equal(missPoints(9, LEVELS.easy), 0, 'Easy: no miss penalty');
assert.equal(levelOf('nope'), LEVELS.standard, 'an unknown level is Standard');
assert.deepEqual([LEVELS.easy.hintMax, LEVELS.standard.hintMax, LEVELS.expert.hintMax], [Infinity, 3, 1]);
assert.deepEqual([LEVELS.easy.posters, LEVELS.standard.posters, LEVELS.expert.posters], [true, false, false], 'the Known for strip: Easy only, free');

/* rejections and their messages */
assert.deepEqual(place({}, 1), { error: 'anchor' });
assert.deepEqual(place({ 1: 11 }, 11), { error: 'duplicate' });
assert.deepEqual(place({}, 77), { error: 'none' });
const msg = (res, name) => pickMessage(res, { name, anchorName: 'Brian De Palma', kind: 'director' });
assert.equal(msg(place({}, 77), 'Meryl Streep'), 'Meryl Streep isn’t part of Brian De Palma’s crew. Try someone else.');
assert.ok(isMiss(place({}, 21, { jobs: new Map([['Casting', 4]]) })), 'credited only off the board (casting): a miss');
assert.ok(isMiss(place({}, 77)) && !isMiss(place({ 1: 11 }, 11)) && !isMiss(place({}, 1)), 'a miss: no shared project; duplicates and the anchor aren’t');
assert.equal(pickMessage(place({}, 77), { name: 'X', anchorName: 'Y', kind: 'director', missCost: 1 }), 'X isn’t part of Y’s crew. Try someone else. −1.');
assert.equal(pickMessage(place({}, 77), { name: 'X', anchorName: 'Y', kind: 'director', capped: true }), 'X isn’t part of Y’s crew. Try someone else. (Misses are capped: no more points off.)');
assert.deepEqual(place({}, 21, { jobs: new Map([['Casting', 4]]) }), { error: 'otherRole', job: 'casting director' });
assert.equal(msg(place({}, 21, { jobs: new Map([['Casting', 4]]) }), 'Lynn Stalmaster'), 'Lynn Stalmaster works on Brian De Palma’s films as a casting director, but this crew is actors and crew (composer, cinematographer, editor, writer or producer). Try someone else.');
assert.equal(msg(place({}, 22, { jobs: new Map([['Executive Producer', 3], ['Sound', 1]]) }), 'Exec'), 'Exec works on Brian De Palma’s films as an executive producer, but this crew is actors and crew (composer, cinematographer, editor, writer or producer). Try someone else.', 'an executive producer is not a producer credit');
assert.equal(mainJob(new Map([['Screenplay', 1], ['Story', 1], ['Producer', 2]])), 'writer', 'a tie between jobs goes to writer before producer');
assert.equal(mainJob(new Map([['Actor', 2]])), null);
assert.equal(mainJob(new Map([['Production Design', 8]])), 'production designer');
assert.equal(mainJob(new Map([['Novel', 2]])), 'source author', 'a source credit is not a writer credit (writers can fill Flex)');
assert.ok(!/vote|short|documentar/i.test([msg(place({}, 77), 'X'), msg({ error: 'otherRole', job: 'casting director' }, 'X'), msg({ error: 'anchor' }, 'X'), msg({ error: 'duplicate' }, 'X')].join(' ')), 'no counting rules in player-facing copy');

/* search results: no connection info (no counts, and known-for titles from the anchor's films are left out) */
const hit = { name: 'Al Pacino', dept: 'Acting', known: ['Heat', 'The Godfather'], knownFor: [{ id: 949, media: 'movie', title: 'Heat' }, { id: 238, media: 'movie', title: 'The Godfather' }] };
assert.equal(resultMeta(hit, new Set([949])), 'Actor · The Godfather');
assert.equal(resultMeta(hit, new Set()), 'Actor · Heat', 'one line: the role and one known-for title');
assert.ok(!/\d/.test(resultMeta(hit, new Set([949]))), 'never a number');
assert.equal(resultMeta({ ...hit, knownFor: [{ id: 949, media: 'tv', title: 'Heat' }] }, new Set([949])), 'Actor · Heat', 'a TV id is not a film id');

/* benchmark candidates: 2+ films in the role; actors billed in the top 10 on one; composers by score credits only */
assert.deepEqual(rankRole(collab, 'Actor', names).slice(0, 3).map((p) => p.id), [10, 11, 12]);
const noBill = collaborators({ id: 1, films: films.map((f) => ({ ...f, people: new Map([...f.people].map(([k, v]) => [k, k === 11 ? roles('Actor') : v])) })) });
assert.ok(!candidates(noBill, 'Actor').some((p) => p.id === 11), 'an actor never billed in the top 10 is not a candidate');
assert.deepEqual(candidates(collab, 'Composer', names).map((p) => p.id), [30], '"Music" credits (31) and 2-of-3 "Composer" roles without a score credit (50, 51) do not count');
assert.ok(!candidates(collab, 'Actor').some((p) => p.id === 17), 'one film together is not enough');

/* the well-known filter: percentiles per role, era-adjusted known-for votes */
const decades = { 1950: 150, 2010: 1000 };
const credit = (id, year, votes, extra = {}) => ({ id, title: 'M' + id, release_date: year + '-06-01', vote_count: votes, genre_ids: [], ...extra });
const classic = { cast: [credit(1, 1954, 3000, { order: 0, character: 'Lead' }), credit(2, 1958, 1500, { order: 1, character: 'Lead' })] };
const modern = { cast: [credit(3, 2015, 3000, { order: 0, character: 'Lead' }), credit(4, 2016, 1500, { order: 1, character: 'Lead' })] };
assert.equal(knownForVotes(classic, 'Actor', decades), 3000 / 150 + 1500 / 150);
assert.equal(knownForVotes(modern, 'Actor', decades), 3 + 1.5);
assert.equal(knownForVotes({ cast: [credit(5, 2015, 90000, { order: 12, character: 'Waiter' })] }, 'Actor', decades), 0, 'only leading credits (top 4 billed) are known-for films');
assert.equal(knownForVotes({ cast: [credit(5, 2015, 90000, { order: 0, character: 'Himself' })] }, 'Actor', decades), 0, 'never Self credits');
assert.equal(knownForVotes({ crew: [credit(6, 2015, 2000, { job: 'Original Music Composer' }), credit(7, 2015, 9000, { job: 'Music' })] }, 'Composer', decades), 2, 'composers: score credits');
assert.equal(knownForVotes({ cast: [1, 2, 3, 4].map((i) => credit(i, 2015, 1000 * i, { order: 0, character: 'L' })) }, 'Actor', decades), 4 + 3 + 2, 'the 3 most-voted');
const lin = (lo, hi) => quantiles(Array.from({ length: 101 }, (_, i) => lo + ((hi - lo) * i) / 100));
const ref = { decades, roles: { Actor: { pop: lin(0, 10), kv: lin(0, 40) }, Director: { pop: lin(0, 4), kv: lin(0, 40) }, Composer: { pop: lin(0, 1), kv: lin(0, 40) }, Cinematographer: { pop: lin(0, 1), kv: lin(0, 40) } } };
assert.equal(below([1, 2, 3, 4], 3), 0.5);
const sameNumbers = { pop: 0.8, kv: 20 };
assert.ok(isWellKnown(wellKnownScore(sameNumbers, 'Composer', ref), 'Composer'), 'popularity 0.8 is high for a composer');
assert.ok(!isWellKnown(wellKnownScore(sameNumbers, 'Actor', ref), 'Actor'), '…and low for an actor: thresholds are per role');
const classicStar = wellKnownScore({ pop: 5, kv: knownForVotes(classic, 'Actor', decades) }, 'Actor', ref);
const modernPeer = wellKnownScore({ pop: 5, kv: knownForVotes(modern, 'Actor', decades) }, 'Actor', ref);
assert.ok(isWellKnown(classicStar, 'Actor') && !isWellKnown(modernPeer, 'Actor'), 'the same votes in the 1950s count for more: older legends are not excluded');
assert.equal(WELL_KNOWN.threshold.Actor, 0.6);

/* daily eligibility and the built data */
/* the quality gate (actor anchors): 6+ well-known co-stars, a well-known director, a benchmark crew of 40+ points
   (3d; under 45 is "thin" in the build report) */
assert.equal(DAILY_MIN_BENCH, 40);
assert.equal(THIN_BENCH, 45);
assert.ok(dailyEligible({ actors: 6, directors: 1, bench: 40 }));
assert.ok(!dailyEligible({ actors: 6, directors: 1, bench: 39 }));
assert.ok(!dailyEligible({ actors: 5, directors: 2, bench: 80 }), 'too few well-known co-stars');
assert.ok(!dailyEligible({ actors: 12, directors: 0, bench: 80 }), 'no well-known director with 2+ films together');
assert.ok(dailyEligible({ actors: 12, directors: 1, bench: 44 }), 'a 44-point benchmark is eligible now (thin)');
assert.ok(dailyEligible({ actors: 6, bench: 45 }, 'director'), 'director anchors (free play deal) need no director');
assert.ok(isTier1(TIER1) && !isTier1(TIER1 - 0.01), 'Tier 1: a well-known score at or above the cutoff');
const data = JSON.parse(readFileSync(new URL('../src/crewData.json', import.meta.url)));
assert.ok(data.daily.length >= 100, 'the daily list is built: 100+ actors at the 40-point gate');
for (const [id, who] of [[500, 'Tom Cruise'], [6193, 'Leonardo DiCaprio'], [5064, 'Meryl Streep']]) assert.ok(data.daily.some((d) => d.id === id), who + ' is a daily anchor at 40');
assert.ok(data.daily.every((d) => d.bench >= DAILY_MIN_BENCH), 'every daily anchor passes the gate');
for (const [id, who] of [[380, 'Robert De Niro'], [31, 'Tom Hanks'], [1532, 'Bill Murray']]) assert.ok(data.daily.some((d) => d.id === id), who + ' is a daily anchor');
assert.ok(!data.daily.some((d) => d.id === 638), 'the daily is actors now: no Michael Mann');
assert.ok(data.directors.length >= 50 && data.directors.every((d) => d.bench >= DAILY_MIN_BENCH), 'directors for free play’s random deal pass the director gate');
for (const [id, who] of [[2636, 'Alfred Hitchcock'], [5026, 'Akira Kurosawa'], [8500, 'John Ford'], [4415, 'Federico Fellini']]) assert.ok(data.directors.some((d) => d.id === id), who + ' is in the director deal: classic-era directors stay in');
for (const r of ['Actor', 'Director', 'Composer', 'Cinematographer', 'Editor', 'Writer', 'Producer']) assert.equal(data.wellKnown.roles[r].kv.length, 101);
assert.ok(data.wellKnown.decades[1950] < data.wellKnown.decades[2010]);

/* scoring: base cap 10, deep cut (outside the benchmark's top 5), crossovers, hints */
const top = [10, 11, 12, 13, 14, 15];
const crew = { 1: 10, 5: 11, 7: 16, 3: 12, 0: 17, 2: null, 6: 30, 8: null };
const none = scoreCrew({ slots, picks: crew, collab, topActors: top });
const at = (r, pos) => r.slots.find((x) => x.pos === pos);
assert.equal(at(none, 1).base, 10, '14 projects cap at 10');
assert.equal(at(none, 5).base, 7);
assert.equal(at(none, 7).deepCut, WEIGHTS.deepCut, 'outside the top 5 with 2 films: deep cut');
assert.equal(at(none, 0).deepCut, 0, 'outside the top 5 with 1 film: no deep cut');
assert.equal(at(none, 1).deepCut, 0, 'top 5: no deep cut');
assert.equal(at(none, 6).base, 10, 'a composer scores films together like anyone');
assert.equal(at(none, 6).deepCut, 0, 'deep cuts are for actors');
assert.equal(at(none, 2).points, 0, 'an empty optional square scores 0');
assert.equal(none.total, 10 + 7 + (2 + 2) + 6 + 1 + 10);
/* live points: what a square shows the moment it is placed */
assert.equal(livePoints(collab, 10), 10, '14 films: +10 (capped)');
assert.equal(livePoints(collab, 13), 5);
assert.equal(livePoints(collab, 99), 0);
assert.equal(livePoints(collab, 19), 1, 'a producer’s films together count for a Flex square');
const pairs = { '10-11': [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }], '11-12': [{ id: 6 }] };
const shared = (a, b) => pairs[Math.min(a, b) + '-' + Math.max(a, b)] || [];
const crossed = scoreCrew({ slots, picks: crew, collab, topActors: top, shared });
assert.deepEqual(crossed.crossovers.map((l) => [l.a, l.b, l.points]), [[10, 11, 3], [11, 12, 1]], 'crossovers: +1 per film, cap 3 per pair, once per pair');
assert.equal(crossed.crossovers[0].films.length, 3, 'receipts: the films that scored');
assert.equal(crossed.total, none.total + 4);
assert.ok(at(crossed, 1).crossover && at(crossed, 5).crossover && !at(crossed, 6).crossover);
/* connectors: one per crossover, between the two squares */
assert.deepEqual(connectorsFor(crossed).map((c) => [c.from, c.to, c.points]), [[1, 5, 3], [5, 3, 1]]);
assert.equal(connectorsFor(crossed)[0].films.length, 3, 'a connector carries its films ("Also together in …")');
assert.deepEqual(connectorsFor(none), []);
const hinted = scoreCrew({ slots, picks: crew, collab, topActors: top, shared, hintPoints: 4 });
assert.equal(hinted.hintCost, 4);
assert.equal(hinted.total, crossed.total - 4, 'hints cost what they cost');
assert.equal(scoreCrew({ slots, picks: { 1: 17 }, collab, hintPoints: 6 }).total, 0, 'never below 0');
/* the live total: films together and crossovers, less hints; deep cuts only at results */
assert.equal(liveTotal(hinted), hinted.total - WEIGHTS.deepCut, 'the deep cut (16) waits for the results');
assert.equal(liveTotal(scoreCrew({ slots, picks: { 1: 17 }, collab, hintPoints: 6 })), 0);
/* the results breakdown in plain words */
assert.deepEqual(breakdown(hinted).map((b) => b.text), ['Films together +' + (10 + 7 + 2 + 6 + 1 + 10), 'Crossovers +4', 'Deep cuts +2', 'Hints −4', 'Misses 0']);
const missedRes = scoreCrew({ slots, picks: crew, collab, topActors: top, shared, hintPoints: 4, missPoints: 3 });
assert.equal(missedRes.total, hinted.total - 3, 'misses cost what they cost');
assert.equal(breakdown(missedRes).reduce((s, b) => s + b.value, 0), missedRes.total, 'the rows still add up');
assert.equal(liveTotal(missedRes), liveTotal(hinted) - 3, 'the live total counts misses');
assert.equal(scoreCrew({ slots, picks: { 1: 17 }, collab, missPoints: 6 }).total, 0, 'never below 0');
assert.equal(breakdown(hinted).reduce((s, b) => s + b.value, 0), hinted.total, 'the rows add up to the total');

/* benchmark: per square the next well-known person in that role, no one twice */
const bench = benchmarkPicks(slots, { Actor: [10, 11, 12, 13, 14, 15, 16], Flex: [30] });
assert.deepEqual(slots.map((s) => bench[s.pos]), [10, 11, 12, 13, 14, 15, 30, null], 'core actors first, then extras; Flex from the Flex list; an empty square stays empty');
/* the benchmark takes at most BENCH_PER_COLLECTION franchise regulars (most of their films in one collection) */
{
  const fr = (pid) => ({ 10: 'mi', 11: 'mi', 12: 'mi', 13: null }[pid] ?? null);
  const b = benchmarkPicks(slots, { Actor: [10, 11, 12, 13, 14, 15, 16] }, null, fr);
  assert.equal(BENCH_PER_COLLECTION, 2);
  assert.deepEqual(slots.slice(0, 6).map((s) => b[s.pos]), [10, 11, 13, 14, 15, 16], 'a third regular from the same franchise is skipped');
  const fa = { id: 1, films: films.map((f, i) => ({ ...f, collection: i < 8 ? 9 : null })) };
  const fcol = collaborators(fa);
  const of = franchiseOf(fa, fcol);
  assert.equal(of(11), 9, '7 films, all in collection 9: a franchise regular');
  assert.equal(of(10), 9, '8 of 14 in one collection: more than half');
  assert.equal(of(17), 9);
  assert.equal(franchiseOf({ films: films.map((f, i) => ({ ...f, collection: i < 7 ? 9 : null })) }, collab)(10), null, '7 of 14 is not more than half');
}
assert.deepEqual(flexCandidates(collab, names).map((c) => [c.id, c.role]), [[30, 'Composer'], [40, 'Cinematographer'], [20, 'Writer']], 'Flex candidates: 2+ films in a crew role, each in their best role (composers by score credits)');
const fourOnly = scoreCrew({ slots, picks: { 1: 10, 5: 11, 7: 12, 3: 13 }, collab, topActors: top });
const full = scoreCrew({ slots, picks: bench, collab, topActors: top });
assert.ok(percentOf(fourOnly.total, full.total) < 100, 'the percent compares with the full benchmark');
assert.equal(percentOf(50, 40), 125);
assert.equal(percentOf(0, 0), 100);

/* hints (3d): one film each, never a person; a film with 2+ of the strongest crew still unplaced (else 1); Standard
   and Expert least known first, Easy best known first */
const filmsOf = (pid, role) => sharedFilms(anchor, pid, role);
assert.equal(filmsOf(11, 'Actor')[0].id, 106, 'most-voted shared film first');
const benchCrew = [10, 11, 12, 30];
const ask = (level, hints, picked = [10]) => nextHint({ level, anchor, crew: benchCrew, picked: new Set(picked), hints });
const s1 = ask(LEVELS.standard, []);
assert.deepEqual(Object.keys(s1).sort(), ['cost', 'film', 'type']);
assert.deepEqual(Object.keys(s1.film).sort(), ['id', 'poster', 'title', 'year'], 'a film: poster, title, year; nothing else');
assert.equal(s1.cost, 1);
/* films with 2+ unplaced crew (11, 12, 30): 100..105 (11 in 0..6, 12 in 0..5, 30 everywhere); least known = fewest votes = 100 */
assert.equal(s1.film.id, 100, 'Standard: least known first among films with 2+ unplaced crew');
const s2 = ask(LEVELS.standard, [s1]);
const s3 = ask(LEVELS.standard, [s1, s2]);
assert.deepEqual([s2.film.id, s3.film.id, s2.cost, s3.cost], [101, 102, 2, 3], 'then the next least known; −2, −3');
assert.equal(ask(LEVELS.standard, [s1, s2, s3]), null, 'Standard: 3 hints at most');
assert.equal(hintPoints([s1, s2, s3]), 6);
assert.equal(ask(LEVELS.standard, [], [10, 11, 12]).film.id, 100, 'one unplaced (30): films with 1');
assert.equal(ask(LEVELS.standard, [], [10, 11, 12, 30]), null, 'everyone placed: no film to hint');
const e1 = ask(LEVELS.expert, []);
assert.deepEqual([e1.film.id, e1.cost], [100, 1], 'Expert: one hint');
assert.equal(ask(LEVELS.expert, [e1]), null);
const easy = [];
for (let k = 0; k < 40; k++) {
  const h = ask(LEVELS.easy, easy);
  if (!h) break;
  easy.push(h);
}
assert.equal(easy[0].film.id, 106, 'Easy: best known first (among films with 2+ unplaced crew: 100..106 has 11 and 30)');
assert.ok(easy.every((h) => h.cost === 1), 'Easy: 1 point each');
assert.equal(new Set(easy.map((h) => h.film.id)).size, easy.length, 'never the same film twice');
assert.equal(easy.length, 14, 'Easy keeps going while films are left');
const text0 = JSON.stringify(easy);
assert.ok(![...names.values()].some((n) => text0.includes('"' + n + '"')), 'no names in any hint');

/* connection labels and the closest collaborator */
assert.deepEqual([1, 2, 3, 4, 6, 7, 9, 10, 25].map(connectionLabel), ['One-off', 'Repeat', 'Repeat', 'Regular', 'Regular', 'Go-to', 'Go-to', 'Longtime partner', 'Longtime partner']);
assert.equal(connectionLine(7), '7 films · Go-to');
assert.equal(connectionLine(1), '1 film · One-off');
assert.equal(CONNECTION_LABELS.length, 5);
const cl = closestOf(collab, slots);
assert.deepEqual([[...cl.ids].sort(), cl.films], [[10, 30, 40], 14], 'the most films across all roles; ties share it');
assert.deepEqual([...closestOf(collab, slotsFor('director').filter((s) => s.group === 'Actor')).ids], [10], 'only people who can fill a square on this board');

/* the head-to-head reconciles: rows + crossovers − hints − misses, or the total as shared */
assert.deepEqual(reconcile({ squares: 30, crossovers: 4, hints: 3, misses: 1, shared: 30 }), { known: true, total: 30, gap: 0 });
assert.deepEqual(reconcile({ squares: 30, crossovers: 4, hints: 3, misses: 1, shared: 40 }), { known: true, total: 30, gap: 10 }, 'an edited score shows as a gap');
assert.deepEqual(reconcile({ squares: 30, crossovers: 4, shared: 31 }), { known: false, gap: -3 }, 'an older link: hints and misses unknown');
assert.equal(reconcile({ squares: 2, crossovers: 0, hints: 3, misses: 6, shared: 0 }).total, 0, 'never below 0');
assert.deepEqual(knownFor(anchor).map((f) => f.id), [113, 112, 111, 110, 109], 'Known for: the five most-voted films');
assert.deepEqual(knownFor({ films: films.map((f) => ({ ...f, collection: f.id >= 112 ? 5 : null })) }).map((f) => f.id), [113, 111, 110, 109, 108], 'one film per collection');

/* ranking counts at most 2 films per collection; points count every film */
const franchise = films.map((f, i) => ({ ...f, collection: i < 6 ? 777 : null, people: new Map(f.people) }));
franchise.slice(0, 6).forEach((f) => f.people.set(60, roles('Actor', 'Top10'))); // 60: six films, all in one collection
franchise.slice(6, 9).forEach((f) => f.people.set(61, roles('Actor', 'Top10'))); // 61: three standalone films
const fc = collaborators({ id: 1, films: franchise });
assert.equal(RANK_PER_COLLECTION, 2);
assert.equal(fc.get(60).projects, 6, 'points: every film counts');
assert.equal(fc.get(60).rank.get('Actor'), 2, 'ranking: a collection counts twice at most');
const order = rankRole(fc, 'Actor').map((p) => p.id);
assert.ok(order.indexOf(61) < order.indexOf(60), 'three standalone films outrank six in one franchise');
assert.equal(livePoints(fc, 60), 6, 'placed-pick points still count the real films');

/* daily anchor: same date, same anchor; a full deal before any repeat; no repeat across deals */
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
assert.ok(data.daily.some((d) => d.id === dailyAnchor('2026-12-15', data.daily).id));
const week = Array.from({ length: 7 }, (_, i) => dailyAnchor(new Date(Date.parse('2026-12-28T00:00:00Z') + i * 864e5).toISOString().slice(0, 10), data.daily).id);
assert.equal(new Set(week).size, 7, 'seven days, seven different actors');

/* ---------- the data layer against a fake TMDB ---------- */
const mcredit = (id, votes = 500, extra = {}) => ({ id, title: 'M' + id, release_date: '2001-01-01', vote_count: votes, genre_ids: [], poster_path: null, ...extra });
const FAKE = {
  '/person/1': { id: 1, name: 'Anchor', known_for_department: 'Directing', gender: 2, popularity: 5, profile_path: '/a.jpg' },
  '/person/1/movie_credits': { cast: [], crew: [{ ...mcredit(900), job: 'Director' }, { ...mcredit(999, 3), job: 'Director' }, { ...mcredit(908), job: 'Director' }] },
  /* A and B share 900 (the anchor's), 999 (the anchor's, few votes), 901-905; 906 is a short; 907 a documentary */
  '/person/2/movie_credits': { cast: [900, 999, 901, 902, 903, 904, 905, 906].map((i) => ({ ...mcredit(i), character: 'X' })).concat([{ ...mcredit(907, 500, { genre_ids: [99] }), character: 'X' }]), crew: [] },
  '/person/3/movie_credits': { cast: [900, 999, 901, 902, 903, 904, 905, 906, 907].map((i) => ({ ...mcredit(i), character: 'Y' })), crew: [] },
  /* C shares only uncredited or Self appearances with A */
  '/person/4/movie_credits': { cast: [{ ...mcredit(901), character: 'Waiter (uncredited)' }, { ...mcredit(902), character: 'Himself' }], crew: [] },
  '/movie/900': { id: 900, runtime: 100, credits: {
    cast: [{ id: 2, name: 'A', character: 'X', order: 0, popularity: 9 }, { id: 3, name: 'B', character: 'Y', order: 14, popularity: 1 }, { id: 4, name: 'C', character: 'Waiter (uncredited)', order: 30 }],
    crew: [{ id: 1, name: 'Anchor', job: 'Director' }, { id: 5, name: 'Scorer', job: 'Original Music Composer' }, { id: 6, name: 'Songs', job: 'Music' }, { id: 7, name: 'Prod', job: 'Producer' }, { id: 8, name: 'Cutter', job: 'Editor' }],
  } },
  '/movie/908': { id: 908, runtime: 20, credits: { cast: [{ id: 2, name: 'A', character: 'X', order: 0 }], crew: [{ id: 1, name: 'Anchor', job: 'Director' }] } },
};
for (let i = 901; i < 960; i++) FAKE['/movie/' + i] ||= { id: i, runtime: i === 906 ? 12 : 100 };
const fake = async (path) => {
  if (!(path in FAKE)) throw new Error('404 ' + path);
  return FAKE[path];
};
const D = crewData(fake, { today: '2026-12-15' });
const idx = await D.anchorIndex(1);
assert.deepEqual(idx.films.map((f) => f.id), [900], 'low-vote films and shorts are left out');
assert.ok(idx.allFilmIds.has(999) && idx.allFilmIds.has(908), '…but still count as films the anchor was part of');
assert.deepEqual([...idx.films[0].people.get(2)], ['Actor', 'Top10']);
assert.deepEqual([...idx.films[0].people.get(3)], ['Actor'], 'billed 15th: not top 10');
assert.ok(!idx.films[0].people.has(4), 'uncredited: not a collaborator');
assert.ok(idx.films[0].people.get(5).has('Score') && !idx.films[0].people.get(6).has('Score'), 'a "Music" credit is not a score credit');
assert.equal(idx.jobs.get(7).get('Producer'), 1, 'every job is kept for the messages');
assert.deepEqual([...idx.films[0].people.get(7)], ['Producer'], 'a "Producer" credit makes a Flex collaborator');
assert.equal(collaborators(idx).get(7).projects, 1);
assert.equal(mainJob(idx.jobs.get(8)), 'editor');
assert.equal(idx.pops.get(2), 9);
assert.equal(idx.gender, 2);
const fakeAnchor = { id: 1, allFilmIds: new Set([900, 999]) };
const hl = await D.crossovers([2, 3, 4], fakeAnchor);
assert.deepEqual(hl.get('2-3').map((f) => f.id).sort(), [901, 902, 903], 'never a film the anchor was part of (any votes); max 3');
const hl9 = await D.crossovers([2, 3], fakeAnchor, 9);
assert.deepEqual(hl9.get('2-3').map((f) => f.id).sort(), [901, 902, 903, 904, 905], 'no shorts, no documentaries');
assert.deepEqual(hl.get('2-4'), [], 'uncredited and Self credits never link');
/* well-known ranking: reads credits in rank order until the square is filled */
FAKE['/person/2/movie_credits'].cast[0] = { ...FAKE['/person/2/movie_credits'].cast[0], order: 0, vote_count: 30000 };
const two = { ...idx, films: [idx.films[0], { ...idx.films[0], id: 901 }] };
const wk = await D.wellKnownRanked(two, collaborators(two), { decades: { 2000: 1000 }, roles: { Actor: { pop: lin(0, 10), kv: lin(0, 40) } } }, { Actor: 1 });
assert.deepEqual(wk.ranked.Actor, [2], 'the billed, popular lead is well-known');

/* share: no names; squares only (amber center, purple 3+, dark under 3 or empty); crossovers, misses, hints; the link */
const text = shareText({ number: 12, total: hinted.total, percent: 84, result: hinted, hints: 2, misses: 1 });
const lines = text.split('\n');
assert.deepEqual(lines, [
  'Usual Suspects Crew #12 · Standard',
  hinted.total + ' pts · 84%',
  '⬛🟪⬛', // 17 (1 film), 10 (+10), empty
  '🟪🟧🟪', // 12 (+6), score, 11 (+7)
  '🟪🟪⬛', // 30 (+10), 16 (2 films + deep cut = 4), empty
  'Crossovers 4 · Misses 1 · Hints 2',
  SHARE_URL,
]);
assert.equal(SHARE_URL, 'https://usualsuspects-film.vercel.app/#/play/daily');

/* routes: #/play/daily, #/play/freeplay(?a=&l=), #/play/challenge?…; old #/crew links redirect forever, query kept */
const C3 = 'a=1231&l=standard&s=26&p=46&c=y9.18kb.30h.34.y5&n=Ana';
for (const [from, to] of [
  ['#/crew', '#/play/daily'],
  ['#/crew/', '#/play/daily'],
  ['#/crew/play', '#/play/freeplay'],
  ['#/crew/play/', '#/play/freeplay'],
  ['#/crew/play/1231', '#/play/freeplay?a=1231'],
  ['#/crew/play/1231?l=expert', '#/play/freeplay?a=1231&l=expert'],
  ['#/crew/play/1231?a=9&l=easy', '#/play/freeplay?a=1231&l=easy'],
  ['#/crew/challenge?' + C3, '#/play/challenge?' + C3],
  ['#/crew/challenge?' + C3 + '&h=3&m=1&d=2026-12-28', '#/play/challenge?' + C3 + '&h=3&m=1&d=2026-12-28'],
  ['#/play', '#/play/daily'],
  ['#/play/', '#/play/daily'],
]) assert.deepEqual(gameRoute(from), { redirect: to }, from);
assert.deepEqual([gameRoute('#/play/daily').mode, gameRoute('#/play/daily').id], ['daily', null]);
const fp = gameRoute('#/play/freeplay?a=1231&l=expert');
assert.deepEqual([fp.mode, fp.id, fp.params.get('l')], ['play', '1231', 'expert']);
assert.deepEqual([gameRoute('#/play/freeplay').mode, gameRoute('#/play/freeplay').id], ['play', null], 'the picker');
assert.equal(gameRoute('#/play/freeplay?a=12x').id, null, 'a bad id: the picker');
const chr = gameRoute('#/play/challenge?' + C3);
assert.deepEqual([chr.mode, chr.params.toString()], ['challenge', C3], 'the challenge query arrives untouched (its save key)');
for (const h of ['#/', '#/p/500', '#/player', '#/play/other', '#/crew/x', '#/crew/play/12/3', '#/?decade=1990s']) assert.equal(gameRoute(h), null, h + ' is not a game route');
assert.equal(playHash(1231, 'standard'), '#/play/freeplay?a=1231');
assert.equal(playHash(1231, 'expert'), '#/play/freeplay?a=1231&l=expert');
assert.deepEqual(PLAY_ROUTES, { daily: '#/play/daily', play: '#/play/freeplay', challenge: '#/play/challenge' });
assert.ok(![...names.values()].some((n) => text.includes(n)), 'no names in the share text');
assert.ok(!/[⭐⬜]/u.test(text), 'no stars, only squares');
assert.equal(shareText({ number: null, total: 1, percent: 2, result: hinted, level: LEVELS.expert, url: 'https://usualsuspects-film.vercel.app/' + playHash(1, 'expert') }).split('\n')[0], 'Usual Suspects Crew (free play) · Expert', 'the level is in the share text');

/* Play again: a random eligible anchor, never today's daily, never one played today */
const pool = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
for (let k = 0; k < 50; k++) {
  const a = playAgainAnchor(pool, { daily: 2, played: [3] }, Math.random);
  assert.ok(a.id === 1 || a.id === 4, 'never the daily (2) or a played one (3)');
}
assert.equal(playAgainAnchor(pool, { daily: 2, played: [1, 3, 4] }), null, 'none left');
assert.equal(playAgainAnchor(pool, { daily: 1 }, () => 0).id, 2);
assert.equal(playAgainAnchor(pool, { daily: 1 }, () => 0.99).id, 4);

/* ---------- round 3c: free play's gate and picker ---------- */
{
  const dailyIds = new Set(data.daily.map((d) => d.id));
  assert.equal(POPULAR.length, 12, 'twelve Popular chips');
  POPULAR.forEach((id) => assert.ok(dailyIds.has(id), 'Popular ' + id + ' is a daily-list (Tier 1, eligible) actor'));
  assert.equal(new Set(POPULAR).size, POPULAR.length);
  /* the gate counts board-role collaborators from the ranked lists */
  const aSlots = slotsFor('actor');
  const g = gateCounts(slots, collab, { Actor: [10, 11, 12, 13, 14, 15], Director: [] });
  assert.equal(g.actors, 6);
  assert.ok(playEligible({ films: 9, actors: 6, directors: 0 }, 'director'), 'a director needs no director');
  assert.ok(!playEligible({ films: 9, actors: 6, directors: 0 }, 'actor'), 'an actor needs a well-known director');
  assert.ok(playEligible({ films: 9, actors: 7, directors: 1 }, 'actor'));
  assert.ok(!playEligible({ films: 9, actors: 5, directors: 3 }, 'actor'), 'six actors');
  assert.ok(aSlots.length === 8);
  const him = { obj: 'him' };
  assert.equal(ineligibleReason({ films: 30, actors: 8, directors: 0 }, 'actor', 'Will Ferrell', him), 'No well-known director has made 2+ films with him, and a crew needs one.');
  assert.match(ineligibleReason({ films: 30, actors: 3 }, 'actor', 'X', him), /only 3 well-known co-stars/);
  assert.match(ineligibleReason({ films: 30, actors: 0 }, 'director', 'X', him), /no well-known actors/);
  assert.match(ineligibleReason({ dept: 'Sound' }, null, 'Hans Zimmer'), /known for sound, and a crew is built around an actor or a director/);
  /* suggestions: eligible people they worked with most, then Popular; never the skipped */
  const spool = [{ id: 10, name: 'Ten' }, { id: 11, name: 'Eleven' }, { id: 12, name: 'Twelve' }, ...data.daily];
  assert.deepEqual(suggestAnchors({ collab, pool: spool, skip: [11] }).map((p) => p.id), [10, 12, 13].filter((id) => spool.some((p) => p.id === id)).concat(POPULAR).slice(0, 3));
  const none = suggestAnchors({ pool: data.daily, skip: [POPULAR[0]] });
  assert.deepEqual(none.map((p) => p.id), POPULAR.slice(1, 4), 'no collaborators: Popular, in order');
}

/* ---------- round 3c: challenge links ---------- */
{
  const today = '2026-12-29';
  assert.equal(MAX_SCORE, 8 * 12 + 28 * 3);
  assert.equal(sanitizeName('  Ana  '), 'Ana');
  assert.equal(sanitizeName('<script>alert(1)</script>'), 'alert', 'tags dropped whole');
  assert.equal(sanitizeName('<b>Hi</b>'), 'Hi');
  assert.equal(sanitizeName('Jean-Luc Picard the Third'), 'Jean-Luc Pic');
  assert.equal(sanitizeName('Zoë 😀'), 'Zoë');
  assert.equal(sanitizeName('O’Brien'), 'O’Brien');
  assert.equal(sanitizeName(null), '');
  assert.equal([...sanitizeName('ááááááááááááááá')].length, 12);
  /* the crew round trip, squares in fill order */
  const picks = { 1: 10, 5: 11, 7: 12, 3: 13, 0: 14 };
  const code = encodeCrew(slots, picks);
  assert.equal(code, ['a', 'b', 'c', 'd', 'e'].join('.'), '10..14 in base 36, fill order top, right, bottom, left, top-left');
  const back = decodeCrew(code, slots);
  slots.forEach((s) => assert.equal(back[s.pos], picks[s.pos] ?? null));
  assert.equal(encodeCrew(slots, { 1: 10, 3: 13 }), 'a...d');
  assert.equal(decodeCrew('a.a', slots), null, 'the same person twice');
  assert.equal(decodeCrew('A', slots), null, 'not base 36');
  assert.equal(decodeCrew('1.2.3.4.5.6.7.8.9', slots), null, 'more squares than the board');
  assert.ok(Object.values(decodeCrew('', slots)).every((v) => v === null), 'an empty crew');
  assert.ok(crewFits(slots, back, collab, 1));
  assert.ok(!crewFits(slots, { ...back, 1: 30 }, collab, 1), 'a composer in an actor square');
  assert.ok(!crewFits(slots, { ...back, 1: 999 }, collab, 1), 'someone who never worked with the anchor');
  assert.ok(!crewFits(slots, { ...back, 1: 1 }, collab, 1), 'the anchor');
  /* the link round trip */
  const q = challengeQuery({ a: 1231, l: 'standard', s: 57, p: 86, c: code, n: ' Ana ', d: '2026-12-28' });
  assert.equal(q, 'a=1231&l=standard&s=57&p=86&c=a.b.c.d.e&n=Ana&d=2026-12-28');
  assert.deepEqual(parseChallenge(q, today), { ok: true, anchorId: 1231, level: 'standard', score: 57, percent: 86, crew: code, hints: null, misses: null, name: 'Ana', date: '2026-12-28' }, 'a link made before 3d (no h, m) still opens');
  /* 3d links carry hint and miss points */
  const q3 = challengeQuery({ a: 1231, l: 'standard', s: 50, p: 80, c: code, h: 3, m: 2, n: 'Ana' });
  assert.equal(q3, 'a=1231&l=standard&s=50&p=80&c=a.b.c.d.e&h=3&m=2&n=Ana');
  assert.deepEqual([parseChallenge(q3, today).hints, parseChallenge(q3, today).misses], [3, 2]);
  assert.equal(parseChallenge(q3.replace('m=2', 'm=7'), today).why, 'misses', 'misses over the cap');
  assert.equal(parseChallenge(q3.replace('h=3', 'h=x'), today).why, 'hints');
  /* the real 3c link from the last round's screenshots */
  const old3c = parseChallenge('a=1231&l=standard&s=26&p=46&c=y9.18kb.30h.34.y5&n=Ana', today);
  assert.ok(old3c.ok && old3c.hints === null && old3c.score === 26);
  const free = parseChallenge('a=380&l=expert&s=40&p=55', today);
  assert.equal(free.ok && free.level, 'expert');
  assert.equal(free.name, '');
  assert.equal(free.date, null);
  /* tampered links fail, each for its reason */
  const why = (str) => parseChallenge(str, today).why;
  assert.equal(why(''), 'anchor');
  assert.equal(why('a=abc&l=standard&s=1&p=1'), 'anchor');
  assert.equal(why('a=-5&l=standard&s=1&p=1'), 'anchor');
  assert.equal(why('a=380&l=insane&s=1&p=1'), 'level');
  assert.equal(why('a=380&l=__proto__&s=1&p=1'), 'level');
  assert.equal(why('a=380&l=easy&s=9999&p=1'), 'score');
  assert.equal(why('a=380&l=easy&s=' + (MAX_SCORE + 1) + '&p=1'), 'score');
  assert.equal(why('a=380&l=easy&s=1.5&p=1'), 'score');
  assert.equal(why('a=380&l=easy&s=50&p='), 'percent');
  assert.equal(why('a=380&l=easy&s=50&p=1e3'), 'percent');
  assert.equal(why('a=380&l=standard&s=50&p=80&d=2027-01-05'), 'date', 'a future daily');
  assert.equal(why('a=380&l=standard&s=50&p=80&d=2026-02-30'), 'date', 'not a date');
  assert.equal(why('a=380&l=standard&s=50&p=80&d=2026-12-01'), 'date', 'before Crew #1');
  assert.equal(why('a=380&l=expert&s=50&p=80&d=2026-12-28'), 'level', 'the daily is Standard');
  assert.equal(why('a=380&l=easy&s=50&p=80&c=<b>'), 'crew');
  assert.equal(parseChallenge('a=380&l=easy&s=50&p=80&n=' + encodeURIComponent('<img src=x onerror=alert(1)>Bob'), today).name, 'Bob');
  /* text: no picks, no squares */
  assert.equal(challengeText({ name: 'Ana', total: 57, anchorName: 'Julianne Moore', link: 'L' }), 'Ana scored 57 pts as Julianne Moore’s crew. Beat it? L');
  assert.equal(challengeText({ name: '', total: 5, anchorName: 'X', link: 'L' }), 'I scored 5 pts as X’s crew. Beat it? L');
  assert.deepEqual(headToHead(50, 44), { winner: 'you', by: 6 });
  assert.deepEqual(headToHead(44, 50), { winner: 'them', by: 6 });
  assert.deepEqual(headToHead(7, 7), { winner: 'tie', by: 0 });
}

console.log('crew tests passed');
