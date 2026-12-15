#!/usr/bin/env node
/*
 * Builds src/crewData.json for the "Assemble the crew" game (src/crew.js). Run by hand:
 *
 *   node scripts/build-crew.mjs
 *
 * Token: TMDB_TOKEN from the environment, else VITE_TMDB_TOKEN from .env. Never printed.
 *
 * - DIRECTORS are names; each resolves with /search/person (exact name, Directing department, most popular), so no
 *   ids are guessed. Each director's films go through crewData().anchorIndex, the exact code the page runs, so the
 *   build and the browser count the same way (films only, the one counting rule).
 * - wellKnown: the reference for "well-known" (WELL_KNOWN in src/crew.js). Everyone with 2+ films in a role with a
 *   listed director or a REF_ACTORS anchor (the actors give the director role its reference) has their
 *   /movie_credits read; the file stores the median votes per decade of their credits and, per role, 101 quantiles
 *   of TMDB popularity and of known-for votes.
 * - daily: the directors the daily game may deal (the puzzle quality gate, dailyEligible in src/crew.js): 6+ WELL-KNOWN
 *   actor candidates and a benchmark crew worth DAILY_MIN_BENCH (45)+ points, scored exactly as the page scores it
 *   (wellKnownRanked, benchmarkPicks, crossovers, scoreCrew); plus a TMDB photo and 5+ counted films as director.
 * A separate script (not build-top-connections.mjs) so the two data files can be rebuilt independently.
 * About 13,500 TMDB calls and 6 minutes from cold.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crewData } from '../src/crewData.js';
import { collaborators, candidates, rankRole, dailyEligible, knownForVotes, quantiles, wellKnownScore, isWellKnown, WELL_KNOWN, slotsFor, benchmarkPicks, scoreCrew, DAILY_MIN_BENCH } from '../src/crew.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'src/crewData.json');
const MIN_DIRECTED = 5; // counted films as director, so an actor who directed once is never the daily anchor

const DIRECTORS = [
  'Martin Scorsese', 'Steven Spielberg', 'Christopher Nolan', 'Quentin Tarantino', 'Tim Burton', 'Wes Anderson',
  'Joel Coen', 'David Fincher', 'Ridley Scott', 'Denis Villeneuve', 'Paul Thomas Anderson', 'Clint Eastwood',
  'Woody Allen', 'Spike Lee', 'Ron Howard', 'Robert Zemeckis', 'James Cameron', 'Peter Jackson', 'Guillermo del Toro',
  'Sofia Coppola', 'Francis Ford Coppola', 'Stanley Kubrick', 'Alfred Hitchcock', 'Steven Soderbergh',
  'Richard Linklater', 'Greta Gerwig', 'Ryan Coogler', 'Jordan Peele', 'Damien Chazelle', 'Edgar Wright', 'Sam Raimi',
  'David Lynch', 'Michael Mann', 'Guy Ritchie', 'Darren Aronofsky', 'Bong Joon Ho', 'Yorgos Lanthimos',
  'Taika Waititi', 'Kathryn Bigelow', 'Brian De Palma', 'Sergio Leone', 'Billy Wilder', 'Sidney Lumet',
  'Robert Altman', 'Mike Nichols', 'Blake Edwards', 'Don Siegel', 'John Carpenter', 'Federico Fellini',
  'Ingmar Bergman', 'Akira Kurosawa', 'John Hughes', 'Mel Brooks', 'John Landis', 'Ivan Reitman', 'Rob Reiner',
  'Barry Levinson', 'Oliver Stone', 'Sydney Pollack', 'Peter Bogdanovich', 'John Cassavetes', 'Kevin Smith',
  'Jean-Luc Godard', 'François Truffaut', 'Roman Polanski', 'David Lean', 'Howard Hawks', 'John Ford',
  'Sam Peckinpah', 'Elia Kazan', 'Luca Guadagnino', 'James Gunn', 'Zack Snyder', 'Ari Aster', 'Robert Eggers',
  'Mike Flanagan', 'M. Night Shyamalan', 'Kenneth Branagh', 'Rian Johnson', 'Christopher McQuarrie', 'Pedro Almodóvar',
  'Hirokazu Kore-eda', 'Park Chan-wook', 'Jim Jarmusch', 'Todd Haynes', 'Noah Baumbach', 'Sean Baker', 'Alex Garland',
  'Matt Reeves', 'Barry Jenkins', 'Jeff Nichols', 'Danny Boyle', 'Paul Verhoeven', 'Terry Gilliam', 'Joe Dante',
  'Wes Craven', 'George A. Romero', 'Richard Donner', 'John McTiernan', 'Tony Scott', 'Michael Bay', 'Paul Greengrass',
  'Sam Mendes', 'Ang Lee', 'Alejandro G. Iñárritu', 'Alfonso Cuarón', 'Spike Jonze', 'Paul Feig', 'Adam McKay',
  'Judd Apatow', 'Todd Phillips', 'Jon Favreau', 'Bryan Singer', 'Gore Verbinski', 'Frank Darabont', 'Cameron Crowe',
  'Lars von Trier', 'Michael Haneke', 'Wong Kar-wai', 'Zhang Yimou', 'Werner Herzog', 'Terrence Malick',
  'Peter Weir', 'Baz Luhrmann', 'Dennis Dugan', 'Tim Story', 'Shawn Levy', 'Jon M. Chu', 'Chad Stahelski',
  'David Leitch', 'Paul W. S. Anderson', 'Roland Emmerich', 'Luc Besson', 'Jean-Pierre Jeunet', 'Steve McQueen',
];
/* Reference actors: the actor-anchor side of the well-known reference (who counts as a well-known director). */
const REF_ACTORS = [
  'Leonardo DiCaprio', 'Tom Hanks', 'Meryl Streep', 'Robert De Niro', 'Denzel Washington', 'Cate Blanchett', 'Brad Pitt',
  'Scarlett Johansson', 'Tom Cruise', 'Nicole Kidman', 'Samuel L. Jackson', 'Julia Roberts', 'Matt Damon', 'Viola Davis',
  'Cary Grant', 'James Stewart', 'Toshirō Mifune', 'Marcello Mastroianni', 'Jack Nicholson', 'Al Pacino',
  'Frances McDormand', 'Bill Murray', 'Christian Bale', 'Michael Caine', 'Gene Hackman', 'Morgan Freeman',
  'Robert Pattinson', 'Florence Pugh', 'Timothée Chalamet', 'Zendaya', 'Ryan Gosling', 'Emma Stone', 'Adam Sandler',
  'Owen Wilson', 'Keanu Reeves', 'Harrison Ford', 'Clint Eastwood', 'Sophia Loren', 'Audrey Hepburn', 'Humphrey Bogart',
];
const ROLES = ['Actor', 'Director', 'Composer', 'Cinematographer', 'Editor', 'Writer', 'Producer'];
const CREW = ['Actor', 'Composer', 'Cinematographer', 'Editor', 'Writer', 'Producer']; // the roles on a director's board
const TODAY = new Date().toISOString().slice(0, 10);

/* ---------- TMDB ---------- */
function token() {
  if (process.env.TMDB_TOKEN) return process.env.TMDB_TOKEN.trim();
  try {
    const m = readFileSync(join(ROOT, '.env'), 'utf8').match(/^VITE_TMDB_TOKEN=(.*)$/m);
    if (m && m[1].trim()) return m[1].trim();
  } catch {}
  console.error('No TMDB token: set TMDB_TOKEN or VITE_TMDB_TOKEN in .env');
  process.exit(1);
}
const TOKEN = token();
const bearer = TOKEN.startsWith('eyJ');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = 0;
const cache = new Map();
function api(path, params = {}) {
  const q = new URLSearchParams(params);
  if (!bearer) q.set('api_key', TOKEN);
  const url = 'https://api.themoviedb.org/3' + path + '?' + q;
  if (cache.has(url)) return cache.get(url);
  const p = (async () => {
    for (let attempt = 0; attempt < 6; attempt++) {
      calls++;
      let r;
      try {
        r = await fetch(url, { headers: bearer ? { Authorization: 'Bearer ' + TOKEN } : {} });
      } catch {
        await wait(1000 * (attempt + 1));
        continue;
      }
      if (r.status === 429 || r.status >= 500) {
        await wait(1000 * (attempt + 1));
        continue;
      }
      if (!r.ok) throw new Error(path + ' -> HTTP ' + r.status);
      return r.json();
    }
    throw new Error(path + ' -> failed');
  })();
  cache.set(url, p);
  return p;
}
export { api };

const t0 = Date.now();
const data = crewData(api, { concurrency: 8, today: TODAY });
const previous = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')).daily || [] : [];

/* 1. every anchor's index and benchmark candidates */
const resolve = async (name, dept) => {
  const res = await api('/search/person', { query: name });
  /* exact name; the expected department first, else the most popular (Eastwood and Gerwig are listed under Acting) */
  return (res.results || []).filter((x) => x.name.toLowerCase() === name.toLowerCase()).sort((a, b) => (b.known_for_department === dept) - (a.known_for_department === dept) || b.popularity - a.popularity)[0];
};
const anchors = [];
const cands = Object.fromEntries(ROLES.map((r) => [r, new Map()])); // role -> pid -> popularity
for (const [list, dept] of [[DIRECTORS, 'Directing'], [REF_ACTORS, 'Acting']]) {
  for (const name of [...new Set(list)]) {
    const p = await resolve(name, dept);
    if (!p) {
      console.warn('not found:', name);
      continue;
    }
    const anchor = await data.anchorIndex(p.id);
    const collab = collaborators(anchor);
    const roles = dept === 'Directing' ? CREW : ROLES;
    const lists = Object.fromEntries(roles.map((r) => [r, candidates(collab, r, anchor.names).map((c) => c.id)]));
    /* the reference: everyone with 2+ films in the role (no billing gate: that is a benchmark rule, not a measure of fame) */
    roles.forEach((r) => rankRole(collab, r === 'Composer' ? 'Score' : r, anchor.names, 2).forEach((c) => cands[r].set(c.id, anchor.pops.get(c.id) || 0)));
    anchors.push({ dept, anchor, lists });
  }
}

/* 2. the reference: decade medians, then known-for votes per candidate and role */
const ids = [...new Set(ROLES.flatMap((r) => [...cands[r].keys()]))];
const mcs = new Map();
let next = 0;
await Promise.all(Array.from({ length: 12 }, async () => {
  while (next < ids.length) {
    const id = ids[next++];
    try {
      mcs.set(id, await api('/person/' + id + '/movie_credits'));
    } catch {}
  }
}));
/* decade medians over the reference people's credits (a film counts once per credit, so the median is "a typical
   credit of theirs in that decade", not the long tail of obscure films) */
const counted = (x) => x.release_date && x.release_date <= TODAY && (x.vote_count || 0) >= 50 && !(x.genre_ids || []).includes(99);
const byDecade = {};
mcs.forEach((mc) => [...(mc.cast || []), ...(mc.crew || [])].filter(counted).forEach((x) => (byDecade[Math.floor(+x.release_date.slice(0, 4) / 10) * 10] ||= []).push(x.vote_count)));
const decades = {};
Object.keys(byDecade).sort().forEach((d) => {
  const v = byDecade[d].sort((a, b) => a - b);
  decades[d] = v[Math.floor(v.length / 2)];
});
const kvOf = new Map(); // 'pid:role' -> known-for votes
const wellKnown = { decades, roles: {} };
for (const role of ROLES) {
  const pops = [];
  const kvs = [];
  cands[role].forEach((pop, id) => {
    if (!mcs.has(id)) return;
    const kv = knownForVotes(mcs.get(id), role, decades, TODAY);
    kvOf.set(id + ':' + role, kv);
    pops.push(pop);
    kvs.push(kv);
  });
  wellKnown.roles[role] = { n: pops.length, pop: quantiles(pops), kv: quantiles(kvs) };
}
const score = (id, role) => (kvOf.has(id + ':' + role) ? wellKnownScore({ pop: cands[role].get(id), kv: kvOf.get(id + ':' + role) }, role, wellKnown) : -1);
const shares = Object.fromEntries(ROLES.map((r) => {
  const all = [...cands[r].keys()].filter((id) => kvOf.has(id + ':' + r));
  return [r, all.length ? Math.round((100 * all.filter((id) => isWellKnown(score(id, r), r)).length) / all.length) + '%' : '-'];
}));

/* 3. the quality gate: well-known actors and the benchmark crew, scored as the page scores it */
const daily = [];
const report = [];
const slots = slotsFor('director');
for (const { dept, anchor, lists } of anchors) {
  if (dept !== 'Directing') continue;
  const collab = collaborators(anchor);
  const actors = lists.Actor.filter((id) => isWellKnown(score(id, 'Actor'), 'Actor')).length;
  const { ranked } = await data.wellKnownRanked(anchor, collab, wellKnown, { Actor: 6, Flex: 2 });
  const picks = benchmarkPicks(slots, ranked);
  const shared = data.pairGetter(await data.crossovers(Object.values(picks), anchor));
  const bench = scoreCrew({ slots, picks, collab, topActors: ranked.Actor, shared }).total;
  const directed = anchor.films.filter((f) => f.people.get(anchor.id).has('Director')).length;
  const ok = dailyEligible({ actors, bench }) && !!anchor.photo && directed >= MIN_DIRECTED;
  if (ok) daily.push({ id: anchor.id, name: anchor.name, bench });
  report.push({ director: anchor.name, directed, actors, bench, ok: ok ? 'daily' : '' });
}
const out = { generatedAt: TODAY, daily: daily.sort((a, b) => a.id - b.id), wellKnown };
writeFileSync(OUT, JSON.stringify(out) + '\n');
console.table(report);
const now = new Set(daily.map((d) => d.id));
const wasIds = new Set(previous.map((d) => d.id));
console.log('well-known thresholds', JSON.stringify(WELL_KNOWN.threshold), 'keep', JSON.stringify(shares), 'of', JSON.stringify(Object.fromEntries(ROLES.map((r) => [r, wellKnown.roles[r].n]))));
console.log('decade medians', JSON.stringify(decades));
console.log('daily-eligible:', daily.length, 'of', report.length);
const why = (name) => {
  const r = report.find((x) => x.director === name);
  return r ? name + ' (' + [r.actors < 6 && r.actors + ' actors', r.bench < DAILY_MIN_BENCH && 'bench ' + r.bench].filter(Boolean).join(', ') + ')' : name;
};
console.log('fell out:', previous.filter((d) => !now.has(d.id)).map((d) => why(d.name)).join(', ') || 'none');
console.log('new in:', daily.filter((d) => !wasIds.has(d.id)).map((d) => d.name).join(', ') || 'none');
console.log('TMDB calls:', calls, ' runtime:', Math.round((Date.now() - t0) / 1000) + 's');
console.log('wrote', OUT);
