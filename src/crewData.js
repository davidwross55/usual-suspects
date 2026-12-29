/*
 * Data for "Assemble the crew" (src/crew.js has the rules). TMDB calls go through an injected `api(path, params)`
 * (src/tmdb.js `api` in the browser, a token fetch in Node scripts), so the same code serves the page and the tuning
 * script. Everything is films only and follows the one counting rule (src/pairings.js): released, 50+ votes, no
 * documentaries, no shorts under 40 min, no Self / archive footage / uncredited credits.
 *
 * Cost for one game: the anchor's /movie_credits plus one /movie/{id}?append_to_response=credits per counted film
 * (the same call, and so the same cache, as a profile page: ~20-120 films); then at submit, one /movie_credits per
 * pick and benchmark member (at most 16) and a light /movie/{id} runtime check for the few films that could be
 * crossovers (at most linkCap per pair are needed). Crossovers are also checked live, pick by pick, from the same
 * cached calls. Intersections are Set lookups in memory. The well-known check
 * (wellKnownRanked) reads /movie_credits for the top candidates per role until each square has someone: usually
 * 10-20 calls, the same ones scoring needs later.
 */
import { filmRoles, isCountedCast, isCountedCrew, isShort, KEY_JOBS } from './pairings.js';
import { WEIGHTS, FLEX_ROLES, BENCH_PER_COLLECTION, candidates, franchiseOf, knownForVotes, wellKnownScore, isWellKnown } from './crew.js';

export const MIN_VOTES = 50;
const MAX_CHECK = 40; // candidates read per role at most
export const SCORE_JOBS = ['Original Music Composer', 'Composer'];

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
   * { id, name, photo, dept, gender, from, to,
   *   films: [{ id, title, year, poster, votes, collection (TMDB collection id or null), people: Map(pid -> Set of roles) }],
   *   allFilmIds: Set (every film with any credit, any votes: "the anchor was part of it"),
   *   names, photos, pops (TMDB popularity from the credits), jobs: Map(pid -> Map(job -> films)) (every credit on
   *   the counted films, counted or not: says "works on X's films as an editor") }.
   * Roles add three to the counted ones: 'Producer' (a "Producer" credit, not executive or co-producer: a Flex crew
   * square takes producers, so it counts as a film together for them), and the markers 'Top10' (billed in the top 10
   * of the cast) and 'Score' (credited as "Original Music Composer" or "Composer", not just "Music"), which the
   * benchmark uses.
   */
  async function anchorIndex(pid, onProgress = () => {}, top = Infinity) {
    const [p, mc, mine] = await Promise.all([person(pid), credits(pid), personFilms(pid)]);
    /* top: only the most-voted films (the free-play picker's suggestions for someone who isn't an actor or director) */
    const list = [...mine.values()].sort((a, b) => b.votes - a.votes).slice(0, top);
    const films = [];
    const names = new Map([[p.id, p.name]]);
    const photos = new Map([[p.id, p.profile_path || null]]);
    const pops = new Map([[p.id, p.popularity || 0]]);
    const jobs = new Map();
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
      roles.forEach((r, id) => people.set(id, new Set(r.roles)));
      const cr = d.credits || {};
      (cr.cast || []).forEach((c) => {
        if ((c.order ?? 99) < 10 && people.get(c.id)?.has('Actor')) people.get(c.id).add('Top10');
      });
      (cr.crew || []).forEach((c) => {
        if (c.job === 'Producer' && c.id !== p.id) {
          if (!people.has(c.id)) people.set(c.id, new Set());
          people.get(c.id).add('Producer');
        }
      });
      (cr.crew || []).forEach((c) => {
        if (SCORE_JOBS.includes(c.job) && people.has(c.id)) people.get(c.id).add('Score');
      });
      const seen = new Map();
      [...(cr.cast || []).map((c) => ({ ...c, job: isCountedCast(c) ? 'Actor' : null })), ...(cr.crew || [])].forEach((c) => {
        if (!names.has(c.id)) names.set(c.id, c.name);
        if (!photos.get(c.id) && c.profile_path) photos.set(c.id, c.profile_path);
        if (c.popularity != null) pops.set(c.id, c.popularity);
        if (!c.job) return;
        if (!seen.has(c.id)) seen.set(c.id, new Set());
        seen.get(c.id).add(c.job);
      });
      seen.forEach((set, id) => {
        if (!jobs.has(id)) jobs.set(id, new Map());
        const m = jobs.get(id);
        set.forEach((j) => m.set(j, (m.get(j) || 0) + 1));
      });
      films.push({ ...f, collection: d.belongs_to_collection?.id || null, people });
    });
    films.sort((a, b) => a.date.localeCompare(b.date));
    const years = films.map((f) => f.year);
    const allFilmIds = new Set([...(mc.cast || []), ...(mc.crew || [])].map((x) => x.id));
    return { id: p.id, name: p.name, photo: p.profile_path || null, dept: p.known_for_department, gender: p.gender || 0, from: Math.min(...years), to: Math.max(...years), films, allFilmIds, names, photos, pops, jobs };
  }

  const shortCache = new Map();
  const notShort = (fid) => {
    if (!shortCache.has(fid)) shortCache.set(fid, api('/movie/' + fid).then((d) => !isShort(d), () => false));
    return shortCache.get(fid);
  };

  /*
   * Crossovers among a crew: Map "a-b" (lower id first) -> films both have counted credits on, the anchor has no
   * credit of any kind on, and that aren't shorts; most-voted first, at most `cap` (only that many can score).
   */
  async function crossovers(pids, anchor, cap = WEIGHTS.linkCap) {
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
  const pairGetter = (map) => (a, b) => map.get(Math.min(a, b) + '-' + Math.max(a, b)) || [];

  /*
   * The anchor's well-known collaborators per role, best first. candidates() are read in order of REAL films together
   * in the role (then the franchise-capped count), each scored with wellKnownScore against ref (crewData.json's
   * wellKnown), until `need[role]` pass, counting at most BENCH_PER_COLLECTION franchise regulars per collection (and
   * no one left ties the last of them), or MAX_CHECK candidates have been read. Returns two orders of the same people:
   *   real: real films together in the role, then the well-known score (the benchmark: benchmarkPicks);
   *   ranked: at most RANK_PER_COLLECTION films per collection, then the score (hint targets' order, deep cuts, gate);
   * and the scores (Map "pid:role" -> score) for reporting.
   */
  async function wellKnownRanked(anchor, collab, ref, need) {
    const out = {};
    const real = {};
    const scores = new Map();
    const franchise = franchiseOf(anchor, collab);
    await Promise.all(Object.keys(need).map(async (role) => {
      /* Flex crew: every flex role's candidates, each person in the role they have the most films in */
      const list = (role === 'Flex' ? flexCandidates(collab, anchor.names) : candidates(collab, role, anchor.names).map((c) => ({ ...c, role })))
        .map((p) => ({ ...p, real: collab.get(p.id).roles.get(p.role === 'Composer' ? 'Score' : p.role) || 0 }))
        .sort((a, b) => b.real - a.real || b.inRole - a.inRole || b.projects - a.projects || a.name.localeCompare(b.name));
      const ok = [];
      /* the people that count toward `need`: at most BENCH_PER_COLLECTION per franchise */
      const counted = () => {
        const per = new Map();
        return ok.filter((p) => {
          const f = franchise(p.id);
          if (f == null) return true;
          per.set(f, (per.get(f) || 0) + 1);
          return per.get(f) <= BENCH_PER_COLLECTION;
        });
      };
      /* keep reading past `need` while the next candidate ties the last one needed on films in the role, so a tie
         goes to the better-known person */
      const more = (i) => {
        const c = counted();
        return c.length < need[role] || (list[i] && list[i].real >= c[need[role] - 1].real);
      };
      for (let i = 0; i < Math.min(list.length, MAX_CHECK) && more(i); i += concurrency) {
        const batch = list.slice(i, i + concurrency);
        const res = await Promise.all(batch.map(async (p) => {
          try {
            const kv = knownForVotes(await credits(p.id), p.role, ref.decades, today);
            return wellKnownScore({ pop: anchor.pops.get(p.id) || 0, kv }, p.role, ref);
          } catch {
            return -1;
          }
        }));
        batch.forEach((p, k) => {
          scores.set(p.id + ':' + role, res[k]);
          if (isWellKnown(res[k], p.role)) ok.push(p);
        });
      }
      const sc = (p) => scores.get(p.id + ':' + role);
      out[role] = [...ok].sort((a, b) => b.inRole - a.inRole || sc(b) - sc(a)).map((p) => p.id);
      real[role] = [...ok].sort((a, b) => b.real - a.real || b.inRole - a.inRole || sc(b) - sc(a)).map((p) => p.id);
    }));
    return { ranked: out, real, franchise, scores };
  }

  return { personFilms, anchorIndex, crossovers, pairGetter, wellKnownRanked, person };
}

/* Flex crew candidates (composer, cinematographer, editor, writer, producer: FLEX_ROLES), best first: each person
   once, in the role they have the most films in (2+). */
export function flexCandidates(collab, names = new Map()) {
  const best = new Map();
  FLEX_ROLES.forEach((role) => candidates(collab, role, names).forEach((c) => {
    if (!best.has(c.id) || best.get(c.id).inRole < c.inRole) best.set(c.id, { ...c, role });
  }));
  return [...best.values()].sort((a, b) => b.inRole - a.inRole || b.projects - a.projects || a.name.localeCompare(b.name));
}
