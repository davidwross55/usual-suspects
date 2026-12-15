/*
 * Homepage picks, edited by hand. Person ids were resolved once with TMDB /search/person (Dec 2026); don't guess them.
 * Counts for the featured pairs are not stored here: scripts/build-top-connections.mjs computes them from TMDB
 * credits and writes them to src/topConnections.json (every FEATURED_POOL pair is always stored).
 */

/* Homepage tagline, between the title and the search. */
export const TAGLINE = 'Follow the people who keep making movies together.';

/* "Try" quick picks: a mix of seasoned names (vet) and rising ones (rising). */
export const TRY = [
  { id: 1032, name: 'Martin Scorsese', tier: 'vet' },
  { id: 5064, name: 'Meryl Streep', tier: 'vet' },
  { id: 45400, name: 'Greta Gerwig', tier: 'vet' },
  { id: 505710, name: 'Zendaya', tier: 'rising' },
  { id: 5292, name: 'Denzel Washington', tier: 'vet' },
  { id: 2326151, name: 'Paul Mescal', tier: 'rising' },
  { id: 2195140, name: 'Ayo Edebiri', tier: 'rising' },
  { id: 1056121, name: 'Ryan Coogler', tier: 'rising' },
];

/*
 * Featured connections: a hand-curated pool; the homepage shows 3 a day, 2 buzz + 1 classic (pickFeatured in
 * src/rotation.js). Chosen Dec 2026 from a crawl of 545 people's films (see "Featured pool rules" in CLAUDE.md).
 * - a and b: TMDB person ids + names, in display order ("A × B"; director first in actor × director pairs). Ids came
 *   from TMDB credits; never guess them. Every person here has a TMDB profile photo.
 * - kind: 'actor-director' or 'actor-actor', the only pairings Featured allows. On 3+ shared films one directed and the
 *   other was billed top 5 (actor-director), or both were billed top 5 (actor-actor).
 * - tag: 'classic' (6+ shared projects over 10+ years, a pairing a film buff names first) or 'buzz' (6+ shared
 *   projects or 3 within 5 years, a shared film in the last 24 months or next 6, both people popular on TMDB).
 *   A pair that fits both is classic. `node scripts/build-top-connections.mjs --refresh-buzz` re-checks the buzz rules
 *   and reports pairs that entered or left; the tags here only change by hand.
 * - Every pool pair is stored in src/topConnections.json (the build script stores them all); the tests check that.
 */
const P = (aId, aName, bId, bName, kind, tag) => ({ a: { id: aId, name: aName }, b: { id: bId, name: bName }, kind, tag });
export const FEATURED_POOL = [
  // classic
  P(5026, 'Akira Kurosawa', 7450, 'Toshirō Mifune', 'actor-director', 'classic'),
  P(8500, 'John Ford', 4165, 'John Wayne', 'actor-director', 'classic'),
  P(1032, 'Martin Scorsese', 380, 'Robert De Niro', 'actor-director', 'classic'),
  P(6648, 'Ingmar Bergman', 11916, 'Liv Ullmann', 'actor-director', 'classic'),
  P(1243, 'Woody Allen', 3092, 'Diane Keaton', 'actor-director', 'classic'),
  P(510, 'Tim Burton', 85, 'Johnny Depp', 'actor-director', 'classic'),
  P(564, 'Richard Linklater', 569, 'Ethan Hawke', 'actor-director', 'classic'),
  P(89670, 'Stan Laurel', 78057, 'Oliver Hardy', 'actor-actor', 'classic'),
  P(5, 'Peter Cushing', 113, 'Christopher Lee', 'actor-actor', 'classic'),
  P(6598, 'Katharine Hepburn', 12147, 'Spencer Tracy', 'actor-actor', 'classic'),
  P(3151, 'Jack Lemmon', 6837, 'Walter Matthau', 'actor-actor', 'classic'),
  P(880, 'Ben Affleck', 1892, 'Matt Damon', 'actor-actor', 'classic'),
  P(31, 'Tom Hanks', 12898, 'Tim Allen', 'actor-actor', 'classic'),
  // buzz
  P(122423, 'Yorgos Lanthimos', 54693, 'Emma Stone', 'actor-director', 'buzz'),
  P(76422, 'Ric Roman Waugh', 17276, 'Gerard Butler', 'actor-director', 'buzz'),
  P(20400, 'Tim Story', 55638, 'Kevin Hart', 'actor-director', 'buzz'),
  P(18918, 'Dwayne Johnson', 55638, 'Kevin Hart', 'actor-actor', 'buzz'),
  P(3223, 'Robert Downey Jr.', 16828, 'Chris Evans', 'actor-actor', 'buzz'),
  P(19272, 'Joe Russo', 16828, 'Chris Evans', 'actor-director', 'buzz'),
  P(1576786, 'Renate Reinsve', 71610, 'Anders Danielsen Lie', 'actor-actor', 'buzz'),
  P(956, 'Guy Ritchie', 1222992, 'Eiza González', 'actor-director', 'buzz'),
  P(70851, 'Jack Black', 298410, 'Keegan-Michael Key', 'actor-actor', 'buzz'),
  P(1056121, 'Ryan Coogler', 135651, 'Michael B. Jordan', 'actor-director', 'buzz'),
  P(9033, 'Christopher McQuarrie', 500, 'Tom Cruise', 'actor-director', 'buzz'),
  P(500, 'Tom Cruise', 10182, 'Ving Rhames', 'actor-actor', 'buzz'),
  P(500, 'Tom Cruise', 11108, 'Simon Pegg', 'actor-actor', 'buzz'),
  P(3291, 'Hugh Grant', 388, 'Jim Broadbent', 'actor-actor', 'buzz'),
];

/*
 * Pins: put a pool pair first on a given day (New York date), e.g. { date: '2026-12-25', pair: 3 } (pool index) or
 * { date: '2026-12-25', pair: [1032, 380] } (the two person ids, either order). It must be a pool pair, so its count is
 * stored. The other two slots are picked as usual around it (the next buzz slot, then the classic slot).
 */
export const FEATURED_PINS = [];
