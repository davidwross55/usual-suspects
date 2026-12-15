/*
 * Featured pool rules (Dec 2026), used by `node scripts/build-top-connections.mjs --refresh-buzz`. Pure; tested in
 * test/featured.test.mjs. Build time only: the homepage never evaluates these, it reads the hand-set `tag` in
 * src/featured.js.
 *
 * - Pairing: only actor × director or actor × actor, judged on the pair's shared films (not each person's primary
 *   role): on at least `minRole` counted films one directed and the other was billed in the top `topBilled`
 *   (actor-director), or both were billed in the top `topBilled` (actor-actor). The larger count wins; ties go to
 *   actor-director.
 * - Depth: at least `minTotal` shared projects (the homepage count: any counted credit, 50+ votes), or `denseN` of
 *   them within any `denseYears` calendar years.
 * - Buzz: pairing + depth, a shared film in the pairing's roles released in the last `pastMonths` or due in the next
 *   `futureMonths` (no vote floor: upcoming films have none), both people alive, with a TMDB photo and TMDB
 *   popularity >= `minPopularity`. Directors score far lower than actors on TMDB (0.6-5 vs 3-16 in the Dec 2026
 *   candidates), so the one threshold sits at director level.
 * - Classic is a judgment (6+ projects over 10+ years, a pairing a film buff names first), so it is not computed;
 *   `classicNumbers` only says whether the numbers allow it.
 */
export const FEATURED_RULES = { minRole: 3, topBilled: 5, minTotal: 6, denseN: 3, denseYears: 5, pastMonths: 24, futureMonths: 6, minPopularity: 0.9, classicTotal: 6, classicSpan: 10 };

const R = FEATURED_RULES;

/* the date key `months` after `key` (negative: before) */
export function addMonths(key, months) {
  const d = new Date(key + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/* How a and b relate on one film: 'ad' (one directed, the other top-billed), 'aa' (both top-billed), 'both' or null.
   film: { top5: [ids billed in the top 5], dir: [director ids] } */
export function relation(film, a, b) {
  const ad = (film.dir.includes(a) && film.top5.includes(b)) || (film.dir.includes(b) && film.top5.includes(a));
  const aa = film.top5.includes(a) && film.top5.includes(b);
  return ad && aa ? 'both' : ad ? 'ad' : aa ? 'aa' : null;
}

/* the most shared projects within any `span` calendar years: { n, from, to } */
export function densest(years, span = R.denseYears) {
  const ys = [...years].sort((x, y) => x - y);
  let best = { n: 0, from: null, to: null };
  ys.forEach((y0) => {
    const w = ys.filter((y) => y >= y0 && y < y0 + span);
    if (w.length > best.n) best = { n: w.length, from: y0, to: w[w.length - 1] };
  });
  return best;
}

/*
 * Assess one pair. years: the years of every counted shared project (the homepage count); films: the shared films
 * with billing, [{ title, date: 'YYYY-MM-DD', counted (50+ votes, released), top5, dir }]; today: 'YYYY-MM-DD'.
 */
export function assessPair(a, b, { years, films, today }) {
  const counted = films.filter((f) => f.counted);
  const nAD = counted.filter((f) => /ad|both/.test(relation(f, a, b) || '')).length;
  const nAA = counted.filter((f) => /aa|both/.test(relation(f, a, b) || '')).length;
  const kind = nAD >= R.minRole && nAD >= nAA ? 'actor-director' : nAA >= R.minRole ? 'actor-actor' : null;
  const total = years.length;
  const dense = densest(years);
  const depth = total >= R.minTotal || dense.n >= R.denseN;
  const from = addMonths(today, -R.pastMonths);
  const to = addMonths(today, R.futureMonths);
  const want = kind === 'actor-director' ? /ad|both/ : /aa|both/;
  const recent = kind
    ? films.filter((f) => f.date >= from && f.date <= to && want.test(relation(f, a, b) || '')).sort((x, y) => y.date.localeCompare(x.date))[0] || null
    : null;
  const span = years.length ? Math.max(...years) - Math.min(...years) : 0;
  return {
    kind, total, dense, depth, span,
    recent: recent && { title: recent.title, date: recent.date },
    classicNumbers: !!kind && total >= R.classicTotal && span >= R.classicSpan,
  };
}

/* person: { popularity, profile_path, deathday } from /person/{id} */
export const personOk = (p) => !!p && !!p.profile_path && !p.deathday && (p.popularity || 0) >= R.minPopularity;
export const isBuzz = (s, pa, pb) => !!s.kind && s.depth && !!s.recent && personOk(pa) && personOk(pb);
