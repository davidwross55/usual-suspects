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
 * - daily: the directors the daily game may deal (dailyEligible in src/crew.js): 6+ actors, 1+ composer and 1+
 *   cinematographer with 2+ shared films in that role, a TMDB photo and 5+ counted films as director.
 * - composers / dps: the decoy pools for the bonus slots: everyone credited in that role on 3+ of the crawled films,
 *   with their first and last year there (decoyCandidates matches careers by era).
 * A separate script (not build-top-connections.mjs) so the two data files can be rebuilt independently.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crewData } from '../src/crewData.js';
import { collaborators, rankRole, dailyEligible } from '../src/crew.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'src/crewData.json');
const POOL_MIN = 3;
const POOL_MAX = 250;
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
const data = crewData(api, { concurrency: 8 });
const daily = [];
const pools = { Composer: new Map(), Cinematographer: new Map() };
const report = [];
for (const name of [...new Set(DIRECTORS)]) {
  const res = await api('/search/person', { query: name });
  /* exact name; a Directing match first, else the most popular (Eastwood and Gerwig are listed under Acting) */
  const p = (res.results || []).filter((x) => x.name.toLowerCase() === name.toLowerCase()).sort((a, b) => (b.known_for_department === 'Directing') - (a.known_for_department === 'Directing') || b.popularity - a.popularity)[0];
  if (!p) {
    console.warn('director not found:', name);
    continue;
  }
  const anchor = await data.anchorIndex(p.id);
  const collab = collaborators(anchor);
  const c = {
    actors: rankRole(collab, 'Actor', anchor.names, 2).length,
    composers: rankRole(collab, 'Composer', anchor.names, 2).length,
    dps: rankRole(collab, 'Cinematographer', anchor.names, 2).length,
  };
  const directed = anchor.films.filter((f) => f.people.get(anchor.id).has('Director')).length;
  const ok = dailyEligible(c) && !!anchor.photo && directed >= MIN_DIRECTED;
  if (ok) daily.push({ id: p.id, name: p.name });
  report.push([p.name, directed, c.actors, c.composers, c.dps, ok ? 'daily' : '']);
  anchor.films.forEach((f) => f.people.forEach((roles, id) => {
    for (const role of ['Composer', 'Cinematographer']) {
      if (!roles.has(role) || id === anchor.id) continue;
      const m = pools[role];
      const e = m.get(id) || { id, name: anchor.names.get(id), films: new Set(), from: f.year, to: f.year };
      e.films.add(f.id);
      e.from = Math.min(e.from, f.year);
      e.to = Math.max(e.to, f.year);
      m.set(id, e);
    }
  }));
}
const poolOf = (m) => [...m.values()].filter((e) => e.films.size >= POOL_MIN).sort((a, b) => b.films.size - a.films.size || a.id - b.id).slice(0, POOL_MAX).map((e) => ({ id: e.id, name: e.name, from: e.from, to: e.to, n: e.films.size }));
const out = { generatedAt: new Date().toISOString().slice(0, 10), daily: daily.sort((a, b) => a.id - b.id), composers: poolOf(pools.Composer), dps: poolOf(pools.Cinematographer) };
writeFileSync(OUT, JSON.stringify(out, null, 0).replace(/\},\{/g, '},\n{') + '\n');
console.table(report.map(([n, f, a, c, d, ok]) => ({ director: n, directed: f, actors2: a, composers2: c, dps2: d, ok })));
console.log('daily-eligible:', daily.length, 'of', report.length, '| composers pool:', out.composers.length, '| dps pool:', out.dps.length);
console.log('TMDB calls:', calls, ' runtime:', Math.round((Date.now() - t0) / 1000) + 's');
console.log('wrote', OUT);
