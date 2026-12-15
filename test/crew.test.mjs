/* "Assemble the crew": rules (src/crew.js) and the data layer (src/crewData.js) against a fake TMDB. node:assert. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  WEIGHTS, WELL_KNOWN, FLEX_ROLES, slotsFor, anchorKind, boardRoles, collaborators, rankRole, candidates, placePick,
  placedRole, pickMessage, mainJob, removePick, swapsLeft, livePoints, scoreCrew, liveTotal, breakdown, connectorsFor,
  benchmarkPicks, percentOf, nextHint, foundHints, sharedFilms, knownForVotes, wellKnownScore, isWellKnown, quantiles,
  below, dailyAnchor, dailyEligible, playAgainAnchor, crewNumber, shareText, resultMeta, CREW_EPOCH, DAILY_MIN_BENCH,
  SHARE_URL,
} from '../src/crew.js';
import { crewData, flexCandidates } from '../src/crewData.js';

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
const fullMsg = (res, name, kind = 'director', swaps = 2) => pickMessage(res, { name, anchorName: 'Anchor', kind, swaps });
assert.equal(fullMsg(place(picks, 16), 'Sixteen'), 'Your actor squares are full. Remove someone to add Sixteen.');
assert.equal(fullMsg({ error: 'full', group: 'Actor' }, 'X', 'actor'), 'Your co-star squares are full. Remove someone to add X.');
assert.equal(fullMsg({ error: 'full', group: 'Actor' }, 'X', 'director', 0), 'Your actor squares are full, and you have no swaps left.');
assert.equal(fullMsg({ error: 'full', group: 'Flex' }, 'X'), 'Your Flex crew squares are full. Remove someone to add X.');
assert.equal(fullMsg({ error: 'full', group: 'Flex' }, 'X', 'actor'), 'Your Flex crew square is full. Remove someone to add X.');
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
assert.deepEqual(place({}, 50), { pos: 1, role: 'Actor' }, 'a tie with free squares in both: the earlier board role (actor)');
const actorsFull = { 1: 10, 5: 11, 7: 12, 3: 13, 0: 14, 2: 15 };
assert.deepEqual(place(actorsFull, 50), { pos: 6, role: 'Composer' }, 'a tie: the role with a free square wins');
assert.deepEqual(place({ ...actorsFull, 6: 30, 8: 40 }, 50), { error: 'full', role: 'Actor', group: 'Actor' });
/* the actor board: co-stars first, the director bonus square */
const aAnchor = { id: 10, films };
const aCollab = collaborators(aAnchor);
assert.deepEqual(placePick({ slots: aSlots, picks: {}, pid: 11, anchorId: 10, collab: aCollab }), { pos: 1, role: 'Actor' }, 'the first co-star goes above the anchor');
assert.deepEqual(placePick({ slots: aSlots, picks: {}, pid: 1, anchorId: 10, collab: aCollab }), { pos: 6, role: 'Director' }, 'the director goes bottom-left');
assert.deepEqual(placePick({ slots: aSlots, picks: {}, pid: 30, anchorId: 10, collab: aCollab }), { pos: 8, role: 'Composer' }, 'crew go to the one Flex square');

/* swaps: placing is free; removing uses one; none left, nothing comes off */
let st = { picks: { 1: 10, 5: 11 }, swapsUsed: 0 };
assert.equal(swapsLeft(0), WEIGHTS.swaps);
assert.equal(WEIGHTS.swaps, 3);
assert.deepEqual(removePick(st, 7), { error: 'empty' });
for (let i = 0; i < 3; i++) {
  st = removePick(st, 1);
  assert.ok(!st.error);
  st.picks = { ...st.picks, 1: 10 }; // placing again is free: no swap used
}
assert.equal(st.swapsUsed, 3);
assert.equal(swapsLeft(st.swapsUsed), 0);
assert.deepEqual(removePick(st, 1), { error: 'noSwaps' }, 'at 0 swaps, placed people stay');
assert.deepEqual(removePick({ picks: { 1: 10 }, swapsUsed: 1 }, 1), { picks: {}, swapsUsed: 2 });

/* rejections and their messages */
assert.deepEqual(place({}, 1), { error: 'anchor' });
assert.deepEqual(place({ 1: 11 }, 11), { error: 'duplicate' });
assert.deepEqual(place({}, 77), { error: 'none' });
const msg = (res, name) => pickMessage(res, { name, anchorName: 'Brian De Palma', kind: 'director' });
assert.equal(msg(place({}, 77), 'Meryl Streep'), 'Meryl Streep isn’t part of Brian De Palma’s crew. Try someone else.');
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
assert.equal(resultMeta(hit, new Set([949])), 'Acting · The Godfather');
assert.equal(resultMeta(hit, new Set()), 'Acting · Heat, The Godfather');
assert.ok(!/\d/.test(resultMeta(hit, new Set([949]))), 'never a number');
assert.equal(resultMeta({ ...hit, knownFor: [{ id: 949, media: 'tv', title: 'Heat' }] }, new Set([949])), 'Acting · Heat', 'a TV id is not a film id');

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
/* the quality gate: 6+ well-known actors AND a benchmark crew of 45+ points */
assert.equal(DAILY_MIN_BENCH, 45);
assert.ok(dailyEligible({ actors: 6, bench: 45 }));
assert.ok(!dailyEligible({ actors: 5, bench: 80 }), 'too few well-known actors');
assert.ok(!dailyEligible({ actors: 12, bench: 44 }), 'a benchmark under 45: "keeps coming back to" isn’t true enough');
const data = JSON.parse(readFileSync(new URL('../src/crewData.json', import.meta.url)));
assert.ok(data.daily.length >= 50, 'the daily list is built');
assert.ok(data.daily.every((d) => d.bench >= DAILY_MIN_BENCH), 'every daily anchor passes the gate');
assert.ok(!data.daily.some((d) => d.id === 638), 'Michael Mann (benchmark 30-35) is out');
for (const [id, who] of [[2636, 'Alfred Hitchcock'], [5026, 'Akira Kurosawa'], [8500, 'John Ford'], [4415, 'Federico Fellini']]) assert.ok(data.daily.some((d) => d.id === id), who + ' is eligible: classic-era directors stay in');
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
const hinted = scoreCrew({ slots, picks: crew, collab, topActors: top, shared, hints: 2 });
assert.equal(hinted.hintCost, 4);
assert.equal(hinted.total, crossed.total - 2 * WEIGHTS.hintCost, 'each hint costs 2');
assert.equal(scoreCrew({ slots, picks: { 1: 17 }, collab, hints: 3 }).total, 0, 'never below 0');
/* the live total: films together and crossovers, less hints; deep cuts only at results */
assert.equal(liveTotal(hinted), hinted.total - WEIGHTS.deepCut, 'the deep cut (16) waits for the results');
assert.equal(liveTotal(scoreCrew({ slots, picks: { 1: 17 }, collab, hints: 3 })), 0);
/* the results breakdown in plain words */
assert.deepEqual(breakdown(hinted).map((b) => b.text), ['Films together +' + (10 + 7 + 2 + 6 + 1 + 10), 'Crossovers +4', 'Deep cuts +2', 'Hints −4']);
assert.equal(breakdown(hinted).reduce((s, b) => s + b.value, 0), hinted.total, 'the rows add up to the total');

/* benchmark: per square the next well-known person in that role, no one twice */
const bench = benchmarkPicks(slots, { Actor: [10, 11, 12, 13, 14, 15, 16], Flex: [30] });
assert.deepEqual(slots.map((s) => bench[s.pos]), [10, 11, 12, 13, 14, 15, 30, null], 'core actors first, then extras; Flex from the Flex list; an empty square stays empty');
assert.deepEqual(flexCandidates(collab, names).map((c) => [c.id, c.role]), [[30, 'Composer'], [40, 'Cinematographer'], [20, 'Writer']], 'Flex candidates: 2+ films in a crew role, each in their best role (composers by score credits)');
const fourOnly = scoreCrew({ slots, picks: { 1: 10, 5: 11, 7: 12, 3: 13 }, collab, topActors: top });
const full = scoreCrew({ slots, picks: bench, collab, topActors: top });
assert.ok(percentOf(fourOnly.total, full.total) < 100, 'the percent compares with the full benchmark');
assert.equal(percentOf(50, 40), 125);
assert.equal(percentOf(0, 0), 100);

/* hints: the highest-ranked unpicked benchmark actor, their most-voted film, never a name; 3 at most */
const filmsOf = (pid) => sharedFilms(anchor, pid, 'Actor');
assert.equal(filmsOf(11)[0].id, 106, 'most-voted shared film first');
const targets = [10, 11, 12, 13, 14, 15];
const h1 = nextHint({ targets, picked: new Set([10]), filmsOf });
assert.equal(h1.target, 11, 'skips an actor already picked');
assert.deepEqual(Object.keys(h1).sort(), ['film', 'target']);
assert.deepEqual(Object.keys(h1.film).sort(), ['id', 'poster', 'title', 'year'], 'a film, never a name');
assert.ok(!JSON.stringify(h1.film).includes('Eleven'));
const h2 = nextHint({ targets, picked: new Set([10]), hints: [h1], filmsOf });
assert.equal(h2.target, 12, 'then the next one down');
assert.notEqual(h2.film.id, h1.film.id, 'a film no earlier hint showed');
const h3 = nextHint({ targets, picked: new Set([10]), hints: [h1, h2], filmsOf });
assert.equal(nextHint({ targets, picked: new Set(), hints: [h1, h2, h3], filmsOf }), null, '3 hints at most');
assert.equal(nextHint({ targets: [10, 11], picked: new Set([10, 11]), filmsOf }), null, 'nothing left to hint');
assert.deepEqual(foundHints([h1, h2], { 1: 10, 5: 12 }), [false, true], 'a hint is found once its person is picked');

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

/* share: no names; squares only (amber center, purple 3+, dark under 3 or empty); crossovers, swaps, hints; the link */
const text = shareText({ number: 12, total: hinted.total, percent: 84, result: hinted, hints: 2, swaps: 1 });
const lines = text.split('\n');
assert.deepEqual(lines, [
  'Usual Suspects Crew #12',
  hinted.total + ' pts · 84%',
  '⬛🟪⬛', // 17 (1 film), 10 (+10), empty
  '🟪🟧🟪', // 12 (+6), score, 11 (+7)
  '🟪🟪⬛', // 30 (+10), 16 (2 films + deep cut = 4), empty
  'Crossovers 4 · Swaps 1 · Hints 2',
  SHARE_URL,
]);
assert.equal(SHARE_URL, 'https://usualsuspects-film.vercel.app/#/crew');
assert.ok(![...names.values()].some((n) => text.includes(n)), 'no names in the share text');
assert.ok(!/[⭐⬜]/u.test(text), 'no stars, only squares');
assert.equal(shareText({ number: null, total: 1, percent: 2, result: hinted, url: SHARE_URL + '/play/1' }).split('\n')[0], 'Usual Suspects Crew (free play)');

/* Play again: a random eligible director, never today's daily, never one played today */
const pool = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
for (let k = 0; k < 50; k++) {
  const a = playAgainAnchor(pool, { daily: 2, played: [3] }, Math.random);
  assert.ok(a.id === 1 || a.id === 4, 'never the daily (2) or a played one (3)');
}
assert.equal(playAgainAnchor(pool, { daily: 2, played: [1, 3, 4] }), null, 'none left');
assert.equal(playAgainAnchor(pool, { daily: 1 }, () => 0).id, 2);
assert.equal(playAgainAnchor(pool, { daily: 1 }, () => 0.99).id, 4);

console.log('crew tests passed');
