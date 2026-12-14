#!/usr/bin/env node
/*
 * Builds src/topConnections.json for the homepage: the "Top connections" table (every era x pairing) and the pairs
 * behind Featured connections (every FEATURED_POOL pair in src/featured.js). Run by hand when you want fresh numbers:
 *
 *   node scripts/build-top-connections.mjs
 *
 * Token: TMDB_TOKEN from the environment, else VITE_TMDB_TOKEN from .env (Read Access Token or v3 key). Never printed.
 *
 * Method
 * - SEEDS are names; each is resolved with /search/person (exact name, most popular match), so no ids are guessed.
 * - For each seed, /person/{id}/movie_credits lists their films. Kept: released films with at least MIN_VOTES votes,
 *   no documentaries, credited (not Self, archive or uncredited) cast or a key crew job. Each kept film's
 *   /movie/{id}?append_to_response=credits is fetched once.
 * - Counting is src/pairings.js, the one rule every surface uses: two people credited on the same film (cast at any
 *   billing, or a key crew job; never Self, archive footage or uncredited; never a short under 40 min). The bits say
 *   which pairings each film counts for (all cast & crew; actors + directors; actors + actors; directors + composers).
 * - A pair is ranked only if one side is a seed, so every shared film was crawled (counts are complete for films
 *   with MIN_VOTES+ votes). There is no popularity floor: Top connections ranks most projects together.
 * - Stored: the union of the top PER_WINDOW pairs of every era x pairing (the page shows at most 20, so its top 20 is
 *   exact) plus every Featured pool pair, each with its films as [year, collectionId or 0, pairing bits] and r, each
 *   person's usual role; and the full counts per era x pairing. The page computes every number from these.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES } from '../src/config.js';
import { FEATURED_POOL } from '../src/featured.js';
import { PAIRINGS, KEY_JOBS, ROLE_ORDER, isCountedCast, isCountedCrew, classifyFilm, isShort, gendered, rankPairs, connectionWindows, pairSummary, ALL_TIME } from '../src/pairings.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'src/topConnections.json');
const MIN_VOTES = 50;
const PER_WINDOW = 20; // pairs kept per era x pairing (the page shows up to 20)
const TARGET = 20; // warn when an era x pairing has fewer qualifying pairs than this
const MIN_ROWS = 8; // an era needs this many ALL pairs to get a button
const CONCURRENCY = 8;

const SEEDS = [
  // directors
  'Steven Spielberg', 'Martin Scorsese', 'Christopher Nolan', 'Quentin Tarantino', 'Tim Burton', 'Wes Anderson',
  'Joel Coen', 'David Fincher', 'Ridley Scott', 'Denis Villeneuve', 'Paul Thomas Anderson', 'Clint Eastwood',
  'Woody Allen', 'Spike Lee', 'Ron Howard', 'Robert Zemeckis', 'James Cameron', 'Peter Jackson', 'Guillermo del Toro',
  'Sofia Coppola', 'Francis Ford Coppola', 'Stanley Kubrick', 'Alfred Hitchcock', 'Steven Soderbergh',
  'Richard Linklater', 'Greta Gerwig', 'Ryan Coogler', 'Jordan Peele', 'Damien Chazelle', 'Edgar Wright',
  'Sam Raimi', 'David Lynch', 'Michael Mann', 'Guy Ritchie', 'Darren Aronofsky', 'Bong Joon Ho', 'Yorgos Lanthimos',
  'Taika Waititi', 'Kathryn Bigelow', 'Brian De Palma',
  // actors
  'Johnny Depp', 'Robert De Niro', 'Leonardo DiCaprio', 'Samuel L. Jackson', 'Jason Schwartzman', 'Bill Murray',
  'Tom Hanks', 'Meryl Streep', 'Denzel Washington', 'Michael Caine', 'Cate Blanchett', 'Michael B. Jordan',
  // composers, editors, cinematographers
  'John Williams', 'Hans Zimmer', 'Danny Elfman', 'Howard Shore', 'Alexandre Desplat', 'Thelma Schoonmaker',
  'Michael Kahn', 'Roger Deakins',
  // earlier eras, so the 1960s-1980s windows have enough pairs
  'Sergio Leone', 'Ennio Morricone', 'Billy Wilder', 'Jack Lemmon', 'Sidney Lumet', 'Robert Altman', 'Mike Nichols',
  'Blake Edwards', 'Henry Mancini', 'Don Siegel', 'John Carpenter', 'Federico Fellini', 'Nino Rota',
  'Ingmar Bergman', 'Akira Kurosawa', 'Toshirō Mifune', 'Bernard Herrmann', 'Jerry Goldsmith', 'John Hughes',
  'Mel Brooks', 'Gene Wilder', 'Burt Reynolds', 'Hal Needham', 'Walter Hill', 'John Landis', 'Ivan Reitman',
  'Rob Reiner', 'Barry Levinson', 'Oliver Stone', 'Sydney Pollack', 'Robert Redford', 'Paul Newman',
  'George Roy Hill', 'Peter Bogdanovich', 'John Cassavetes', 'Gena Rowlands', 'Woody Harrelson', 'Kevin Smith',
  // actors, for Actor + Actor across eras
  'Timothée Chalamet', 'Zendaya', 'Florence Pugh', 'Tom Holland', 'Ryan Gosling', 'Margot Robbie', 'Chris Hemsworth',
  'Chris Evans', 'Scarlett Johansson', 'Robert Downey Jr.', 'Dwayne Johnson', 'Kevin Hart', 'Ryan Reynolds',
  'Vin Diesel', 'Keanu Reeves', 'Tom Cruise', 'Brad Pitt', 'Matt Damon', 'George Clooney', 'Emma Stone',
  'Adam Sandler', 'Ben Stiller', 'Owen Wilson', 'Will Ferrell', 'Seth Rogen', 'Jennifer Aniston', 'Daniel Radcliffe',
  'Mark Hamill', 'Harrison Ford', 'Eddie Murphy', 'Jim Carrey', 'Sandra Bullock', 'Julia Roberts', 'Nicole Kidman',
  'Pedro Pascal', 'Jack Black', 'Steve Carell', 'Kristen Stewart', 'Hugh Jackman', 'Ian McKellen', 'Mike Myers',
  'Jackie Chan', 'Arnold Schwarzenegger', 'Sylvester Stallone', 'Bruce Willis', 'Mel Gibson', 'Christian Bale',
  'Al Pacino', 'Jack Nicholson', 'Dustin Hoffman', 'Diane Keaton', 'Kurt Russell', 'Richard Pryor', 'Dan Aykroyd',
  'Chevy Chase', 'Steve Martin', 'Goldie Hawn', 'Walter Matthau', 'Peter Cushing', 'Christopher Lee',
  'Elizabeth Taylor', 'Richard Burton', 'Rock Hudson', 'Doris Day', 'Dean Martin', 'Frank Sinatra', 'Jerry Lewis',
  'Sean Connery', 'Roger Moore', 'John Wayne', 'Steve McQueen', 'Peter Sellers', 'Shirley MacLaine',
  'Audrey Hepburn', 'Cary Grant', 'Marcello Mastroianni', 'Sophia Loren', 'Alain Delon', 'Jean-Paul Belmondo',
  'Catherine Deneuve', 'Lee Van Cleef', 'Takashi Shimura', 'Vincent Price', 'Robert Mitchum', 'Kirk Douglas',
  'Burt Lancaster', 'Charlton Heston', 'James Stewart', 'Lee Marvin', 'Charles Bronson', 'Joanne Woodward',
  'Julie Andrews', 'Tony Curtis', 'Gene Hackman',
  // screen duos, so Actor + Actor isn't missing its obvious pairs
  'Bud Spencer', 'Terence Hill', 'Stan Laurel', 'Oliver Hardy', 'Bud Abbott', 'Lou Costello', 'Cheech Marin',
  'Tommy Chong', 'Katharine Hepburn', 'Spencer Tracy', 'Humphrey Bogart', 'Lauren Bacall', 'Rupert Grint', 'Emma Watson',
  'Carrie Fisher', 'Simon Pegg', 'Nick Frost', 'Owen Wilson',
  // directors and composers, for Director + Composer across eras
  'Jean-Luc Godard', 'François Truffaut', 'Jacques Demy', 'Michel Legrand', 'Georges Delerue',
  'Michelangelo Antonioni', 'Luchino Visconti', 'Pier Paolo Pasolini', 'Roman Polanski', 'David Lean',
  'Maurice Jarre', 'John Barry', 'Terence Young', 'Guy Hamilton', 'Lewis Gilbert', 'John Sturges', 'Elmer Bernstein',
  'Roger Corman', 'Terence Fisher', 'James Bernard', 'Claude Chabrol', 'Robert Aldrich', 'Richard Lester',
  'Mario Bava', 'Masaki Kobayashi', 'Tōru Takemitsu', 'Masaru Sato', 'Jean-Pierre Melville', 'John Frankenheimer',
  'Norman Jewison', 'Howard Hawks', 'John Ford', 'Otto Preminger', 'Sam Peckinpah', 'Arthur Penn',
  'Franklin J. Schaffner', 'Robert Wise', 'William Wyler', 'Lalo Schifrin', 'Alan J. Pakula', 'Dario Argento',
  'Lucio Fulci', 'Pino Donaggio', 'Rainer Werner Fassbinder', 'Werner Herzog', 'Luis Buñuel', 'Sergio Corbucci',
  'Luca Guadagnino', 'James Gunn', 'Zack Snyder', 'Ari Aster', 'Robert Eggers', 'Mike Flanagan', 'Edward Berger',
  'M. Night Shyamalan', 'Kenneth Branagh', 'Rian Johnson', 'Christopher McQuarrie', 'Trent Reznor',
  'Ludwig Göransson', 'Jonny Greenwood', 'Michael Giacchino', 'Thomas Newman', 'James Newton Howard',
  'Alan Silvestri', 'Carter Burwell', 'Harry Gregson-Williams',
  // 1960s-1970s directors and composers, so Director + Composer has 20 pairs in those decades
  'Ishirō Honda', 'Akira Ifukube', 'Kon Ichikawa', 'Kihachi Okamoto', 'Hiroshi Teshigahara', 'Mario Monicelli',
  'Dino Risi', 'Armando Trovajoli', 'Pietro Germi', 'Carlo Rustichelli', 'Vittorio De Sica', 'Riz Ortolani',
  'Piero Piccioni', 'Louis Malle', 'Alain Resnais', 'Georges Lautner', 'Michel Magne', 'Gérard Oury', 'Francis Lai',
  'Claude Lelouch', 'Vladimir Cosma', 'Philippe Sarde', 'Claude Sautet', 'Pierre Jansen', 'Val Guest',
  'Freddie Francis', 'Roy Ward Baker', 'J. Lee Thompson', 'Joseph Losey', 'Tony Richardson', 'John Addison',
  'John Schlesinger', 'Bryan Forbes', 'Vincente Minnelli', 'George Cukor', 'Stanley Donen', 'Richard Quine',
  'George Duning', 'Andrew V. McLaglen', 'Henry Hathaway', 'Richard Fleischer', 'Jerry Fielding', 'Dimitri Tiomkin',
  'Miklós Rózsa', 'Alex North', 'Ernest Gold', 'André Previn', 'Johnny Mandel', 'Neal Hefti', 'Frank Tashlin',
  'Andrei Tarkovsky', 'Ingmar Bergman', 'Elia Kazan', 'Fred Zinnemann', 'Stanley Kubrick',
  'Sergio Sollima', 'Damiano Damiani', 'Duccio Tessari', 'Gillo Pontecorvo', 'Elio Petri', 'Bernardo Bertolucci',
  'Ettore Scola', 'Luigi Comencini', 'Seijun Suzuki', 'Masahiro Shinoda', 'Shōhei Imamura', 'Nagisa Ōshima',
  'Kaneto Shindō', 'Hideo Gosha', 'Kenji Misumi', 'Ken Russell', 'Ronald Neame', 'Peter Yates', 'Michael Winner',
  'Don Chaffey', 'Basil Dearden', 'Ken Annakin', 'Edward Dmytryk', 'Gordon Douglas', 'Burt Kennedy', 'Henry Koster',
  'Delmer Daves', 'Mark Robson', 'Martin Ritt', 'Robert Mulligan', 'Sidney J. Furie', 'Jacques Rivette',
  'Éric Rohmer', 'Henri Verneuil', 'Yves Robert', 'Robert Enrico', 'Costa-Gavras', 'Miloš Forman', 'Satyajit Ray',
  'Luis Bacalov', 'Bruno Nicolai', 'Francesco De Masi', 'Gianni Ferrio', 'Krzysztof Komeda', 
  'Ron Grainer', 'Malcolm Arnold', 'Ron Goodwin', 'Stanley Myers', 'Richard Rodney Bennett', 'Georges Garvarentz',
  'François de Roubaix', 'Hikaru Hayashi', 'Wolfgang Reitherman', 'Robert Stevenson', 'George Bruns', 'Jules Dassin',
  'Manos Hatzidakis', 'Michael Cacoyannis', 'Quincy Jones', 'Richard Brooks', 'Leonard Rosenman', 'Laurence Rosenthal',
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
async function api(path, params = {}) {
  const q = new URLSearchParams(params);
  if (!bearer) q.set('api_key', TOKEN);
  const url = 'https://api.themoviedb.org/3' + path + '?' + q;
  for (let attempt = 0; attempt < 5; attempt++) {
    calls++;
    const r = await fetch(url, { headers: bearer ? { Authorization: 'Bearer ' + TOKEN } : {} });
    if (r.status === 429) {
      await wait(1000 * (attempt + 1));
      continue;
    }
    if (!r.ok) throw new Error(path + ' -> HTTP ' + r.status);
    return r.json();
  }
  throw new Error(path + ' -> rate limited');
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) {
      const item = items[i++];
      await fn(item);
    }
  }));
}

/* ---------- crawl ---------- */
const t0 = Date.now();
const people = new Map(); // id -> { name, gender }
const seen = (p) => {
  if (!people.has(p.id)) people.set(p.id, { name: p.name, gender: p.gender || 0 });
};

const seeds = [];
await pool([...new Set(SEEDS)], CONCURRENCY, async (name) => {
  const res = await api('/search/person', { query: name });
  const exact = (res.results || []).filter((p) => p.name.toLowerCase() === name.toLowerCase());
  const p = exact.sort((a, b) => b.popularity - a.popularity)[0];
  if (!p) return console.warn('seed not found:', name);
  seeds.push(p.id);
  seen(p);
});
const seedSet = new Set(seeds);
for (const f of FEATURED_POOL) for (const s of [f.a, f.b]) if (!seedSet.has(s.id)) console.warn('featured person is not a seed (count may be incomplete):', s.name);
console.log('seeds resolved:', seeds.length, 'of', new Set(SEEDS).size);

const films = new Map(); // movie id -> year (collection id is read from the details call)
await pool(seeds, CONCURRENCY, async (id) => {
  const mc = await api('/person/' + id + '/movie_credits');
  const keep = (c) => c.release_date && (c.vote_count || 0) >= MIN_VOTES && !(c.genre_ids || []).includes(99);
  (mc.cast || []).filter((c) => keep(c) && isCountedCast(c)).forEach((c) => films.set(c.id, +c.release_date.slice(0, 4)));
  (mc.crew || []).filter((c) => keep(c) && KEY_JOBS.includes(c.job) && isCountedCrew(c)).forEach((c) => films.set(c.id, +c.release_date.slice(0, 4)));
});
console.log('films to fetch:', films.size);

/* "lo-hi" -> [film, …], each film [year, coll, bits, roleA, roleB] (role: ROLE_ORDER index). Compact: millions. */
const raw = new Map();
const R = (label) => ROLE_ORDER.indexOf(label === 'Actress' ? 'Actor' : label);
let done = 0;
let shorts = 0;
await pool([...films.keys()], CONCURRENCY, async (fid) => {
  let d;
  try {
    d = await api('/movie/' + fid, { append_to_response: 'credits' }); // one call: credits, collection, runtime
  } catch (e) {
    return console.warn('skip film', fid, e.message);
  }
  if (isShort(d)) return void shorts++;
  const cr = d.credits || {};
  (cr.cast || []).forEach(seen);
  (cr.crew || []).forEach(seen);
  const year = films.get(fid);
  const coll = d.belongs_to_collection ? d.belongs_to_collection.id : 0;
  classifyFilm(d, (id) => seedSet.has(id)).forEach(({ bits, la, lb }, key) => {
    let fl = raw.get(key);
    if (!fl) raw.set(key, (fl = []));
    fl.push([year, coll, bits, R(la), R(lb)]);
  });
  if (++done % 500 === 0) console.log('  ', done, '/', films.size, ' pairs so far', raw.size);
});
console.log('shorts under ' + RULES.minRuntimeCreator + ' min left out:', shorts);

const person = (id) => {
  const p = people.get(id) || {};
  return p.gender === 1 ? { id, name: p.name || String(id), g: 1 } : { id, name: p.name || String(id) };
};
/* Each person's usual role across the pair's films (most frequent; ROLE_ORDER breaks ties), gendered. */
const usual = (fl, k, g) => {
  const t = new Map();
  fl.forEach((f) => t.set(f[k], (t.get(f[k]) || 0) + 1));
  const best = [...t].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0][0];
  return gendered(ROLE_ORDER[best], g);
};

/* ---------- candidates: pairs with 2+ counted films ---------- */
const cands = [];
raw.forEach((fl, key) => {
  if (fl.length < 2) return;
  const [a, b] = key.split('-').map(Number);
  const A = person(a);
  const B = person(b);
  fl.sort((x, y) => x[0] - y[0]);
  cands.push({ a: A, b: B, r: [usual(fl, 3, A.g), usual(fl, 4, B.g)], films: fl.map(([y, c, bits]) => [y, c, bits]) });
});
raw.clear();
console.log('pairs with 2+ films:', cands.length);

const thisYear = new Date().getFullYear();
const eras = connectionWindows(thisYear);
const counts = {};
const tops = {};
for (const pr of PAIRINGS) {
  counts[pr.id] = {};
  tops[pr.id] = {};
  for (const w of eras) {
    const all = rankPairs(cands, w, pr.id);
    counts[pr.id][w.id] = all.length;
    tops[pr.id][w.id] = all.slice(0, PER_WINDOW);
  }
}

/* Stored pairs: the union of every era x pairing's top PER_WINDOW, plus every Featured pool pair (the homepage rotates through them). */
const pk = (x, y) => Math.min(x, y) + '-' + Math.max(x, y);
const keep = new Set(FEATURED_POOL.map((f) => pk(f.a.id, f.b.id)));
for (const pr of PAIRINGS) for (const w of eras) tops[pr.id][w.id].forEach((r) => keep.add(pk(r.a.id, r.b.id)));
const stored = cands.filter((p) => keep.has(pk(p.a.id, p.b.id)));
for (const f of FEATURED_POOL) if (!stored.some((p) => pk(p.a.id, p.b.id) === pk(f.a.id, f.b.id))) console.warn('no shared films found for', f.a.name, '+', f.b.name);

/* ---------- write: header pretty, one line per pair ---------- */
const head = {
  generatedAt: new Date().toISOString().slice(0, 10),
  method: { minVotes: MIN_VOTES, seeds: seeds.length, films: films.size, minRows: MIN_ROWS, perWindow: PER_WINDOW, minRuntime: RULES.minRuntimeCreator },
  /* qualifying pairs (2+ shared projects in the era) per pairing per era; the page hides eras below minRows */
  counts,
};
const body = JSON.stringify(head, null, 1).replace(/\n}$/, '');
writeFileSync(OUT, body + ',\n "pairs": [\n' + stored.map((p) => '  ' + JSON.stringify(p)).join(',\n') + '\n ]\n}\n');

const sig = (r) => r.rank + '. ' + r.a.name + ' × ' + r.b.name + ' (' + r.projects + ')';
console.log('TMDB calls:', calls, ' runtime:', Math.round((Date.now() - t0) / 1000) + 's');
console.log('featured pool:', FEATURED_POOL.map((f) => {
  const p = stored.find((x) => x.a.id === Math.min(f.a.id, f.b.id) && x.b.id === Math.max(f.a.id, f.b.id));
  return f.a.name + ' + ' + f.b.name + ' = ' + (p ? pairSummary(p, ALL_TIME, 'all').projects : 0);
}).join('; '));
console.log('qualifying pairs per era x pairing:');
console.table(Object.fromEntries(PAIRINGS.map((pr) => [pr.id, counts[pr.id]])));
for (const pr of PAIRINGS) for (const w of eras) if (counts[pr.id][w.id] < TARGET) console.warn('under ' + TARGET + ':', pr.id, w.id, counts[pr.id][w.id]);
console.log('stored pairs:', stored.length);
for (const pr of PAIRINGS) {
  console.log('top 10, all time, ' + pr.id + ':');
  tops[pr.id].all.slice(0, 10).forEach((r) => console.log('  ', sig(r), r.roles.join(' + '), r.first + '–' + r.last));
}
console.log('wrote', OUT);
