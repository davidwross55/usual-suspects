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
 * Featured connections: a hand-curated pool; the homepage shows 3 of them, rotating daily (pickFeatured in
 * src/rotation.js). Edit freely:
 * - a and b are TMDB person ids + names, in display order ("A × B"). Take ids from src/topConnections.json or
 *   /search/person; never guess them. Every person here has a TMDB profile photo (checked Dec 2026).
 * - kind is the pair's role pairing ("actor-director", …: the two usual roles from topConnections.json, sorted,
 *   Actress counted as actor). The rotation uses it to mix pairings; test/featured.test.mjs checks it against the
 *   data, so a wrong kind fails the tests.
 * - Every pool pair must be in src/topConnections.json (the build script stores them all); the test checks that too.
 */
export const FEATURED_POOL = [
  { a: { id: 17881, name: 'Jason Schwartzman' }, b: { id: 5655, name: 'Wes Anderson' }, kind: 'actor-director' },
  { a: { id: 1032, name: 'Martin Scorsese' }, b: { id: 3661, name: 'Thelma Schoonmaker' }, kind: 'director-editor' },
  { a: { id: 510, name: 'Tim Burton' }, b: { id: 85, name: 'Johnny Depp' }, kind: 'actor-director' },
  { a: { id: 488, name: 'Steven Spielberg' }, b: { id: 491, name: 'John Williams' }, kind: 'composer-director' },
  { a: { id: 190, name: 'Clint Eastwood' }, b: { id: 384, name: 'Joel Cox' }, kind: 'director-editor' },
  { a: { id: 5026, name: 'Akira Kurosawa' }, b: { id: 7450, name: 'Toshirō Mifune' }, kind: 'actor-director' },
  { a: { id: 8500, name: 'John Ford' }, b: { id: 4165, name: 'John Wayne' }, kind: 'actor-director' },
  { a: { id: 6648, name: 'Ingmar Bergman' }, b: { id: 11905, name: 'Sven Nykvist' }, kind: 'cinematographer-director' },
  { a: { id: 488, name: 'Steven Spielberg' }, b: { id: 492, name: 'Janusz Kamiński' }, kind: 'cinematographer-director' },
  { a: { id: 1927, name: 'Blake Edwards' }, b: { id: 1938, name: 'Henry Mancini' }, kind: 'composer-director' },
  { a: { id: 24, name: 'Robert Zemeckis' }, b: { id: 37, name: 'Alan Silvestri' }, kind: 'composer-director' },
  { a: { id: 224, name: 'David Cronenberg' }, b: { id: 117, name: 'Howard Shore' }, kind: 'composer-director' },
  { a: { id: 4415, name: 'Federico Fellini' }, b: { id: 3098, name: 'Nino Rota' }, kind: 'composer-director' },
  { a: { id: 5281, name: 'Spike Lee' }, b: { id: 5287, name: 'Terence Blanchard' }, kind: 'composer-director' },
  { a: { id: 510, name: 'Tim Burton' }, b: { id: 531, name: 'Danny Elfman' }, kind: 'composer-director' },
  { a: { id: 4385, name: 'Sergio Leone' }, b: { id: 1259, name: 'Ennio Morricone' }, kind: 'composer-director' },
  { a: { id: 564, name: 'Richard Linklater' }, b: { id: 580, name: 'Sandra Adair' }, kind: 'director-editor' },
  { a: { id: 3776, name: 'Jean-Luc Godard' }, b: { id: 3540, name: 'Raoul Coutard' }, kind: 'cinematographer-director' },
  { a: { id: 190, name: 'Clint Eastwood' }, b: { id: 460, name: 'Tom Stern' }, kind: 'cinematographer-director' },
  { a: { id: 5, name: 'Peter Cushing' }, b: { id: 113, name: 'Christopher Lee' }, kind: 'actor-actor' },
  { a: { id: 15140, name: 'Terence Hill' }, b: { id: 18841, name: 'Bud Spencer' }, kind: 'actor-actor' },
  { a: { id: 89670, name: 'Stan Laurel' }, b: { id: 78057, name: 'Oliver Hardy' }, kind: 'actor-actor' },
  { a: { id: 7450, name: 'Toshirō Mifune' }, b: { id: 7453, name: 'Takashi Shimura' }, kind: 'actor-actor' },
  { a: { id: 1223, name: 'Joel Coen' }, b: { id: 1224, name: 'Ethan Coen' }, kind: 'director-director' },
  { a: { id: 3186, name: 'Trent Reznor' }, b: { id: 142391, name: 'Atticus Ross' }, kind: 'composer-composer' },
  { a: { id: 31892, name: 'Ruggero Maccari' }, b: { id: 31894, name: 'Ettore Scola' }, kind: 'writer-writer' },
  { a: { id: 19303, name: 'Kevin Smith' }, b: { id: 19302, name: 'Jason Mewes' }, kind: 'actor-director' },
  { a: { id: 1532, name: 'Bill Murray' }, b: { id: 5655, name: 'Wes Anderson' }, kind: 'actor-director' },
  { a: { id: 1650, name: 'François Truffaut' }, b: { id: 3535, name: 'Georges Delerue' }, kind: 'composer-director' },
  { a: { id: 488, name: 'Steven Spielberg' }, b: { id: 493, name: 'Michael Kahn' }, kind: 'director-editor' },
];

/*
 * Pins: put a pool pair first on a given day (New York date), e.g. { date: '2026-12-25', pair: 3 } (pool index) or
 * { date: '2026-12-25', pair: [488, 491] } (the two person ids, either order). It must be a pool pair, so its count is
 * stored. The other two slots are picked as usual around it.
 */
export const FEATURED_PINS = [];
