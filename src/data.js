import { DEMO } from './config.js';
import * as T from './tmdb.js';
import { buildProfile } from './model.js';
import * as M from './mock.js';
import { pairFilm, isShort } from './pairings.js';

const profiles = new Map();

export async function search(q) {
  if (DEMO) return M.search(q);
  const rows = await T.searchPeople(q);
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    dept: p.known_for_department,
    photo: p.profile_path || null,
    known: (p.known_for || []).map((k) => k.title || k.name).slice(0, 2),
    knownFor: (p.known_for || []).map((k) => ({ id: k.id, media: k.media_type, title: k.title || k.name })),
  }));
}

/* A person's headshot path (homepage Featured faces on phones). Same cached /person call as the profile. */
export async function personPhoto(id) {
  if (DEMO) return null;
  const p = await T.api('/person/' + id);
  return p.profile_path || null;
}

export async function getProfile(id, onProgress) {
  const key = String(id);
  if (profiles.has(key)) return profiles.get(key);
  let prof;
  if (DEMO) {
    prof = M.profile(key);
  } else {
    const [person, combined] = await Promise.all([T.api('/person/' + key), T.api('/person/' + key + '/combined_credits')]);
    prof = await buildProfile({
      person,
      combined,
      onProgress,
      fetchers: {
        movie: T.movieWithCredits,
        tv: T.tvWithCredits,
        tvCredit: (c) => T.api('/credit/' + c),
        season: T.seasonCredits,
      },
    });
  }
  logStudioGaps(prof);
  profiles.set(key, prof);
  return prof;
}

/*
 * The films two people share, for the homepage pair drawer. Same credits and the same classification as
 * scripts/build-top-connections.mjs: each person's /movie_credits (released, minVotes+ votes, no documentaries),
 * the films in both, then each film's details + credits (T.movieWithCredits, the call a profile makes per film) run
 * through pairFilm (src/pairings.js). Cached per pair for the session. Resolves to
 * { people: { [id]: { photo, gender } }, films: [{ id, title, year, date, poster, collection, bits, roles, kinds }] }
 * sorted oldest first (the standard drawer's order).
 */
const pairs = new Map();
export function sharedProjects(a, b, minVotes = 50) {
  const key = Math.min(a, b) + '-' + Math.max(a, b);
  if (pairs.has(key)) return pairs.get(key);
  const p = (async () => {
    if (DEMO) throw new Error('The pair list needs TMDB (demo mode has no credits for these people)');
    const [ca, cb, pa, pb] = await Promise.all([T.api('/person/' + a + '/movie_credits'), T.api('/person/' + b + '/movie_credits'), T.api('/person/' + a), T.api('/person/' + b)]);
    const ok = (x) => x.release_date && (x.vote_count || 0) >= minVotes && !(x.genre_ids || []).includes(99);
    const dates = new Map();
    const ids = (c) => new Set([...(c.cast || []), ...(c.crew || [])].filter(ok).map((x) => (dates.set(x.id, x.release_date), x.id)));
    const inA = ids(ca);
    const shared = [...ids(cb)].filter((id) => inA.has(id));
    const films = [];
    let i = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (i < shared.length) {
        const id = shared[i++];
        let d;
        try {
          d = await T.movieWithCredits(id);
        } catch (e) {
          continue; // a failed film is skipped, as on profiles
        }
        if (isShort(d)) continue;
        const f = pairFilm(d, a, b);
        if (!f) continue;
        const date = dates.get(id) || d.release_date || '';
        const coll = d.belongs_to_collection;
        films.push({ id, title: d.title, date, year: +date.slice(0, 4), poster: d.poster_path || null, collection: coll ? { id: coll.id, name: coll.name } : null, ...f });
      }
    }));
    films.sort((x, y) => x.date.localeCompare(y.date) || x.title.localeCompare(y.title));
    const who = (p) => ({ photo: p.profile_path || null, gender: p.gender || 0 });
    return { people: { [a]: who(pa), [b]: who(pb) }, films };
  })();
  pairs.set(key, p);
  p.catch(() => pairs.delete(key));
  return p;
}

/* Dev aid for tuning src/studios.js: films whose producer came from the fallback (no allowlisted company). */
function logStudioGaps(prof) {
  const films = prof.works.filter((w) => w.kind === 'film');
  const fallback = films.filter((w) => w.studio && !w.studio.listed);
  const empty = films.filter((w) => !w.studio);
  console.info('[studios] ' + prof.name + ': ' + fallback.length + ' of ' + films.length + ' films use a fallback producer, ' + empty.length + ' have none on TMDB');
  if (fallback.length) console.table(fallback.map((w) => ({ film: w.title, shown: w.studio.name, companies: (w.companies || []).map((c) => c.id + ' ' + c.name).join(', ') })));
}
