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
 * - daily: the ACTORS the daily game may deal (the puzzle quality gate, dailyEligible in src/crew.js): a Tier 1
 *   well-known score (isTier1: household names), 6+ WELL-KNOWN co-star candidates, 1+ well-known director with 2+
 *   films together, and a benchmark crew (the actor board) worth DAILY_MIN_BENCH (40)+ points (under THIN_BENCH, 45, flagged "thin" in the report), scored exactly as the
 *   page scores it (wellKnownRanked, benchmarkPicks, crossovers, scoreCrew); plus a TMDB photo. ACTORS are names,
 *   resolved like the directors (Acting department first).
 * - directors: the directors that pass the same gate on the director board (6+ well-known actors, 40+ points, 5+
 *   counted films directed), for free play's "Deal me a random director".
 * Set CREW_REPORT=/path/file.json to also write every actor's benchmark crew, slot by slot, and CREW_CACHE=/dir to keep
 * TMDB responses on disk between runs (both for tuning).
 * A separate script (not build-top-connections.mjs) so the two data files can be rebuilt independently.
 * About 30,000 TMDB calls and 6-8 minutes from cold.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crewData } from '../src/crewData.js';
import { collaborators, candidates, rankRole, dailyEligible, knownForVotes, quantiles, wellKnownScore, isWellKnown, WELL_KNOWN, slotsFor, benchmarkPicks, gateCounts, benchNeed, scoreCrew, placedRole, DAILY_MIN_BENCH, THIN_BENCH, TIER1, isTier1, WEIGHTS } from '../src/crew.js';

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
/* Daily anchor candidates: household names across eras (the Tier 1 score and the gate decide who plays). */
const ACTORS = [
  'Robert De Niro', 'Tom Hanks', 'Tom Cruise', 'Meryl Streep', 'Leonardo DiCaprio', 'Al Pacino', 'Brad Pitt',
  'Denzel Washington', 'Morgan Freeman', 'Jack Nicholson', 'Harrison Ford', 'Samuel L. Jackson', 'Bruce Willis',
  'Johnny Depp', 'Matt Damon', 'Ben Affleck', 'George Clooney', 'Julia Roberts', 'Nicole Kidman', 'Cate Blanchett',
  'Scarlett Johansson', 'Sandra Bullock', 'Will Smith', 'Keanu Reeves', 'Robin Williams', 'Jim Carrey', 'Adam Sandler',
  'Ben Stiller', 'Owen Wilson', 'Bill Murray', 'Eddie Murphy', 'Steve Martin', 'Christian Bale', 'Hugh Jackman',
  'Russell Crowe', 'Anthony Hopkins', 'Michael Caine', 'Gene Hackman', 'Dustin Hoffman', 'Clint Eastwood',
  'Sean Connery', 'Arnold Schwarzenegger', 'Sylvester Stallone', 'Mel Gibson', 'Kevin Costner', 'Nicolas Cage',
  'John Travolta', 'Joaquin Phoenix', 'Ryan Gosling', 'Emma Stone', 'Jennifer Lawrence', 'Natalie Portman',
  'Anne Hathaway', 'Kate Winslet', 'Charlize Theron', 'Angelina Jolie', 'Halle Berry', 'Viola Davis',
  'Frances McDormand', 'Jodie Foster', 'Susan Sarandon', 'Sigourney Weaver', 'Michelle Pfeiffer', 'Glenn Close',
  'Diane Keaton', 'Jessica Lange', 'Julianne Moore', 'Amy Adams', 'Emma Thompson', 'Helen Mirren', 'Judi Dench',
  'Maggie Smith', 'Gary Oldman', 'Ralph Fiennes', 'Liam Neeson', 'Daniel Day-Lewis', 'Philip Seymour Hoffman',
  'Jeff Bridges', 'Woody Harrelson', 'Matthew McConaughey', 'Mark Wahlberg', 'Jake Gyllenhaal', 'Edward Norton',
  'Benicio del Toro', 'Javier Bardem', 'Willem Dafoe', 'Christopher Walken', 'Steve Buscemi', 'John Goodman',
  'Harvey Keitel', 'Joe Pesci', 'Robert Downey Jr.', 'Chris Evans', 'Chris Hemsworth', 'Ryan Reynolds',
  'Dwayne Johnson', 'Vin Diesel', 'Jason Statham', 'Jackie Chan', 'Will Ferrell', 'Seth Rogen', 'Jonah Hill',
  'Paul Rudd', 'Steve Carell', 'Tom Hardy', 'Michael Fassbender', 'Cillian Murphy', 'Timothée Chalamet', 'Zendaya',
  'Florence Pugh', 'Robert Pattinson', 'Kristen Stewart', 'Margot Robbie', 'Saoirse Ronan', 'Paul Newman',
  'Robert Redford', 'Marlon Brando', 'James Stewart', 'Cary Grant', 'Humphrey Bogart', 'Audrey Hepburn',
  'Marilyn Monroe', 'Katharine Hepburn', 'Spencer Tracy', 'Bette Davis', 'Henry Fonda', 'John Wayne', 'Gregory Peck',
  'Jack Lemmon', 'Walter Matthau', 'Sophia Loren', 'Grace Kelly', 'Elizabeth Taylor', 'Steve McQueen', 'Burt Reynolds',
  'Sean Penn', 'Tim Robbins', 'Kurt Russell', 'Michael Douglas', 'Danny DeVito', 'Toshirō Mifune',
  'Marcello Mastroianni', 'Jean-Paul Belmondo', 'Gérard Depardieu', 'Isabelle Huppert', 'Penélope Cruz',
  'Song Kang-ho', 'Tilda Swinton', 'Hugh Grant', 'Colin Firth', 'Goldie Hawn', 'Cameron Diaz', 'Drew Barrymore',
  'Reese Witherspoon', 'Jennifer Aniston', 'Whoopi Goldberg', 'Tommy Lee Jones', 'Ed Harris', 'Laurence Fishburne',
  'Forest Whitaker', 'Don Cheadle', 'Idris Elba', 'Daniel Craig', 'Pierce Brosnan', 'Roger Moore', 'Ian McKellen',
  'Elijah Wood', 'Daniel Radcliffe', 'Emma Watson', 'Kirsten Dunst', 'Tobey Maguire', 'Andrew Garfield',
  'Tom Holland', 'Chris Pratt', 'Zoe Saldaña', 'Oscar Isaac', 'Adam Driver', 'Ethan Hawke', 'Uma Thurman',
  'John Cusack', 'Jeff Goldblum', 'Laura Dern', 'Michael Keaton', 'Jack Black', 'Danny Glover', 'Gene Wilder',
  'Peter Sellers', 'Alec Guinness', "Peter O'Toole", 'Max von Sydow', 'Liv Ullmann', 'Jason Schwartzman',
  'Tony Leung Chiu-wai', 'Catherine Deneuve', 'Alain Delon', 'Ingrid Bergman', 'Kate Hudson',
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
/* CREW_CACHE=/some/dir keeps responses on disk between runs (for tuning; never commit it) */
const DISK = process.env.CREW_CACHE || null;
if (DISK) mkdirSync(DISK, { recursive: true });
const cache = new Map();
function api(path, params = {}) {
  const q = new URLSearchParams(params);
  if (!bearer) q.set('api_key', TOKEN);
  const url = 'https://api.themoviedb.org/3' + path + '?' + q;
  if (cache.has(url)) return cache.get(url);
  const disk = DISK && join(DISK, createHash('sha1').update(path + '?' + new URLSearchParams(params)).digest('hex') + '.json');
  const p = (async () => {
    if (disk && existsSync(disk)) return JSON.parse(readFileSync(disk, 'utf8'));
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
      const j = await r.json();
      if (disk) writeFileSync(disk, JSON.stringify(j));
      return j;
    }
    throw new Error(path + ' -> failed');
  })();
  cache.set(url, p);
  return p;
}
export { api };

const t0 = Date.now();
const data = crewData(api, { concurrency: 8, today: TODAY });

/* 1. every anchor's index and benchmark candidates */
const resolve = async (name, dept) => {
  const res = await api('/search/person', { query: name });
  /* exact name; the expected department first, else the most popular (Eastwood and Gerwig are listed under Acting) */
  return (res.results || []).filter((x) => x.name.toLowerCase() === name.toLowerCase()).sort((a, b) => (b.known_for_department === dept) - (a.known_for_department === dept) || b.popularity - a.popularity)[0];
};
const anchors = [];
const cands = Object.fromEntries(ROLES.map((r) => [r, new Map()])); // role -> pid -> popularity
const notFound = [];
/* reference: the directors and REF_ACTORS (as before, so the well-known percentiles stay put); ACTORS are daily
   candidates only */
for (const [list, dept, isRef] of [[DIRECTORS, 'Directing', true], [REF_ACTORS, 'Acting', true], [ACTORS, 'Acting', false]]) {
  for (const name of [...new Set(list)]) {
    const p = await resolve(name, dept);
    if (!p) {
      console.warn('not found:', name);
      notFound.push(name);
      continue;
    }
    const known = anchors.find((a) => a.anchor.id === p.id);
    if (known) {
      if (dept === 'Acting') known.candidate = true;
      continue;
    }
    const anchor = await data.anchorIndex(p.id);
    const collab = collaborators(anchor);
    const roles = dept === 'Directing' ? CREW : ROLES;
    const lists = Object.fromEntries(roles.map((r) => [r, candidates(collab, r, anchor.names).map((c) => c.id)]));
    /* the reference: everyone with 2+ films in the role (no billing gate: that is a benchmark rule, not a measure of fame) */
    if (isRef) roles.forEach((r) => rankRole(collab, r === 'Composer' ? 'Score' : r, anchor.names, 2).forEach((c) => cands[r].set(c.id, anchor.pops.get(c.id) || 0)));
    anchors.push({ dept, anchor, lists, candidate: dept === 'Acting' && !isRef ? true : false, name });
  }
}
/* every REF_ACTOR is also a daily candidate */
anchors.forEach((a) => a.dept === 'Acting' && ACTORS.includes(a.name) && (a.candidate = true));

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

/* 3. the quality gate, directors (free play's random deal): well-known actors and the benchmark crew */
const directors = [];
const report = [];
const dSlots = slotsFor('director');
for (const { dept, anchor, lists } of anchors) {
  if (dept !== 'Directing') continue;
  const collab = collaborators(anchor);
  const actors = lists.Actor.filter((id) => isWellKnown(score(id, 'Actor'), 'Actor')).length;
  const { ranked, real, franchise } = await data.wellKnownRanked(anchor, collab, wellKnown, benchNeed(dSlots));
  const picks = benchmarkPicks(dSlots, real, collab, franchise);
  const shared = data.pairGetter(await data.crossovers(Object.values(picks), anchor));
  const bench = scoreCrew({ slots: dSlots, picks, collab, topActors: ranked.Actor, shared }).total;
  const directed = anchor.films.filter((f) => f.people.get(anchor.id).has('Director')).length;
  const ok = dailyEligible({ actors, bench }, 'director') && !!anchor.photo && directed >= MIN_DIRECTED;
  if (ok) directors.push({ id: anchor.id, name: anchor.name, bench });
  report.push({ director: anchor.name, directed, actors, bench, ok: ok ? 'yes' : '' });
}

/* 4. the daily gate, actors: Tier 1, 6+ well-known co-stars, a well-known director, a 40+ benchmark (actor board) */
const daily = [];
const aReport = [];
const details = [];
const aSlots = slotsFor('actor');
const tierScores = [];
for (const a of anchors) {
  if (!a.candidate) continue;
  const { anchor } = a;
  const mc = await api('/person/' + anchor.id + '/movie_credits');
  const tier = wellKnownScore({ pop: anchor.pops.get(anchor.id) || 0, kv: knownForVotes(mc, 'Actor', decades, TODAY) }, 'Actor', wellKnown);
  tierScores.push(tier);
  const collab = collaborators(anchor);
  const { ranked, real, franchise } = await data.wellKnownRanked(anchor, collab, wellKnown, benchNeed(aSlots));
  const picks = benchmarkPicks(aSlots, real, collab, franchise);
  const shared = data.pairGetter(await data.crossovers(Object.values(picks), anchor));
  const res = scoreCrew({ slots: aSlots, picks, collab, topActors: ranked.Actor, shared });
  const { actors, directors: dirs } = gateCounts(aSlots, collab, ranked); // the same count as free play's gate
  const why = [
    !isTier1(tier) && 'below Tier 1 (' + tier.toFixed(2) + ')',
    actors < 6 && actors + ' well-known co-stars',
    dirs < 1 && 'no well-known director with 2+ films',
    res.total < DAILY_MIN_BENCH && 'benchmark ' + res.total,
    !anchor.photo && 'no photo',
  ].filter(Boolean);
  const thin = !why.length && res.total < THIN_BENCH; // eligible, but under the old 45-point gate
  if (!why.length) daily.push({ id: anchor.id, name: anchor.name, bench: res.total });
  aReport.push({ actor: anchor.name, tier: +tier.toFixed(3), films: anchor.films.length, actors, dirs, bench: res.total, ok: why.length ? '' : thin ? 'daily (thin)' : 'daily', why: why.join('; ') });
  details.push({
    name: anchor.name, tier: +tier.toFixed(3), bench: res.total, ok: !why.length, thin, why,
    slots: aSlots.map((s) => {
      const r = res.slots.find((x) => x.pos === s.pos);
      const pid = r.pid;
      return { pos: s.pos, label: s.label, core: s.core, name: pid ? anchor.names.get(pid) : null, role: pid ? placedRole(s, collab, pid) : null, films: r.films, base: r.base, deepCut: r.deepCut, points: r.points, weak: !pid || r.points < WEIGHTS.wellScored };
    }),
    crossovers: res.crossovers.map((l) => ({ a: anchor.names.get(l.a), b: anchor.names.get(l.b), points: l.points, films: l.films.map((f) => f.title + ' (' + f.year + ')') })),
  });
}
const out = { generatedAt: TODAY, daily: daily.sort((a, b) => a.id - b.id), directors: directors.sort((a, b) => a.id - b.id), wellKnown };
writeFileSync(OUT, JSON.stringify(out) + '\n');
if (process.env.CREW_REPORT) writeFileSync(process.env.CREW_REPORT, JSON.stringify({ actors: aReport, details, directors: report, tierScores }, null, 1));
console.table(report);
console.table(aReport);
console.log('well-known thresholds', JSON.stringify(WELL_KNOWN.threshold), 'keep', JSON.stringify(shares), 'of', JSON.stringify(Object.fromEntries(ROLES.map((r) => [r, wellKnown.roles[r].n]))));
console.log('decade medians', JSON.stringify(decades));
console.log('Tier 1 cutoff', TIER1, '- candidates at or above:', tierScores.filter(isTier1).length, 'of', tierScores.length);
console.log('directors eligible (free play deal):', directors.length, 'of', report.length);
console.log('DAILY (actors) eligible:', daily.length, 'of', aReport.length);
console.log('thin (benchmark under ' + THIN_BENCH + '):', aReport.filter((r) => r.ok === 'daily (thin)').map((r) => r.actor + ' ' + r.bench).join(', '));
console.log('daily:', daily.map((d) => d.name).sort().join(', '));
console.log('fell out:\n' + aReport.filter((r) => !r.ok).map((r) => '  ' + r.actor + ': ' + r.why).join('\n'));
if (notFound.length) console.log('not found:', notFound.join(', '));
console.log('TMDB calls:', calls, ' runtime:', Math.round((Date.now() - t0) / 1000) + 's');
console.log('wrote', OUT);
