const env = (typeof import.meta !== 'undefined' && import.meta.env) || {};

export const APP_NAME = 'Usual Suspects';
export const TOKEN = env.VITE_TMDB_TOKEN || '';
export const BASE = env.VITE_TMDB_BASE || 'https://api.themoviedb.org/3';
export const IMG = 'https://image.tmdb.org/t/p/';
export const DEMO = !TOKEN && !env.VITE_TMDB_BASE;

export const RULES = {
  /* Which credits become works (selectCredits). A credit is kept if ANY rule passes. */
  minVotesFilm: 50, // rule 1: film vote_count
  minVotesTv: 20, // rule 1: TV vote_count
  recentPastMonths: 24, // rule 2: released within this many months…
  recentFutureMonths: 12, // …or scheduled within this many (anything later is always dropped)
  minPopularityRecent: 2.5, // …and TMDB popularity at least this (Artificial, Garfield 2026: 10.0 with 0 votes)
  topBilledOrder: 4, // rule 3: cast order 0-4 (top 5 billed)…
  topBilledMinVotes: 10, // …on a film with at least this many votes
  minRuntimeCreator: 40, // rule 4: director/writer credits at any vote count, except shorts under this (minutes)
  minEpisodesTv: 3, // TV cast also needs this many episodes (keeps guest spots out)
  maxWorks: 100, // most-voted works kept; recent ones are kept on top of this
  castPool: 30, // first N billed cast (root excluded) considered for the Co-stars lane
  castExpanded: 15, // the lane keeps at most N…
  castCollapsed: 3, // …and the collapsed view shows the first N of that same list (a prefix, so nobody reorders)
  coStarsConnectionsFirst: true, // Co-stars: lead, then connected co-stars, then billing (false: by TMDB popularity)
  countSequelsSeparately: true, // every film is its own project; false: a TMDB collection counts once
  dampenSequelTies: true, // equal counts: more distinct franchises/projects ranks higher (compareConnections)
  lineupNod: true, // homepage: faint height-chart hairlines behind the "Try" row (styles.css .quick.lineup)
  latestYears: 5, // homepage Top connections "Latest" window: the last N calendar years
  concurrency: 6,
  /* projects together needed for a click to open the shared-projects drawer; below it, a click opens the profile */
  minTogetherForDrawer: 2,
  /* homepage Top connections: both people need at least this TMDB popularity (scripts/build-top-connections.mjs) */
  topConnectionsMinPopularity: 1.5,
};
