/*
 * Data for "Assemble the crew" (src/crew.js has the rules). TMDB calls go through an injected `api(path, params)`
 * (src/tmdb.js `api` in the browser, a token fetch in Node scripts), so the same code serves the page and the tuning
 * script. Everything is films only and follows the one counting rule (src/pairings.js): released, 50+ votes, no
 * documentaries, no shorts under 40 min, no Self / archive footage / uncredited credits.
 *
 * Cost for one game: the anchor's /movie_credits plus one /movie/{id}?append_to_response=credits per counted film
 * (the same call, and so the same cache, as a profile page: ~20-120 films); then at submit, one /movie_credits per
 * pick and benchmark member (at most 16) and a light /movie/{id} runtime check for the few films that could be
 * hidden links (at most linkCap per pair are needed). Intersections are Set lookups in memory.
 */
import { filmRoles, isCountedCast, isCountedCrew, isShort, KEY_JOBS } from './pairings.js';
import { WEIGHTS, decoyCandidates } from './crew.js';

export const MIN_VOTES = 50;

export function crewData(api, { today = new Date().toISOString().slice(0, 10), concurrency = 6 } = {}) {
  const counted = (x) => x.release_date && x.release_date <= today && (x.vote_count || 0) >= MIN_VOTES && !(x.genre_ids || []).includes(99);
  const credits = (pid) => api('/person/' + pid + '/movie_credits');
  const person = (pid) => api('/person/' + pid);

  async function pool(items, fn) {
    let i = 0;
    await Promise.all(Array.from({ length: concurrency }, async () => {
      while (i < items.length) {
        const item = items[i++];
        await fn(item);
      }
    }));
  }

  /* Every film a person has a counted credit on: Map fid -> { id, title, date, year, poster, votes }. */
  async function personFilms(pid) {
    const mc = await credits(pid);
    const out = new Map();
    const add = (x) => out.set(x.id, { id: x.id, title: x.title, date: x.release_date, year: +x.release_date.slice(0, 4), poster: x.poster_path || null, votes: x.vote_count || 0 });
    (mc.cast || []).filter((x) => counted(x) && isCountedCast(x)).forEach(add);
    (mc.crew || []).filter((x) => counted(x) && KEY_JOBS.includes(x.job) && isCountedCrew(x)).forEach(add);
    return out;
  }

  /*
   * The anchor's counted films with everyone's roles on them:
   * { id, name, photo, dept, from, to, films: [{ id, title, year, poster, people: Map(pid -> Set of roles) }],
   *   allFilmIds: Set (every film with any credit, any votes: "the anchor was part of it"),
   *   names: Map, photos: Map }.
   */
  async function anchorIndex(pid, onProgress = () => {}) {
    const [p, mc, mine] = await Promise.all([person(pid), credits(pid), personFilms(pid)]);
    const list = [...mine.values()];
    const films = [];
    const names = new Map([[p.id, p.name]]);
    const photos = new Map([[p.id, p.profile_path || null]]);
    let done = 0;
    await pool(list, async (f) => {
      let d;
      try {
        d = await api('/movie/' + f.id, { append_to_response: 'credits' });
      } catch {
        return; // a failed film is skipped, as on profiles
      } finally {
        onProgress(++done, list.length);
      }
      if (isShort(d)) return;
      const roles = filmRoles(d);
      if (!roles.has(p.id)) return;
      const people = new Map();
      roles.forEach((r, id) => people.set(id, r.roles));
      const cr = d.credits || {};
      [...(cr.cast || []), ...(cr.crew || [])].forEach((c) => {
        if (!names.has(c.id)) names.set(c.id, c.name);
        if (!photos.get(c.id) && c.profile_path) photos.set(c.id, c.profile_path);
      });
      films.push({ ...f, people });
    });
    films.sort((a, b) => a.date.localeCompare(b.date));
    const years = films.map((f) => f.year);
    const allFilmIds = new Set([...(mc.cast || []), ...(mc.crew || [])].map((x) => x.id));
    return { id: p.id, name: p.name, photo: p.profile_path || null, dept: p.known_for_department, from: Math.min(...years), to: Math.max(...years), films, allFilmIds, names, photos };
  }

  const shortCache = new Map();
  const notShort = (fid) => {
    if (!shortCache.has(fid)) shortCache.set(fid, api('/movie/' + fid).then((d) => !isShort(d), () => false));
    return shortCache.get(fid);
  };

  /*
   * Hidden links among a crew: Map "a-b" (lower id first) -> films both have counted credits on, the anchor has no
   * credit of any kind on, and that aren't shorts; most-voted first, at most `cap` (only that many can score).
   */
  async function hiddenLinks(pids, anchor, cap = WEIGHTS.linkCap) {
    const ids = [...new Set(pids.filter((x) => x != null))];
    const filmsOf = new Map();
    await pool(ids, async (id) => filmsOf.set(id, await personFilms(id).catch(() => new Map())));
    const out = new Map();
    const pairs = [];
    ids.forEach((a, i) => ids.slice(i + 1).forEach((b) => pairs.push([Math.min(a, b), Math.max(a, b)])));
    await pool(pairs, async ([a, b]) => {
      const fb = filmsOf.get(b);
      const cand = [...filmsOf.get(a).values()].filter((f) => fb.has(f.id) && !anchor.allFilmIds.has(f.id)).sort((x, y) => y.votes - x.votes || x.date.localeCompare(y.date));
      const keep = [];
      for (const f of cand) {
        if (keep.length >= cap) break;
        if (await notShort(f.id)) keep.push(f);
      }
      out.set(a + '-' + b, keep);
    });
    return out;
  }
  const linkGetter = (map) => (a, b) => map.get(Math.min(a, b) + '-' + Math.max(a, b)) || [];

  /*
   * Three decoys for a bonus slot: candidates from the role's pool (decoyCandidates), each checked against the
   * anchor's full credits (any film, any votes) so a decoy has never worked with the anchor.
   */
  async function decoys(rolePool, anchor, collab, seed, n = 3) {
    const worked = new Set(collab.keys());
    worked.add(anchor.id);
    const out = [];
    for (const c of decoyCandidates(rolePool, anchor, worked, seed)) {
      if (out.length >= n) break;
      let mc;
      try {
        mc = await credits(c.id);
      } catch {
        continue;
      }
      if ([...(mc.cast || []), ...(mc.crew || [])].some((x) => anchor.allFilmIds.has(x.id))) continue;
      out.push(c);
    }
    return out;
  }

  return { personFilms, anchorIndex, hiddenLinks, linkGetter, decoys, person };
}
