import { RULES } from './config.js';
import { pickStudio } from './studios.js';

const DEPT_JOBS = {
  Directing: ['Director'],
  Writing: ['Screenplay', 'Writer', 'Story', 'Teleplay', 'Creator'],
  Camera: ['Director of Photography'],
  Sound: ['Original Music Composer', 'Music', 'Composer'],
  Production: ['Producer', 'Executive Producer'],
  Editing: ['Editor'],
};
const TV_SKIP_GENRES = [10767, 10763, 10764];
const SELF = /\b(self|himself|herself|themselves|archive footage)\b/i;
/* Award shows rarely carry a usable genre, so they are matched by title. */
const AWARD_SHOW = /\b(academy awards|oscars|golden globe|emmy awards|tony awards|grammy|bafta|awards)\b/i;
/* Credits that count under rule 4 at any vote count (shorts under RULES.minRuntimeCreator minutes are dropped later). */
const CREATOR_JOBS = ['Director', 'Screenplay', 'Writer', 'Creator', 'Showrunner', 'Teleplay'];
const WRITER_JOBS = ['Screenplay', 'Writer', 'Teleplay', 'Story', 'Creator'];
const MUSIC_JOBS = ['Original Music Composer', 'Music', 'Composer'];
/* Crew whose credits go into the person index (byPerson). Editors are indexed for the strip but get no grid lane. */
const KEY_JOBS = ['Director', ...WRITER_JOBS, 'Director of Photography', ...MUSIC_JOBS, 'Editor'];

export function decYear(dateStr) {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  return y + ((m || 1) - 1) / 12 + ((d || 1) - 1) / 365;
}

export function deptLabel(dept) {
  return (
    { Acting: 'Actor', Directing: 'Director', Writing: 'Writer', Camera: 'Cinematographer', Sound: 'Composer', Production: 'Producer', Editing: 'Editor' }[dept] ||
    dept ||
    'Film credits'
  );
}

/*
 * Which credits become works. Always excluded: Self/archive credits, talk/news/reality TV, award shows, credits with
 * no date, and anything scheduled further out than RULES.recentFutureMonths. A credit is kept if ANY of:
 *   1. votes: film vote_count >= minVotesFilm, TV vote_count >= minVotesTv;
 *   2. recent: within the last recentPastMonths or next recentFutureMonths, and popularity >= minPopularityRecent;
 *   3. top billed: film cast order <= topBilledOrder on a title with vote_count >= topBilledMinVotes;
 *   4. creator: director / writer / creator / showrunner, any votes (buildProfile drops creator-only films
 *      shorter than minRuntimeCreator minutes once the runtime is known).
 * TV cast also needs minEpisodesTv episodes, so single guest spots on big shows stay out.
 * Each work records why it was kept (`why`) and whether it is still unreleased (`upcoming`).
 */
export function selectCredits(combined, dept, today = new Date()) {
  const byKey = new Map();
  const iso = (d) => d.toISOString().slice(0, 10);
  const shift = (months) => {
    const d = new Date(today);
    d.setMonth(d.getMonth() + months);
    return iso(d);
  };
  const now = iso(today);
  const pastEdge = shift(-RULES.recentPastMonths);
  const futureEdge = shift(RULES.recentFutureMonths);

  const reasons = (kind, c, isCast, job) => {
    const date = kind === 'tv' ? c.first_air_date : c.release_date;
    if (!date || date > futureEdge) return null;
    if (AWARD_SHOW.test(c.title || c.name || '')) return null;
    const votes = c.vote_count || 0;
    const why = [];
    if (votes >= (kind === 'tv' ? RULES.minVotesTv : RULES.minVotesFilm)) why.push('votes');
    if (date >= pastEdge && (c.popularity || 0) >= RULES.minPopularityRecent) why.push('recent');
    if (isCast && kind === 'movie' && typeof c.order === 'number' && c.order <= RULES.topBilledOrder && votes >= RULES.topBilledMinVotes) why.push('billing');
    if (!isCast && CREATOR_JOBS.includes(job)) why.push('creator');
    return why.length ? why : null;
  };

  const put = (kind, c, role, why) => {
    const id = (kind === 'tv' ? 't' : 'm') + c.id;
    let w = byKey.get(id);
    if (!w) {
      const date = kind === 'tv' ? c.first_air_date : c.release_date;
      w = {
        id,
        tmdbId: c.id,
        kind,
        title: c.title || c.name,
        date,
        poster: c.poster_path || null,
        votes: c.vote_count || 0,
        pop: typeof c.popularity === 'number' ? c.popularity : null,
        upcoming: date > now,
        why: [],
        roles: [],
        creditIds: [],
      };
      byKey.set(id, w);
    }
    why.forEach((r) => w.why.includes(r) || w.why.push(r));
    if (role && !w.roles.includes(role)) w.roles.push(role);
    if (c.credit_id) w.creditIds.push(c.credit_id);
  };

  const tvOk = (c) => !(c.genre_ids || []).some((g) => TV_SKIP_GENRES.includes(g));
  const includeCast = !dept || dept === 'Acting';
  if (includeCast) {
    (combined.cast || []).forEach((c) => {
      const kind = c.media_type === 'tv' ? 'tv' : 'movie';
      if (SELF.test(c.character || '')) return;
      if (kind === 'tv' && (!tvOk(c) || (c.episode_count || 0) < RULES.minEpisodesTv)) return;
      const why = reasons(kind, c, true);
      if (why) put(kind, c, c.character ? 'as ' + c.character : 'Actor', why);
    });
  }

  const jobs = DEPT_JOBS[dept] || [];
  (combined.crew || []).forEach((c) => {
    if (!jobs.includes(c.job)) return;
    const kind = c.media_type === 'tv' ? 'tv' : 'movie';
    if (kind === 'tv' && (!tvOk(c) || (c.episode_count || 0) < RULES.minEpisodesTv)) return;
    const why = reasons(kind, c, false, c.job);
    if (why) put(kind, c, c.job, why);
  });

  /* Cap: the maxWorks most-voted, plus every recent credit (new and upcoming work has few votes by nature). */
  const all = [...byKey.values()].sort((a, b) => b.votes - a.votes);
  const keep = new Set(all.slice(0, RULES.maxWorks));
  all.forEach((w) => w.why.includes('recent') && keep.add(w));
  return all.filter((w) => keep.has(w));
}

export function pickLanes(kind, credits, rootId) {
  const person = (p, role) => ({ id: p.id, name: p.name, photo: p.profile_path || null, role });

  let castList;
  let crewList;
  if (kind === 'tv') {
    castList = (credits.cast || []).map((p) => ({
      ...p,
      role: p.roles && p.roles[0] && p.roles[0].character ? 'as ' + p.roles[0].character : 'Actor',
    }));
    crewList = (credits.crew || []).flatMap((p) => (p.jobs || []).map((j) => ({ ...p, job: j.job, eps: j.episode_count || 0 })));
  } else {
    castList = (credits.cast || []).map((p) => ({ ...p, role: p.character ? 'as ' + p.character : 'Actor' }));
    crewList = (credits.crew || []).map((p) => ({ ...p, eps: 1 }));
  }

  // The first castPool billed (root excluded), in billing order. orderCoStars picks and orders the lane from it.
  const billed = castList.filter((p) => p.id !== rootId).slice(0, RULES.castPool);

  const pick = (jobs, n) => {
    const seen = new Set();
    return crewList
      .filter((p) => p.id !== rootId && jobs.includes(p.job))
      .sort((a, b) => jobs.indexOf(a.job) - jobs.indexOf(b.job) || (b.eps || 0) - (a.eps || 0))
      .filter((p) => !seen.has(p.id) && seen.add(p.id))
      .slice(0, n)
      .map((p) => person(p, p.job));
  };

  const everyone = [];
  // [id, name, photo, role, gender] — TMDB gender: 1 = female, 2 = male, 0/3 = unknown/non-binary
  castList.forEach((p) => everyone.push([p.id, p.name, p.profile_path || null, p.role, p.gender || 0]));
  crewList
    .filter((p) => KEY_JOBS.includes(p.job))
    .forEach((p) => everyone.push([p.id, p.name, p.profile_path || null, p.job, p.gender || 0]));

  return {
    lanes: {
      cast: billed.map((p, i) => ({ ...person(p, p.role), billing: i, popularity: p.popularity || 0 })),
      dir: pick(['Director'], 2),
      wri: pick(WRITER_JOBS, 3),
      dp: pick(['Director of Photography'], 1),
      mu: pick(MUSIC_JOBS, 1),
    },
    everyone,
  };
}

/*
 * Co-stars lane order, from the billing pool (lanes.cast, castPool long, billing order). One switch:
 *   RULES.coStarsConnectionsFirst = true: the top-billed co-star first, then connected co-stars (togetherOf(id) >=
 *   minTogether, the ring threshold) by projects together desc, then billing; then everyone else by billing.
 *   false: the earlier rule, the pool by TMDB popularity.
 * Returns at most castExpanded people.
 */
export function orderCoStars(pool, togetherOf, minTogether = 2, distinctOf = () => 0) {
  const list = (pool || []).map((p, i) => ({ ...p, billing: p.billing ?? i })); // mock data has no billing field
  if (!RULES.coStarsConnectionsFirst) return list.sort((a, b) => (b.popularity || 0) - (a.popularity || 0)).slice(0, RULES.castExpanded);
  if (!list.length) return [];
  const [lead, ...rest] = list.sort((a, b) => a.billing - b.billing);
  const n = (p) => togetherOf(p.id) || 0;
  const d = (p) => (RULES.dampenSequelTies ? distinctOf(p.id) || 0 : 0); // sequel-tie damping (compareConnections)
  const linked = rest.filter((p) => n(p) >= minTogether).sort((a, b) => n(b) - n(a) || d(b) - d(a) || a.billing - b.billing);
  const others = rest.filter((p) => n(p) < minTogether);
  return [lead, ...linked, ...others].slice(0, RULES.castExpanded);
}

/* The co-stars a column shows: always a prefix of the ordered lane, so expanding never reorders anyone. */
export function visibleCast(cast, expanded) {
  return (cast || []).slice(0, expanded ? RULES.castExpanded : RULES.castCollapsed);
}

export function seasonsFromCredit(res, firstAirDate) {
  const seasons = ((res && res.media && res.media.seasons) || [])
    .filter((s) => s.air_date && s.season_number > 0)
    .map((s) => ({ d: decYear(s.air_date), n: s.season_number, label: 'Season ' + s.season_number }));
  if (seasons.length) return seasons.sort((a, b) => a.d - b.d);
  return [{ d: decYear(firstAirDate), label: 'Series' }];
}

async function pool(items, n, fn) {
  let i = 0;
  const run = async () => {
    while (i < items.length) {
      const my = i++;
      await fn(items[my]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
}

/*
 * What counts as a project. A TV series is always one project (its seasons are columns of one work).
 * RULES.countSequelsSeparately = true: every film is its own project, sequels included.
 * false: a film in a TMDB collection (franchise) counts as part of one project.
 */
export function projectKey(work) {
  return !RULES.countSequelsSeparately && work.collection ? 'c' + work.collection.id : work.id;
}

/* Distinct projects across the given works (a franchise counts once). The hero passes ALL works, ignoring the key. */
export function projectCount(works) {
  return new Set((works || []).map(projectKey)).size;
}

/*
 * Hero age line from TMDB 'YYYY-MM-DD' dates. Living: { label: 'Age', value: '52' }.
 * Deceased: { label: 'Lived', value: '1951–2023 (72)' }. No (or malformed) birthday: null, so the line is omitted.
 */
export function lifeSpan(birthday, deathday, today = new Date()) {
  const parse = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? [+m[1], +m[2], +m[3]] : null;
  };
  const b = parse(birthday);
  if (!b) return null;
  const d = parse(deathday);
  const end = d || [today.getFullYear(), today.getMonth() + 1, today.getDate()];
  let age = end[0] - b[0];
  if (end[1] < b[1] || (end[1] === b[1] && end[2] < b[2])) age -= 1;
  if (age < 0) return null;
  return d ? { label: 'Lived', value: b[0] + '–' + d[0] + ' (' + age + ')' } : { label: 'Age', value: String(age) };
}

export const collectionLabel = (name) => String(name || '').replace(/\s+Collection$/i, '');

export function indexProfile(profile) {
  const byPerson = new Map();
  const people = new Map();
  profile.works.forEach((w) => {
    w.studio = pickStudio(w.companies);
    w.ppl.forEach(([id, name, photo, role, gender]) => {
      if (id === profile.id) return;
      if (!people.has(id)) people.set(id, { name, photo, gender: gender || 0 });
      const arr = byPerson.get(id) || [];
      const hit = arr.find((x) => x.wid === w.id);
      if (hit) {
        if (!hit.roles.includes(role)) hit.roles.push(role);
      } else arr.push({ wid: w.id, role, roles: [role] });
      byPerson.set(id, arr);
    });
  });
  profile.byPerson = byPerson;
  profile.people = people;
  profile.workById = new Map(profile.works.map((w) => [w.id, w]));
  return profile;
}

/*
 * The distinct projects a person shares with the profile's root, oldest first.
 * vis: optional Set of visible work ids (e.g. TV hidden). keep: optional filter on each appearance.
 * Each group: { key, name, isCollection, apps: [{ wid, role, roles, work }], first, last } (years).
 */
export function projectsWith(profile, pid, vis, keep) {
  const groups = new Map();
  (profile.byPerson.get(pid) || []).forEach((a) => {
    if (vis && !vis.has(a.wid)) return;
    if (keep && !keep(a)) return;
    const w = profile.workById.get(a.wid);
    if (!w) return;
    const key = projectKey(w);
    let g = groups.get(key);
    if (!g) {
      /* A group is one film (or, with countSequelsSeparately off, a whole franchise). */
      const merged = key !== w.id;
      g = { key, name: merged ? collectionLabel(w.collection.name) : w.title, isCollection: merged, collection: w.collection || null, apps: [] };
      groups.set(key, g);
    }
    g.apps.push({ ...a, work: w });
  });
  return [...groups.values()]
    .map((g) => {
      g.apps.sort((x, y) => x.work.d - y.work.d);
      g.first = Math.floor(g.apps[0].work.d);
      g.last = Math.floor(g.apps[g.apps.length - 1].work.d);
      return g;
    })
    .sort((a, b) => a.apps[0].work.d - b.apps[0].work.d);
}

/*
 * Ranking "projects together" (one place, used by the drawer stepper, the co-stars lane and the homepage table).
 * Primary: projects together (sequels count, a series once). Tie-break 1 (RULES.dampenSequelTies): distinct
 * franchise units, descending: a TMDB collection counts once however many of its films are shared, a standalone
 * film counts as its own unit, so 4 films across 4 projects outrank 4 films of one franchise. Then the most
 * recent shared year, then name. Displayed counts never change; this only orders.
 * Items: { projects, distinct, last, name }.
 */
export function compareConnections(a, b) {
  return (
    b.projects - a.projects ||
    (RULES.dampenSequelTies ? (b.distinct || 0) - (a.distinct || 0) : 0) ||
    (b.last || 0) - (a.last || 0) ||
    String(a.name || '').localeCompare(String(b.name || ''))
  );
}

/* Distinct franchise units among project groups (see compareConnections). */
export const distinctUnits = (groups) => new Set(groups.map((g) => (g.collection ? 'c' + g.collection.id : g.key))).size;

/*
 * Every repeat collaborator of the root among visible works (min projects together, default 2 = the ring),
 * ranked by projects together desc, then most recent shared year desc, then name. Drives the drawer stepper.
 */
export function rankedConnections(profile, vis, min = 2) {
  const out = [];
  profile.byPerson.forEach((apps, pid) => {
    if (pid === profile.id || apps.length < min) return;
    const groups = projectsWith(profile, pid, vis);
    if (groups.length < min) return;
    out.push({ id: pid, name: (profile.people.get(pid) || {}).name || '', projects: groups.length, distinct: distinctUnits(groups), last: Math.max(...groups.map((g) => g.last)) });
  });
  return out.sort(compareConnections);
}

/* Roles a strip tile can show, matched against each appearance's credited roles. */
const STRIP_ROLES = {
  dir: { label: 'Director', has: (r) => r === 'Director' },
  dp: { label: 'Cinematographer', has: (r) => r === 'Director of Photography' },
  mu: { label: 'Composer', has: (r) => MUSIC_JOBS.includes(r) },
  ed: { label: 'Editor', has: (r) => r === 'Editor' },
  cast: { label: null, has: (r) => !KEY_JOBS.includes(r) },
};
/* Tile label: the role, or for cast "Actress" when TMDB gender is 1, otherwise "Actor". */
const tileLabel = (role, gender) => STRIP_ROLES[role].label || (gender === 1 ? 'Actress' : 'Actor');

/* Column 1 of the strip depends on who the root is (a director can't be their own director, etc.). */
export function sideRoles(dept) {
  if (dept === 'Directing') return ['dp', 'mu'];
  if (dept === 'Camera') return ['dir', 'ed'];
  return ['dir', 'dp'];
}

/* People sharing 2+ distinct projects with the root in this role, among visible works.
   Ranked by project count, then span of years (a long collaboration beats a burst), then name. */
export function rankRole(profile, vis, role, n) {
  const def = STRIP_ROLES[role];
  const people = [];
  profile.byPerson.forEach((apps, pid) => {
    if (apps.length < 2) return;
    const groups = projectsWith(profile, pid, vis, (a) => a.roles.some(def.has));
    if (groups.length < 2) return;
    const info = profile.people.get(pid) || {};
    people.push({
      id: pid,
      name: info.name,
      photo: info.photo || null,
      role,
      label: tileLabel(role, info.gender),
      projects: groups.length,
      first: Math.min(...groups.map((g) => g.first)),
      last: Math.max(...groups.map((g) => g.last)),
    });
  });
  people.sort((a, b) => b.projects - a.projects || b.last - b.first - (a.last - a.first) || String(a.name).localeCompare(String(b.name)));
  return people.slice(0, n);
}

/*
 * The six strip slots in placement order (the CSS grid flows by column):
 * [col1 top, col1 bottom, col2 top, col2 bottom, col3 top, col3 bottom]. Each is a person or null.
 * Column 1 holds the top person for each of sideRoles(dept); a filled slot moves up past an empty one.
 * Columns 2-3 hold the top four cast members.
 */
export function closestCollaborators(profile, vis) {
  const side = sideRoles(profile.dept)
    .map((role) => rankRole(profile, vis, role, 1)[0] || null)
    .filter(Boolean);
  const cast = rankRole(profile, vis, 'cast', 4);
  const pad = (list, n) => [...list, ...Array(n - list.length).fill(null)];
  return [...pad(side, 2), ...pad(cast, 4)];
}

/*
 * Popularity order. Each work scores its TMDB popularity (vote_count when popularity is missing).
 * A franchise ranks by its most popular film, so collapsed projects rank together.
 * Returns Map wid -> { proj, own } for sorting by proj desc, then own desc.
 */
export function popularityScores(works) {
  const own = (w) => (typeof w.pop === 'number' ? w.pop : w.votes || 0);
  const best = new Map();
  works.forEach((w) => {
    const k = projectKey(w);
    best.set(k, Math.max(best.get(k) ?? -Infinity, own(w)));
  });
  return new Map(works.map((w) => [w.id, { proj: best.get(projectKey(w)), own: own(w) }]));
}

/* "Produced by" counts: distinct projects per displayed studio label, across every loaded work (not the filtered view). */
export function studioCounts(works) {
  const seen = new Map();
  works.forEach((w) => {
    if (!w.studio) return;
    const g = w.studio.name;
    if (!seen.has(g)) seen.set(g, new Set());
    seen.get(g).add(projectKey(w));
  });
  return new Map([...seen].map(([g, set]) => [g, set.size]));
}

export async function buildProfile({ person, combined, fetchers, onProgress }) {
  const dept = person.known_for_department;
  const sel = selectCredits(combined, dept);
  const works = [];
  let done = 0;

  await pool(sel, RULES.concurrency, async (w) => {
    try {
      const details = w.kind === 'tv' ? await fetchers.tv(w.tmdbId) : await fetchers.movie(w.tmdbId);
      const credits = (w.kind === 'tv' ? details.aggregate_credits : details.credits) || {};
      const coll = w.kind === 'movie' && details.belongs_to_collection;
      let seasons = null;
      if (w.kind === 'tv') {
        let res = null;
        if (w.creditIds[0] && fetchers.tvCredit) {
          try {
            res = await fetchers.tvCredit(w.creditIds[0]);
          } catch (e) {
            res = null;
          }
        }
        seasons = seasonsFromCredit(res, w.date);
      }
      /* Rule 4 keeps director/writer credits at any vote count, but not shorts. */
      if (w.why.length === 1 && w.why[0] === 'creator' && w.kind === 'movie' && details.runtime && details.runtime < RULES.minRuntimeCreator) return;
      const { lanes, everyone } = pickLanes(w.kind, credits, person.id);
      /* Each season column gets the people credited on that season; a season with no credits falls back to the series. */
      if (seasons && fetchers.season) {
        await Promise.all(
          seasons.map(async (s) => {
            if (!s.n) return;
            try {
              const sc = await fetchers.season(w.tmdbId, s.n);
              if ((sc.cast || []).length || (sc.crew || []).length) s.lanes = pickLanes('movie', sc, person.id).lanes;
            } catch (e) {
              /* keep the series lanes */
            }
          })
        );
      }
      const d = seasons ? seasons[0].d : decYear(w.date);
      works.push({
        id: w.id,
        kind: w.kind === 'tv' ? 'tv' : 'film',
        upcoming: w.upcoming,
        title: w.title,
        d,
        poster: w.poster,
        /* for the Popularity order; details are fresher than combined_credits */
        pop: typeof details.popularity === 'number' ? details.popularity : w.pop,
        votes: typeof details.vote_count === 'number' ? details.vote_count : w.votes,
        role: w.roles.join(' · '),
        collection: coll ? { id: coll.id, name: coll.name } : null,
        companies: (details.production_companies || []).map((c) => ({ id: c.id, name: c.name, logo: !!c.logo_path })),
        seasons,
        lanes,
        ppl: everyone,
      });
    } catch (e) {
      /* a failed film is skipped, the rest still render */
    }
    done += 1;
    if (onProgress) onProgress(done, sel.length);
  });

  works.sort((a, b) => a.d - b.d);
  return indexProfile({
    id: person.id,
    name: person.name,
    dept,
    photo: person.profile_path || null,
    birthday: person.birthday || null,
    deathday: person.deathday || null,
    works,
  });
}
