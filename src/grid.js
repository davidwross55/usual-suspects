import { img } from './tmdb.js';
import { projectsWith, closestCollaborators, projectCount, lifeSpan, visibleCast, popularityScores, studioCounts, rankedConnections, orderCoStars, collectionLabel, distinctUnits } from './model.js';
import { RULES } from './config.js';
import { mobile, dragToClose } from './sheet.js';

/* Faces and poster placeholders are gray by default. Set true for the tinted variant. */
const COLOR_FACES = false;
const TINTS = [
  'rgba(143,136,234,.30)',
  'rgba(53,184,143,.28)',
  'rgba(224,120,80,.28)',
  'rgba(80,150,230,.28)',
  'rgba(210,150,50,.30)',
];
/* Base unit: the label column, the portrait panel and every film column are 220px, so hero lines meet column lines. */
const COL_W = 220;
const LAB_W = 220;

const hash = (s) => {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
};
const ini = (n) => {
  const p = n.split(/\s+/);
  return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
};
const ini3 = (t) =>
  t
    .split(/\s+/)
    .filter((w) => w.length > 2 || /\d/.test(w))
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
const el = (tag, cls, txt) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt !== undefined) e.textContent = txt;
  return e;
};
const photoUrl = (p, size) => (!p ? null : p.startsWith('/') ? img(p, size) : p);
const tint = (name) => (COLOR_FACES ? TINTS[hash(name) % 5] : '');
const span = (a, b) => (a === b ? String(a) : a + '–' + b);

/* Round headshot; missing photos get initials on the gray face gradient. */
function avatar(name, photo, size) {
  const a = el('div', 'av');
  if (size) {
    a.style.width = size + 'px';
    a.style.height = size + 'px';
    a.style.fontSize = Math.round(size * 0.3) + 'px';
  }
  const fallback = () => {
    a.textContent = ini(name);
    if (COLOR_FACES) a.style.background = tint(name);
  };
  const url = photoUrl(photo, 'w185');
  if (url) {
    const i = document.createElement('img');
    i.src = url;
    i.alt = '';
    i.loading = 'lazy';
    i.onerror = () => {
      i.remove();
      fallback();
    };
    a.appendChild(i);
  } else fallback();
  return a;
}

/* A round headshot for other modules (homepage Featured): initials when there is no photo. */
export const headshot = (name, photo, size) => avatar(name, photo, size);

/* Work types in the key. */
export const typeOf = (w) => (w.kind === 'tv' ? 'tv' : 'film');
const TYPES = [
  ['film', 'Film'],
  ['tv', 'TV'],
];

/* Mobile timeline entries: every crew lane and the studio always show in full; the co-stars are lean, the top
   CAST_LEAN by projects together with the root, and "Show more" under them lists the rest. */
const CAST_LEAN = 3;
/* Mobile entries whose co-stars the reader expanded, per profile (kept across re-draws: pin, filters, resize). */
const openEntries = new Map();

/*
 * Name fitting, shared by the profile hero and the homepage title: two balanced lines split at a word boundary
 * (never inside a word), sized to the element's inner width. Multi-word: at most maxMulti px; one word: one line,
 * up to maxSingle px. Minimum `min` px. weight / tracking must match the element's CSS (they set the measuring probe).
 */
const HERO_FIT = { maxMulti: 72, maxSingle: 96, min: 40, weight: 600, tracking: '-0.05em' };
export function fitName(h1, name, opts = HERO_FIT) {
  const { maxMulti, maxSingle, min, weight, tracking } = { ...HERO_FIT, ...opts };
  const cs = getComputedStyle(h1);
  const inner = h1.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  if (inner <= 0) return;
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;font-size:100px;font-weight:' + weight + ';letter-spacing:' + tracking + ';font-family:' + cs.fontFamily;
  document.body.append(probe);
  const width = (t) => {
    probe.textContent = t;
    return probe.getBoundingClientRect().width;
  };
  const words = name.trim().split(/\s+/);
  let lines = [words.join(' ')];
  if (words.length > 1) {
    let best = Infinity;
    for (let k = 1; k < words.length; k++) {
      const pair = [words.slice(0, k).join(' '), words.slice(k).join(' ')];
      const widest = Math.max(...pair.map(width));
      if (widest < best) {
        best = widest;
        lines = pair;
      }
    }
  }
  const widest = Math.max(...lines.map(width));
  probe.remove();
  const max = words.length > 1 ? maxMulti : maxSingle;
  const size = Math.max(min, Math.min(max, Math.floor(((100 * inner) / widest) * 0.98)));
  h1.replaceChildren();
  lines.forEach((l, i) => {
    if (i) h1.append(document.createElement('br'));
    h1.append(l);
  });
  h1.style.fontSize = size + 'px';
}

/* Fit now, again once web fonts have loaded, and whenever the element's width changes. */
export function fitText(node, text, opts) {
  /* Mobile: the name is plain text that wraps, sized by a CSS clamp() (styles.css, mobile), so long names take two
     lines instead of overflowing. Desktop: the measured two-line fit. */
  const fit = () => {
    if (!mobile.matches) return fitName(node, text, opts);
    node.style.fontSize = '';
    node.textContent = text;
  };
  mobile.addEventListener('change', () => node.isConnected && fit());
  requestAnimationFrame(fit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
  if (window.ResizeObserver) {
    let lastW = 0;
    new ResizeObserver(() => {
      if (node.clientWidth !== lastW) {
        lastW = node.clientWidth;
        fit();
      }
    }).observe(node);
  }
}

/*
 * Profile hero band, a fixed 400px row on the 220px grid: portrait (220) | name + 2x2 stats (440) | strip (rest).
 * Facts count every loaded work, independent of the key. A fact with no data is not rendered; its cell stays empty
 * so the ruled 2x2 never collapses. The strip section is passed in and filled by draw().
 */
export function hero(profile, strip) {
  const h = el('section', 'band hero');
  h.setAttribute('aria-label', profile.name);
  const ph = el('div', 'hero-ph');
  const fallback = () => {
    ph.replaceChildren(el('span', 'hero-ini', ini(profile.name)));
    if (COLOR_FACES) ph.style.background = tint(profile.name);
  };
  const url = photoUrl(profile.photo, 'h632');
  if (url) {
    const i = document.createElement('img');
    i.src = url;
    i.alt = profile.name;
    i.onerror = () => {
      i.remove();
      fallback();
    };
    ph.appendChild(i);
  } else fallback();

  const facts = [];
  /* key: which fact a cell holds (hs-age, hs-proj, hs-since, hs-role), so the mobile layout can place each one */
  const fact = (key, label, value) => {
    if (value !== null && value !== undefined && value !== '') facts.push([label, String(value), key]);
  };
  const life = lifeSpan(profile.birthday, profile.deathday);
  if (life) fact('age', life.label, life.value);
  fact('proj', 'Projects', projectCount(profile.works) || null);
  const years = profile.works.map((w) => Math.floor(w.d)).filter(Number.isFinite);
  fact('since', 'Active since', years.length ? Math.min(...years) : null);
  fact('role', 'Primary role', profile.dept);
  const dl = el('dl', 'hero-stats');
  for (let k = 0; k < 4; k++) {
    const cell = el('div', 'hs hs-' + (facts[k] ? facts[k][2] : 'none'));
    if (facts[k]) cell.append(el('dt', 'lab', facts[k][0]), el('dd', null, facts[k][1]));
    dl.append(cell);
  }

  const mid = el('div', 'hero-mid');
  const name = el('h1', 'hero-name', profile.name);
  mid.append(name, dl);
  h.append(ph, mid, strip);
  fitText(name, profile.name);
  return h;
}

/* The fixed strip frame: header, then CREW (220px, 2 tiles) and CAST (2x2, filled column-first). */
export function stripFrame() {
  const s = el('section', 'cc');
  s.setAttribute('aria-labelledby', 'cc-h');
  const head = el('h2', 'cc-h sec-h', 'Top collaborators');
  head.id = 'cc-h';
  const body = el('div', 'cc-body');
  const crew = el('div', 'cc-col cc-crew');
  crew.append(el('h3', 'cc-sub lab', 'Crew'), el('div', 'cc-tiles'));
  const cast = el('div', 'cc-col cc-cast');
  cast.append(el('h3', 'cc-sub lab', 'Cast'), el('div', 'cc-tiles'));
  body.append(crew, cast);
  /* Mobile only: opens the ranked collaborator list (draw() wires it). */
  const all = el('button', 'cc-all mc-row');
  all.type = 'button';
  all.append(el('span', 'mc-link', 'View full list'), el('span', 'dr-arr', '→'));
  all.hidden = true;
  s.append(head, body, all);
  return s;
}

/* Repeat collaborators (2+ projects together) get the purple ring and a count badge, wherever their face appears. */
function ring(a, n) {
  if (n >= 2) {
    a.classList.add('rep');
    a.appendChild(el('span', 'pip', String(n)));
  }
  return a;
}

/* Lane -> role label used when a grid face opens the drawer. */
const laneLabel = (lane, gender) =>
  ({ dir: 'Director', wri: 'Writer', dp: 'Cinematographer', mu: 'Composer' })[lane] || (gender === 1 ? 'Actress' : 'Actor');
/* Role label for a stepped-to connection: Actor/Actress if they acted in a shared work, else their crew job. */
const JOB_LABEL = { Director: 'Director', 'Director of Photography': 'Cinematographer', 'Original Music Composer': 'Composer', Music: 'Composer', Composer: 'Composer', Editor: 'Editor', Screenplay: 'Writer', Writer: 'Writer' };
function connectionLabel(profile, pid, vis) {
  const roles = (profile.byPerson.get(pid) || []).filter((a) => vis.has(a.wid)).flatMap((a) => a.roles || [a.role]);
  if (roles.some((r) => /^as /.test(r || '') || r === 'Actor')) return (profile.people.get(pid) || {}).gender === 1 ? 'Actress' : 'Actor';
  const job = roles.find((r) => JOB_LABEL[r]);
  return job ? JOB_LABEL[job] : roles[0] || '';
}
/* The mobile collaborator list's role: the one they held on the most shared works (ties: Director, Actor, Writer,
   Composer, Cinematographer, Editor), so a director's cameos don't make them an "Actor" there. */
const ROLE_RANK = ['Director', 'Actor', 'Writer', 'Composer', 'Cinematographer', 'Editor'];
function mainRole(profile, pid, vis) {
  const n = new Map();
  (profile.byPerson.get(pid) || []).filter((a) => vis.has(a.wid)).forEach((a) => {
    const labels = new Set((a.roles || [a.role]).map((r) => (/^as /.test(r || '') || r === 'Actor' ? 'Actor' : JOB_LABEL[r])).filter(Boolean));
    labels.forEach((l) => n.set(l, (n.get(l) || 0) + 1));
  });
  const best = [...n].sort((x, y) => y[1] - x[1] || ROLE_RANK.indexOf(x[0]) - ROLE_RANK.indexOf(y[0]))[0];
  if (!best) return connectionLabel(profile, pid, vis);
  return best[0] === 'Actor' && (profile.people.get(pid) || {}).gender === 1 ? 'Actress' : best[0];
}
const firstName = (n) => String(n || '').split(/\s+/)[0];

export function draw(ui, profile, opts) {
  const { sc, ov, ovi, vp, st, strip, key, range, drawer } = ui;
  const { show, onToggle, castExpanded, onToggleCast, onOpen, onPin, onClose, pin, order, onOrder, scrollToPin, hint, href } = opts;
  const small = mobile.matches; // mobile layout: vertical timeline, Filters sheet

  /* ---- key: type filter chips with live counts, then the order toggle (the same controls on mobile) ---- */
  key.replaceChildren();
  const chips = el('div', 'kcs');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', 'Show work types');
  /* At least one type stays on. A type with no credits is disabled and the other is locked on. */
  const have = Object.fromEntries(TYPES.map(([t]) => [t, profile.works.filter((w) => typeOf(w) === t).length]));
  const on = Object.fromEntries(TYPES.map(([t]) => [t, !!show[t] && have[t] > 0]));
  if (!on.film && !on.tv) TYPES.forEach(([t]) => (on[t] = have[t] > 0));
  TYPES.forEach(([t, label]) => {
    const b = el('button', 'kc lab ' + t);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(on[t]));
    b.append(el('i', 'ks'), label + ' ', el('span', 'kn', String(have[t])));
    const empty = !have[t];
    const locked = on[t] && TYPES.every(([o]) => o === t || !on[o]);
    if (empty) {
      b.disabled = true;
      b.classList.add('off');
    } else if (locked) {
      b.setAttribute('aria-disabled', 'true');
      b.dataset.tip = 'At least one type stays on';
    }
    b.onclick = () => {
      if (locked) {
        b.classList.add('tip');
        clearTimeout(b._t);
        b._t = setTimeout(() => b.classList.remove('tip'), 1600);
        return;
      }
      onToggle(t);
    };
    chips.append(b);
  });
  const ord = el('div', 'ord');
  ord.setAttribute('role', 'group');
  ord.setAttribute('aria-label', 'Order');
  ord.append(el('span', 'lab ord-l', 'Order'));
  const seg = el('div', 'seg');
  [
    ['chrono', 'Chronological'],
    ['pop', 'Popularity'],
  ].forEach(([m, label]) => {
    const b = el('button', 'lab', label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(order === m));
    b.onclick = () => order !== m && onOrder(m);
    seg.append(b);
  });
  ord.append(seg);
  key.append(chips, ord);

  const works = profile.works.filter((w) => on[typeOf(w)]);
  const vis = new Set(works.map((w) => w.id));
  const isActor = profile.dept === 'Acting' || !profile.dept;
  const projCache = new Map();
  const projects = (pid) => {
    if (!projCache.has(pid)) projCache.set(pid, projectsWith(profile, pid, vis));
    return projCache.get(pid);
  };
  const count = (pid) => projects(pid).length;

  /* Columns: chronological (year on the first column of a year) or by popularity (rank and year on every column). */
  const cols = [];
  works.forEach((w) => {
    if (w.seasons) w.seasons.forEach((s, i) => cols.push({ w, d: s.d, sub: s.label, first: i === 0, season: s }));
    else cols.push({ w, d: w.d, first: true });
  });
  if (order === 'pop') {
    const sc0 = popularityScores(profile.works);
    const S = (c) => sc0.get(c.w.id);
    cols.sort((a, b) => S(b).proj - S(a).proj || S(b).own - S(a).own || a.d - b.d);
  } else cols.sort((a, b) => a.d - b.d);
  cols.forEach((c, i) => (c.yearStart = i === 0 || Math.floor(cols[i - 1].d) !== Math.floor(c.d)));
  const yrs = cols.map((c) => Math.floor(c.d));
  range.textContent = cols.length ? span(Math.min(...yrs), Math.max(...yrs)).replace('–', ' – ') : '';
  /* Every column gets a label. Chronological: the year, muted on the first film of a year, dim on repeats. */
  const colLabel = (c, i) => (order === 'pop' ? '#' + (i + 1) + ' · ' + Math.floor(c.d) : String(Math.floor(c.d)));

  /* People on a column: a season's own credits, else (first season / films) the work's lanes. */
  const lanesOf = (c) => (c.season && c.season.lanes) || (c.first ? c.w.lanes : null);

  const grid = el('div', 'gr');
  grid.style.gridTemplateColumns = LAB_W + 'px repeat(' + cols.length + ', ' + COL_W + 'px)';
  let rows = 0;

  /* The whole person row (face, name, sub line) is one button. With RULES.minTogetherForDrawer+ projects together
     it opens/switches the drawer; otherwise it opens their profile. The root is never in a lane. */
  function person(p, wid, lane, sub) {
    const n = el('button', 'pp mc-row');
    n.type = 'button';
    n.dataset.pid = String(p.id);
    n.dataset.wid = wid;
    const a = avatar(p.name, p.photo);
    const c = count(p.id);
    const toDrawer = c >= RULES.minTogetherForDrawer;
    ring(a, c);
    if (pin && pin.pid === p.id) n.classList.add('pinned');
    if (toDrawer) {
      n.setAttribute('aria-pressed', String(!!pin && pin.pid === p.id));
      n.setAttribute('aria-label', p.name + ', ' + c + (c === 1 ? ' project' : ' projects') + ' together. Show shared projects');
    } else n.setAttribute('aria-label', p.name + '. Open their profile');
    const t = el('span', 'pt');
    const nm = el('span', 'nmx');
    nm.append(el('span', 'mc-link', p.name)); // inline, so the animated underline follows the text
    t.append(nm);
    if (sub) t.append(el('span', 'psub', sub));
    n.append(a, t);
    n.onclick = () => {
      if (toDrawer) onPin({ pid: p.id, label: laneLabel(lane, (profile.people.get(p.id) || {}).gender), origin: 'grid', wid });
      else onOpen(p.id);
    };
    return n;
  }

  function row(label, fn, opt = {}) {
    if (small) return; // mobile draws the same columns as a vertical list (mobileList)
    rows += 1;
    const l = el('div', 'lb lab' + (opt.cls ? ' ' + opt.cls : ''));
    if (opt.labelNode) l.appendChild(opt.labelNode);
    else l.textContent = label;
    grid.appendChild(l);
    cols.forEach((c, i) => {
      const cell = el('div', 'c' + (opt.cls ? ' ' + opt.cls : ''));
      fn(cell, c, i);
      grid.appendChild(cell);
    });
  }

  row('', (cell, c, i) => cell.appendChild(el('div', 'yr' + (order !== 'pop' && !c.yearStart ? ' rep' : ''), colLabel(c, i))), { cls: 'yrow' });

  row(
    'Project',
    (cell, c) => {
      cell.classList.add('hd', typeOf(c.w) + 'c');
      const box = el('div', 'hdb');
      const po = poster(c.w, 116, 174);
      box.append(po, el('div', 'tt', c.w.title));
      if (c.w.upcoming) {
        po.classList.add('upc');
        box.append(el('div', 'upc-tag', 'Upcoming'));
      }
      if (c.sub) box.append(el('div', 'rl', c.sub));
      if (c.w.role && c.first) box.append(el('div', 'rl', c.w.role));
      cell.appendChild(box);
    },
    { cls: 'rule' }
  );

  const lanes = [
    ['cast', isActor ? 'Co-stars' : 'Starring'],
    ['dir', 'Directed by'],
    ['wri', 'Written by'],
    ['dp', 'Cinematography'],
    ['mu', 'Music by'],
  ];
  lanes.forEach(([lane, label]) => {
    if (!cols.some((c) => (lanesOf(c) || {})[lane]?.length)) return;
    let labelNode = null;
    if (lane === 'cast' && cols.some((c) => (lanesOf(c) || {}).cast?.length > RULES.castCollapsed)) {
      labelNode = el('div', 'lbw');
      const more = el('button', 'more', castExpanded ? 'Show fewer' : 'Show more');
      more.type = 'button';
      more.setAttribute('aria-expanded', String(!!castExpanded));
      more.onclick = onToggleCast;
      labelNode.append(el('div', null, label), more);
    }
    row(
      label,
      (cell, c) => {
        const L = lanesOf(c);
        if (!L) return;
        /* Co-stars: lead first, then connected co-stars, then billing (orderCoStars; one RULES switch reverts it). */
        const list = lane === 'cast' ? visibleCast(orderCoStars(L.cast, count, 2, (pid) => distinctUnits(projects(pid))), castExpanded) : L[lane];
        /* Character names only for cast, and only real ones ("as …"), in mono. */
        list.forEach((p) => cell.appendChild(person(p, c.w.id, lane, lane === 'cast' && /^as /.test(p.role || '') ? p.role : null)));
      },
      { labelNode, cls: 'rule lane ppl' }
    );
  });

  if (cols.some((c) => c.first && c.w.studio)) {
    const counts = studioCounts(profile.works);
    row(
      'Produced by',
      (cell, c) => {
        if (!c.first || !c.w.studio) return;
        const co = el('div', 'co', c.w.studio.name);
        const n = counts.get(c.w.studio.name) || 1;
        co.append(el('span', 'con', String(n)));
        co.title = n + (n === 1 ? ' project' : ' projects') + ' with ' + profile.name;
        cell.appendChild(co);
      },
      { cls: 'rule lane' }
    );
  }
  grid.style.gridTemplateRows = 'repeat(' + rows + ', auto)';

  /* ---- pin: shared projects for the drawer and marks on the overview. Only people are highlighted in the grid. ---- */
  const groups = pin ? projects(pin.pid) : [];
  const shared = new Set(groups.flatMap((g) => g.apps.map((x) => x.wid)));

  /* Mobile: the same columns, people and callbacks as a vertical list grouped by decade (by tens of ranks in the
     Popularity order), with a sticky group label. Each entry: poster, type and year, title, the root's role, then one
     label | value grid for its people: co-stars (lean: the top CAST_LEAN, "Show more" expands them in place up to
     RULES.castExpanded), then every crew lane in full and the studio. A lane holding only the root is empty (the
     root is never in a lane), so its row is hidden: no "Directed by" on a director's own films. */
  const studioN = small && cols.some((c) => c.first && c.w.studio) ? studioCounts(profile.works) : null;
  if (!openEntries.has(profile.id)) openEntries.set(profile.id, new Set());
  const opened = openEntries.get(profile.id);
  const entryKey = (c) => c.w.id + (c.season ? ':' + c.season.n : '');
  /* "top" = most projects together with the root (the badge number); ties keep billing / credit order */
  const top = (list, n) =>
    list
      .map((p, k) => [p, k])
      .sort((x, y) => count(y[0].id) - count(x[0].id) || x[1] - y[1])
      .slice(0, n)
      .map(([p]) => p);
  function entry(c, i) {
    const t = typeOf(c.w);
    const e = el('article', 'ml-e ' + t);
    const head = el('div', 'ml-top');
    const po = poster(c.w, 72, 108);
    const tx = el('div', 'ml-tx');
    tx.append(el('div', 'ml-cap', (t === 'tv' ? 'TV' : 'Film') + ' · ' + colLabel(c, i)), el('h4', 'tt', c.w.title));
    if (c.w.upcoming) {
      po.classList.add('upc');
      tx.append(el('div', 'upc-tag', 'Upcoming'));
    }
    if (c.sub) tx.append(el('div', 'rl', c.sub));
    if (c.w.role && c.first) tx.append(el('div', 'rl', c.w.role));
    head.append(po, tx);
    e.append(head);

    const L = lanesOf(c) || {};
    const open = opened.has(entryKey(c));
    const full = {
      cast: L.cast && L.cast.length ? visibleCast(orderCoStars(L.cast, count, 2, (pid) => distinctUnits(projects(pid))), true) : [],
      dir: L.dir || [],
      wri: L.wri || [],
      dp: L.dp || [],
      mu: L.mu || [],
    };
    const shown = { ...full, cast: open ? full.cast : top(full.cast, CAST_LEAN) };
    const studio = c.first && c.w.studio ? c.w.studio : null;
    const hidden = full.cast.length > shown.cast.length;
    const rows = el('div', 'ml-rows');
    const rowOf = (label, value) => {
      rows.append(el('div', 'ml-l lab', label), value);
    };
    let more = null;
    if (hidden || open) {
      more = el('button', 'more ml-more', open ? 'Show fewer' : 'Show more');
      more.type = 'button';
      more.setAttribute('aria-expanded', String(open));
      more.onclick = () => {
        if (open) opened.delete(entryKey(c));
        else opened.add(entryKey(c));
        const next = entry(c, i);
        e.replaceWith(next);
        entries[i] = next;
        const b = next.querySelector('.ml-more');
        if (b) b.focus({ preventScroll: true });
        if (view) view.updVp();
      };
    }
    if (shown.cast.length) {
      const v = el('div', 'ml-v ml-cast');
      shown.cast.forEach((p) => v.append(person(p, c.w.id, 'cast', /^as /.test(p.role || '') ? p.role : null)));
      if (more) v.append(more);
      rowOf(isActor ? 'Co-stars' : 'Starring', v);
    }
    [['dir', 'Directed by'], ['wri', 'Written by'], ['dp', 'Cinematography'], ['mu', 'Music by']].forEach(([lane, label]) => {
      if (!shown[lane].length) return;
      const v = el('div', 'ml-v ml-names');
      shown[lane].forEach((p) => v.append(crewLink(p, c.w.id, lane)));
      rowOf(label, v);
    });
    if (studio) {
      const co = el('div', 'co', studio.name);
      co.append(el('span', 'con', String(studioN.get(studio.name) || 1)));
      const v = el('div', 'ml-v');
      v.append(co);
      rowOf('Produced by', v);
    }
    if (rows.childNodes.length) e.append(rows);
    return e;
  }
  const entries = [];
  let view = null;
  function mobileList() {
    const list = el('div', 'ml');
    let sec = null;
    let g0 = null;
    cols.forEach((c, i) => {
      const g = order === 'pop' ? Math.floor(i / 10) : Math.floor(Math.floor(c.d) / 10) * 10;
      if (g !== g0) {
        g0 = g;
        sec = el('section', 'ml-sec');
        const label = order === 'pop' ? '#' + (g * 10 + 1) + ' – #' + Math.min(cols.length, g * 10 + 10) : g + 's';
        sec.append(el('h3', 'ml-h lab', label));
        list.append(sec);
      }
      const e = entry(c, i);
      sec.append(e);
      entries.push(e);
    });
    sc.replaceChildren(list);
  }
  /* A crew name on a mobile entry: one button per person (44px tall), with the same click rule and ring as a lane
     face, drawn as a name and the projects-together count instead of a headshot. */
  function crewLink(p, wid, lane) {
    const b = el('button', 'ml-p mc-row');
    b.type = 'button';
    b.dataset.pid = String(p.id);
    b.dataset.wid = wid;
    const c = count(p.id);
    const toDrawer = c >= RULES.minTogetherForDrawer;
    if (pin && pin.pid === p.id) b.classList.add('pinned');
    b.append(el('span', 'mc-link', p.name));
    if (c >= 2) b.append(el('span', 'ml-n', String(c)));
    if (toDrawer) {
      b.setAttribute('aria-pressed', String(!!pin && pin.pid === p.id));
      b.setAttribute('aria-label', p.name + ', ' + c + ' projects together. Show shared projects');
    } else b.setAttribute('aria-label', p.name + '. Open their profile');
    b.onclick = () => {
      if (toDrawer) onPin({ pid: p.id, label: laneLabel(lane, (profile.people.get(p.id) || {}).gender), origin: 'grid', wid });
      else onOpen(p.id);
    };
    return b;
  }
  if (small) mobileList();

  const left = sc.scrollLeft;
  if (!small) sc.replaceChildren(grid);
  sc.scrollLeft = left;
  if (pin && scrollToPin && !small) {
    const first = cols.findIndex((c) => shared.has(c.w.id));
    if (first >= 0) sc.scrollLeft = first * COL_W; // snapped: the column starts right after the label column
  }

  /* ---- closest collaborators: CREW = slots 0-1, CAST = slots 2-5 column-first. Click pins the drawer. ---- */
  const slots = closestCollaborators(profile, vis);
  const [crewTiles, castTiles] = strip.querySelectorAll('.cc-tiles');
  /* A slot with no match is not drawn; a group with none hides with its sub-header, and the whole section (heading
     included) hides when nobody qualifies. */
  const tile = (p) => {
    const b = el('button', 'cct mc-row');
    b.type = 'button';
    b.dataset.pid = String(p.id);
    b.setAttribute('aria-pressed', String(!!pin && pin.pid === p.id));
    const years = span(p.first, p.last);
    b.setAttribute('aria-label', p.label + ' ' + p.name + ', ' + p.projects + ' projects together, ' + years + '. Show shared projects');
    const t = el('span', 'cct-t');
    const nm = el('span', 'cct-name');
    nm.append(el('span', 'mc-link', p.name));
    t.append(el('span', 'cct-role lab', p.label), nm, el('span', 'cct-sub', p.projects + ' · ' + years));
    b.append(ring(avatar(p.name, p.photo, 44), count(p.id)), t);
    b.onclick = () => onPin({ pid: p.id, label: p.label, origin: 'strip' });
    return b;
  };
  const crewP = slots.slice(0, 2).filter(Boolean);
  const castP = slots.slice(2).filter(Boolean);
  crewTiles.replaceChildren(...crewP.map(tile));
  castTiles.replaceChildren(...castP.map(tile));
  crewTiles.parentElement.hidden = !crewP.length;
  castTiles.parentElement.hidden = !castP.length;
  strip.hidden = !crewP.length && !castP.length;

  /* ---- drawer ---- */
  /* Connections: every ringed collaborator, ranked by projects together. The stepper walks this list and wraps. */
  const ranked = pin || small ? rankedConnections(profile, vis) : [];
  const at = pin ? ranked.findIndex((p) => p.id === pin.pid) : -1;
  const step =
    ranked.length > 1 || (ranked.length === 1 && at < 0)
      ? (d) => {
          const j = at < 0 ? (d > 0 ? 0 : ranked.length - 1) : (at + d + ranked.length) % ranked.length;
          const p = ranked[j];
          onPin({ pid: p.id, label: connectionLabel(profile, p.id, vis), origin: 'step' }, d > 0 ? '.dr-next' : '.dr-prev');
        }
      : null;
  const labelOf = (pid) => (small ? mainRole(profile, pid, vis) : connectionLabel(profile, pid, vis));
  if (pin && small) renderCollabList(drawer, profile, pin, ranked, { projects, labelOf, onPin, onClose, href, step });
  else if (pin) renderDrawer(drawer, profile, pin, groups, { onClose, href, step, rank: at + 1, total: ranked.length });
  /* Mobile: "View full list" under the tiles opens the list at #1. */
  const all = strip.querySelector('.cc-all');
  if (all) {
    all.hidden = !small || !ranked.length;
    all.onclick = () => ranked.length && onPin({ pid: ranked[0].id, label: labelOf(ranked[0].id), origin: 'all' }, '.cl-open .cl-tog');
  }

  /* ---- overview: a CSS grid of N equal tracks (repeat(N, minmax(0, 1fr)), 2px gaps), so squares are equidistant by
     construction and nothing has a fixed width. Row 1 squares (amber = shared with the pinned person), row 2 labels
     (each spans k tracks so it fits; thinned so they never collide). Over it: a crop-mark frame for the visible
     part of the timeline, squares outside it at 40%, and a range label above the frame. ---- */
  const N = cols.length;
  const GAP = 2;
  ovi.replaceChildren();
  /* Mobile: the full overview is a wrapping grid of squares in list order (left to right, then down), no labels. */
  ovi.style.gridTemplateColumns = small ? '' : N ? 'repeat(' + N + ', minmax(0, 1fr))' : 'none';
  const ovW = ov.clientWidth || 600;
  const cellW = N ? (ovW - GAP * (N - 1)) / N : 0;
  const labelSpan = (text) => Math.max(1, Math.ceil((text.length * 6.2 + 10) / (cellW + GAP))); // mono 10px ≈ 6.2px/char
  const at2 = (node, col, row, n = 1) => {
    if (!small) {
      node.style.gridColumn = col + 1 + ' / span ' + n;
      node.style.gridRow = String(row);
    }
    ovi.appendChild(node);
    return node;
  };
  const squares = cols.map((c, i) => {
    const r = el('div', 'ob ' + typeOf(c.w) + (shared.has(c.w.id) ? ' acc' : ''));
    r.title = (order === 'pop' ? '#' + (i + 1) + ' · ' : '') + c.w.title + ' (' + Math.floor(c.d) + ')';
    return at2(r, i, 1);
  });
  /* Chronological: years at the first column of each year. Popularity: rank landmarks #1, #10, #20, … */
  const wanted = cols
    .map((c, i) => (order === 'pop' ? (i === 0 || (i + 1) % 10 === 0 ? '#' + (i + 1) : '') : c.yearStart ? String(Math.floor(c.d)) : ''))
    .map((label, i) => [i, label])
    .filter(([, label]) => label);
  let free = 0;
  if (!small) wanted.forEach(([i, label]) => {
    const k = labelSpan(label);
    if (i < free || i + k > N) return;
    at2(el('div', 'oy', label), i, 2, k);
    free = i + k;
  });
  /* "Together" legend under the OVERVIEW label while someone is pinned. */
  const legend = ov.closest('.ovb') && ov.closest('.ovb').querySelector('.ovt');
  if (legend) legend.hidden = !pin;
  let ovRange = ov.querySelector('.ovr');
  if (!ovRange) {
    ovRange = el('div', 'ovr');
    ov.append(ovRange);
  }

  /* Mobile: once the full overview scrolls away, a slim scrubber stays fixed at the top (safe-area aware): the
     OVERVIEW eyebrow, the same squares as thin segments, a marker under the entries on screen and, under the marker,
     the first year (Chronological) or rank (Popularity) of that range, clamped to the screen. Tap or drag to jump.
     The decade label sticks right under it (CSS: top = --slim, the strip's height). */
  const band = ov.closest('.ovb');
  let slim = band && band.querySelector('.ovs');
  if (small && band && !slim) {
    slim = el('div', 'ovs');
    slim.setAttribute('aria-hidden', 'true');
    const inner = el('div', 'ovs-in');
    inner.append(el('div', 'lab ovs-e', 'Overview'), el('div', 'ovs-t'), el('div', 'ovs-m'), el('div', 'ovs-l'));
    slim.append(inner);
    band.append(slim);
  }
  if (slim) slim.hidden = !small;
  const segs = [];
  if (small && slim) {
    const track = slim.querySelector('.ovs-t');
    track.replaceChildren(...cols.map((c) => {
      const q = el('i', typeOf(c.w) + (shared.has(c.w.id) ? ' acc' : ''));
      segs.push(q);
      return q;
    }));
    const jump = (e, smooth) => {
      const r = track.getBoundingClientRect();
      const i = Math.max(0, Math.min(N - 1, Math.floor(((e.clientX - r.left) / r.width) * N)));
      entries[i].scrollIntoView({ behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto', block: 'start' });
    };
    let drag = null;
    slim.onpointerdown = (e) => {
      if (!N) return;
      drag = { x: e.clientX, moved: false };
      slim.setPointerCapture(e.pointerId);
    };
    slim.onpointermove = (e) => {
      if (!drag) return;
      if (Math.abs(e.clientX - drag.x) > 4) drag.moved = true;
      if (drag.moved) jump(e, false);
    };
    slim.onpointerup = (e) => {
      if (drag && !drag.moved) jump(e, true);
      drag = null;
    };
    slim.onpointercancel = () => (drag = null);
  }

  const drawerOpen = () => drawer.classList.contains('open');
  function updVp() {
    if (!N) {
      vp.style.width = '0';
      ovRange.textContent = '';
      return;
    }
    let v;
    let x;
    if (small) {
      /* the entries on screen (below the slim strip and the sticky group label) make the frame */
      const topY = (slim ? slim.getBoundingClientRect().height : 0) + 46; // + the 44px label, plus rounding
      let fi = entries.findIndex((e) => e.getBoundingClientRect().bottom > topY);
      if (fi < 0) fi = N - 1;
      let li = fi;
      while (li + 1 < N && entries[li + 1].getBoundingClientRect().top < innerHeight) li++;
      x = fi;
      v = li - fi + 1;
    } else {
      let visW = sc.clientWidth - LAB_W;
      if (drawerOpen()) visW -= Math.max(0, sc.getBoundingClientRect().right - drawer.getBoundingClientRect().left);
      v = Math.min(N, Math.max(0.5, visW / COL_W));
      x = Math.max(0, Math.min(sc.scrollLeft / COL_W, N - v));
    }
    if (small && slim) {
      const rb = band.getBoundingClientRect();
      const lb = sc.getBoundingClientRect();
      const sh = slim.offsetHeight; // shown once the full overview has scrolled under it
      slim.classList.toggle('on', rb.bottom < sh && lb.bottom > sh + 44);
      const m = slim.querySelector('.ovs-m');
      m.style.left = (x / N) * 100 + '%';
      m.style.width = (v / N) * 100 + '%';
      const lab = slim.querySelector('.ovs-l');
      lab.textContent = order === 'pop' ? '#' + (x + 1) : String(Math.min(...cols.slice(x, x + v).map((c) => Math.floor(c.d))));
      const tw = slim.querySelector('.ovs-in').clientWidth;
      lab.style.left = Math.max(0, Math.min((x / N) * tw, tw - lab.offsetWidth)) + 'px';
      segs.forEach((q, i) => q.classList.toggle('out', i < x || i >= x + v));
    }
    const pitch = '(100% + ' + GAP + 'px) / ' + N;
    vp.style.left = 'calc(' + pitch + ' * ' + x.toFixed(4) + ')';
    vp.style.width = 'calc(' + pitch + ' * ' + v.toFixed(4) + ' - ' + GAP + 'px)';
    /* squares fully outside the frame fade to 40% (shared squares stay full) */
    squares.forEach((q, i) => q.classList.toggle('out', i + 1 <= x + 0.001 || i >= x + v - 0.001));
    const fi = Math.floor(x + 0.001);
    const li = Math.max(fi, Math.min(N - 1, Math.ceil(x + v - 0.001) - 1));
    if (order === 'pop') ovRange.textContent = '#' + (fi + 1) + ' – #' + (li + 1);
    else {
      const ys = cols.slice(fi, li + 1).map((c) => Math.floor(c.d));
      const a = Math.min(...ys);
      const b = Math.max(...ys);
      ovRange.textContent = a === b ? String(a) : a + ' – ' + b;
    }
    /* the label starts at the frame's left edge, shifted left if it would run past the strip */
    const pitchPx = (ov.clientWidth + GAP) / N;
    const labelW = ovRange.textContent.length * 6.2;
    ovRange.style.left = small ? '0px' : Math.max(0, Math.min(x * pitchPx, ov.clientWidth - labelW)) + 'px';
  }
  sc.onscroll = updVp;
  updVp();

  /* Drag the frame, or click the strip to jump there (centred). Smooth, no snapping. */
  let dragOff = null;
  const colAt = (e) => ((e.clientX - ov.getBoundingClientRect().left) / ((ov.clientWidth || 1) + GAP)) * N;
  const visCols = () => {
    let visW = sc.clientWidth - LAB_W;
    if (drawerOpen()) visW -= Math.max(0, sc.getBoundingClientRect().right - drawer.getBoundingClientRect().left);
    return Math.max(0.5, visW / COL_W);
  };
  const apply = (x) => (sc.scrollLeft = (x - dragOff) * COL_W);
  /* Mobile: a tap on the strip scrolls the list to that entry (its group label stays on top). No drag. */
  ov.onclick = small
    ? (e) => {
        if (!N) return;
        const sq = e.target.closest('.ob');
        if (!sq) return;
        const i = squares.indexOf(sq);
        const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
        entries[i].scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
      }
    : null;
  ov.onpointerdown = small ? null : (e) => {
    if (!N) return;
    ov.setPointerCapture(e.pointerId);
    const x = colAt(e);
    const vl = sc.scrollLeft / COL_W;
    const vw = visCols();
    if (x >= vl && x <= vl + vw) dragOff = x - vl;
    else {
      dragOff = vw / 2;
      apply(x);
    }
    ov.classList.add('grabbing');
  };
  ov.onpointermove = (e) => {
    if (dragOff !== null) apply(colAt(e));
  };
  const end = () => {
    dragOff = null;
    ov.classList.remove('grabbing');
  };
  ov.onpointerup = end;
  ov.onpointercancel = end;

  st.textContent = works.length ? hint : 'Nothing to show for this person yet.';
  view = { updVp };
  return view;
}

function poster(w, wd, ht) {
  const url = w.poster ? img(w.poster, 'w185') : null;
  const po = el('div', 'po', url ? undefined : ini3(w.title));
  po.style.width = wd + 'px';
  po.style.height = ht + 'px';
  if (url) {
    const im = document.createElement('img');
    im.src = url;
    im.alt = '';
    im.loading = 'lazy';
    po.appendChild(im);
  } else if (COLOR_FACES) po.style.background = tint(w.title);
  return po;
}

/*
 * Shared projects drawer. One component, two modes:
 *   person (profile pages): the pinned collaborator and the projects they share with the profile's root.
 *   pair (homepage): two people as equals and the projects behind the count that was clicked.
 * Both use drawerFrame (header: label, ‹ n / N ›, ×; arrow keys step; content crossfades when the key changes while
 * open) and drawerRow (poster with the type bar, "Film · 2017", the film's own title, the collection only as a
 * secondary tag, one line per person).
 */
function drawerFrame(dr, key, { onClose, step, rank, total, noun }) {
  /* Switching while open crossfades the content; the frame stays still. */
  const swap = dr.dataset.pid && dr.dataset.pid !== key && dr.classList.contains('open');
  dr.dataset.pid = key;
  dr.replaceChildren();
  const head = el('div', 'dr-head');
  const x = el('button', 'dr-x dr-cell', '×');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close shared projects');
  x.onclick = onClose;
  /* ‹ rank / total ›. Arrow keys step while focus is in the drawer. */
  const tools = el('div', 'dr-tools');
  const stepBtn = (cls, txt, label, d) => {
    const b = el('button', 'dr-cell ' + cls, txt);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    if (step) b.onclick = () => step(d);
    else b.disabled = true;
    return b;
  };
  const counter = el('div', 'dr-count', (rank ? rank : '–') + ' / ' + total);
  counter.setAttribute('aria-label', rank ? noun + ' ' + rank + ' of ' + total : total + ' ' + noun.toLowerCase() + 's');
  tools.append(stepBtn('dr-prev', '‹', 'Previous ' + noun.toLowerCase(), -1), counter, stepBtn('dr-next', '›', 'Next ' + noun.toLowerCase(), 1), x);
  dr.onkeydown = (e) => {
    if (!step || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    step(e.key === 'ArrowRight' ? 1 : -1);
  };
  /* Mobile: the drawer is a bottom sheet; the handle (and the header) drag it down to close. */
  const grab = el('div', 'sheet-grab');
  grab.setAttribute('aria-hidden', 'true');
  head.append(grab, el('h2', 'lab', 'Shared projects'), tools);
  dragToClose(head, dr, onClose);
  const body = el('div', 'dr-body');
  return { head, body, swap };
}

/* One project row. w: { kind: 'film'|'tv', poster, title }; cap: "Film · 2017"; coll: tag text or null. */
function drawerRow(w, cap, title, coll, lines) {
  const r = el('div', 'dr-row ' + typeOf(w));
  const tx = el('div', 'dr-rt');
  tx.append(el('div', 'dr-cap', cap), el('div', 'dr-title', title));
  if (coll) tx.append(el('div', 'dr-coll', coll));
  lines.forEach((l) => l && tx.append(el('div', 'dr-line', l)));
  r.append(poster(w, 64, 96), tx);
  return r;
}
/* A loading row: same height as a real row, static blocks. */
function drawerSkeleton() {
  const r = el('div', 'dr-row dr-skel');
  r.setAttribute('aria-hidden', 'true');
  const tx = el('div', 'dr-rt');
  ['dr-sk-cap', 'dr-sk-title', 'dr-sk-line', 'dr-sk-line'].forEach((c) => tx.append(el('i', 'skel-bar ' + c)));
  r.append(el('div', 'po dr-sk-po'), tx);
  return r;
}

/* The projects a collaborator shares with the root, one row each: a film by its own title (sequels separate), a series
   once with its season range. The collection shows only as a secondary tag, and only when 2+ shared films are in the
   same collection. Used by the desktop drawer and the mobile collaborator list. */
function projectRows(profile, name, groups) {
  const rootFirst = firstName(profile.name);
  const theirFirst = firstName(name);
  const perCollection = new Map();
  groups.forEach((g) => g.collection && perCollection.set(g.collection.id, (perCollection.get(g.collection.id) || 0) + 1));
  return groups.map((g) => {
    const a0 = g.apps[0];
    const w = a0.work;
    const kind = w.kind === 'tv' ? 'TV' : 'Film';
    const many = g.isCollection && g.apps.length > 1 ? ' · ' + g.apps.length + ' films' : '';
    const nums = (w.seasons || []).map((x) => x.n).filter(Boolean);
    const seasons = nums.length > 1 ? ' · Seasons ' + Math.min(...nums) + '–' + Math.max(...nums) : nums.length ? ' · Season ' + nums[0] : '';
    const coll = !g.isCollection && g.collection && perCollection.get(g.collection.id) > 1 ? 'Part of ' + collectionLabel(g.collection.name) + ' collection' : null;
    const theirs = (a0.roles && a0.roles.length ? a0.roles : [a0.role]).filter(Boolean).join(' · ');
    return drawerRow(w, kind + ' · ' + span(g.first, g.last) + many + seasons, g.name, coll, [w.role && rootFirst + ': ' + w.role, theirs && theirFirst + ': ' + theirs]);
  });
}

/*
 * Mobile collaborator list (the profile's bottom sheet). One ranked list of the root's collaborators (2+ projects
 * together, rankedConnections), as an accordion: the selected person's row is open and shows the projects they
 * share with the root; opening another closes it; the open row's chevron closes it (nobody selected, the sheet stays).
 * Header: "{Name}'s Top Collaborators" in the section subhead style, ×, drag handle. Bottom bar: Previous, position,
 * Next (the stepper, now the main controls). LIST_STEP rows at first, LIST_STEP more per tap, at most LIST_MAX; the
 * selected person is always shown, even ranked lower.
 */
const LIST_STEP = 25;
const LIST_MAX = 100;
const listShown = new Map(); // profile id -> rows shown
function renderCollabList(dr, profile, pin, ranked, { projects, labelOf, onPin, onClose, href, step }) {
  const prev = dr.dataset.mode === 'list' ? dr.querySelector('.cl-list') : null;
  const prevTop = prev ? prev.scrollTop : 0;
  const prevSel = dr.dataset.sel || '';
  dr.dataset.mode = 'list';
  dr.dataset.pid = 'list';
  dr.dataset.sel = String(pin.pid ?? '');
  dr.onkeydown = (e) => {
    if (!step || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    step(e.key === 'ArrowRight' ? 1 : -1);
  };
  const at = ranked.findIndex((p) => p.id === pin.pid);
  const want = Math.max(listShown.get(profile.id) || LIST_STEP, at + 1);
  const n = Math.min(ranked.length, Math.max(at + 1, Math.min(want, LIST_MAX)));

  const head = el('div', 'dr-head cl-head');
  const grab = el('div', 'sheet-grab');
  grab.setAttribute('aria-hidden', 'true');
  const title = el('h2', 'sec-h cl-title', profile.name + '’s Top Collaborators');
  title.id = 'cl-title';
  const x = el('button', 'dr-x dr-cell', '×');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close top collaborators');
  x.onclick = onClose;
  head.append(grab, title, x);
  dragToClose(head, dr, onClose);

  const body = el('div', 'dr-body cl-list');
  ranked.slice(0, n).forEach((p, i) => {
    const info = profile.people.get(p.id) || {};
    const sub = labelOf(p.id) + ' · ' + span(p.first, p.last);
    const rank = el('span', 'cl-rank', String(i + 1));
    const face = avatar(p.name, info.photo, 40);
    const cnt = el('span', 'cl-n', String(p.projects));
    const chev = el('span', 'cl-chev');
    chev.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
    if (p.id !== pin.pid) {
      const b = el('button', 'cl-row');
      b.type = 'button';
      b.dataset.pid = String(p.id);
      b.setAttribute('aria-expanded', 'false');
      b.setAttribute('aria-label', (i + 1) + '. ' + p.name + ', ' + sub + ', ' + p.projects + ' projects together. Show shared projects');
      const t = el('span', 'cl-t');
      t.append(el('span', 'cl-name', p.name), el('span', 'cl-sub', sub));
      b.append(rank, face, t, cnt, chev);
      b.onclick = () => onPin({ pid: p.id, label: labelOf(p.id), origin: 'list' }, '.cl-open .cl-tog');
      body.append(b);
      return;
    }
    const item = el('div', 'cl-open');
    const oh = el('div', 'cl-row cl-ohead');
    const t = el('span', 'cl-t');
    /* the name (and its arrow) opens their profile: one 44px link */
    const link = el('a', 'cl-link mc-row');
    link.href = href(p.id);
    link.setAttribute('aria-label', 'Open ' + p.name + '’s profile');
    const arr = el('span', 'cl-arr', '↗');
    arr.setAttribute('aria-hidden', 'true');
    link.append(el('span', 'mc-link cl-name', p.name), arr);
    t.append(link, el('span', 'cl-sub', sub));
    const tog = el('button', 'cl-tog');
    tog.type = 'button';
    tog.setAttribute('aria-expanded', 'true');
    tog.setAttribute('aria-label', 'Hide shared projects with ' + p.name);
    tog.append(cnt, chev);
    tog.onclick = () => onPin({ pid: null, label: '', origin: 'list' }, '.cl-row[data-pid="' + p.id + '"]');
    oh.append(rank, face, t, tog);
    const groups = projects(p.id);
    const sum = el('div', 'dr-sum cl-sum', 'Together in ' + groups.length + (groups.length === 1 ? ' project' : ' projects') + ' · ' + span(p.first, p.last));
    item.append(oh, sum, ...projectRows(profile, p.name, groups));
    body.append(item);
  });
  if (n < Math.min(ranked.length, LIST_MAX)) {
    const more = el('div', 'cl-more');
    const b = el('button', 'kc lab cl-more-b', 'Show ' + Math.min(LIST_STEP, Math.min(ranked.length, LIST_MAX) - n) + ' more');
    b.type = 'button';
    b.onclick = () => {
      listShown.set(profile.id, n + LIST_STEP);
      renderCollabList(dr, profile, pin, ranked, { projects, labelOf, onPin, onClose, href, step });
      const next = dr.querySelectorAll('.cl-list > *')[n];
      if (next) (next.matches('button') ? next : next.querySelector('a, button')).focus({ preventScroll: true });
    };
    more.append(b);
    body.append(more);
  } else if (ranked.length > n) {
    body.append(el('div', 'cl-note', 'Top ' + n + ' of ' + ranked.length + ' collaborators'));
  }
  if (!ranked.length) body.append(el('div', 'dr-err', 'No one has worked with ' + profile.name + ' on 2+ projects in this view.'));

  /* Bottom bar: the stepper (the sheet's main controls), 48px buttons above the safe area. */
  const bar = el('div', 'cl-bar');
  const stepBtn = (cls, txt, label, d) => {
    const b = el('button', 'cl-step lab ' + cls, txt);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    if (step) b.onclick = () => step(d);
    else b.disabled = true;
    return b;
  };
  const pos = el('div', 'cl-pos', at >= 0 ? (at + 1) + ' of ' + ranked.length : ranked.length + (ranked.length === 1 ? ' collaborator' : ' collaborators'));
  pos.setAttribute('aria-live', 'polite');
  bar.append(stepBtn('cl-prev dr-prev', '‹ Previous', 'Previous collaborator', -1), pos, stepBtn('cl-next dr-next', 'Next ›', 'Next collaborator', 1));

  dr.setAttribute('aria-labelledby', 'cl-title');
  dr.replaceChildren(head, body, bar);
  /* Keep the reader's place; a newly selected row scrolls to the top of the list (its head then sticks there). */
  const open = body.querySelector('.cl-open');
  if (open && dr.dataset.sel !== prevSel) body.scrollTop = open.offsetTop;
  else body.scrollTop = prevTop;
}

function renderDrawer(dr, profile, pin, groups, { onClose, href, step, rank, total }) {
  delete dr.dataset.mode;
  const info = profile.people.get(pin.pid) || {};
  const name = info.name || '';
  const { head, body, swap } = drawerFrame(dr, String(pin.pid), { onClose, step, rank, total, noun: 'Connection' });

  const who = el('div', 'dr-who');
  const av = ring(avatar(name, info.photo, 64), groups.length);
  const t = el('div', 'dr-wt');
  const nm = el('h3', 'dr-name');
  nm.id = 'dr-name';
  const nmLink = el('a', 'mc-link', name);
  nmLink.href = href(pin.pid);
  nm.append(nmLink);
  const yrs = groups.length ? span(Math.min(...groups.map((g) => g.first)), Math.max(...groups.map((g) => g.last))) : '';
  t.append(
    el('div', 'lab dr-role', pin.label || ''),
    nm,
    el('div', 'dr-sum', groups.length ? 'Together in ' + groups.length + (groups.length === 1 ? ' project' : ' projects') + ' · ' + yrs : 'No shared projects in this view')
  );
  if (rank) t.append(el('div', 'dr-rank', 'Connection ' + rank + ' of ' + total + ' · ranked by projects together'));
  who.append(av, t);

  body.append(...projectRows(profile, name, groups));

  const foot = el('a', 'dr-foot mc-row');
  foot.href = href(pin.pid);
  foot.append(el('span', 'mc-link', 'View ' + name + '’s profile'), el('span', 'dr-arr', '→'));
  dr.setAttribute('aria-labelledby', 'dr-name');
  /* The person block stays put; only the project list scrolls beneath it. */
  if (swap) [who, body, foot].forEach((n) => n.classList.add('swap'));
  dr.append(head, who, body, foot);
}

/*
 * Pair mode (homepage). pair: { a, b: { id, name, photo?, roles: [labels] }, count, scope: 'all time · All cast & crew'
 * or 'all projects' }. films: null while loading (skeleton rows), { error } on failure, or the list from
 * sharedProjects already filtered to the clicked number's era and pairing. Both names link to their profiles.
 */
export function renderPairDrawer(dr, pair, films, { onClose, step, rank, total, href, onRetry }) {
  const { head, body, swap } = drawerFrame(dr, pair.a.id + '-' + pair.b.id, { onClose, step, rank, total, noun: 'Pair' });
  const list = Array.isArray(films) ? films : null;
  const n = list ? list.length : pair.count;
  const who = el('div', 'dr-who dr-pair');
  const person = (p) => {
    const c = el('div', 'dr-pp');
    const av = avatar(p.name, p.photo, 64);
    av.classList.add('rep'); // the repeat-collaborator ring; the count is in the scope line, so no badge
    const nm = el('h3', 'dr-pname');
    const link = el('a', 'mc-link', p.name);
    link.href = href(p.id);
    nm.append(link);
    c.append(av, nm, el('div', 'lab dr-role', (p.roles || []).join(' · ')));
    return c;
  };
  who.append(person(pair.a), el('div', 'dr-px', '×'), person(pair.b));
  const scope = el('div', 'dr-sum dr-scope', n + (n === 1 ? ' project' : ' projects') + ' together · ' + pair.scope);
  scope.id = 'dr-scope';
  const top = el('div', 'dr-pairbox');
  top.append(who, scope);
  if (rank) top.append(el('div', 'dr-rank', 'Pair ' + rank + ' of ' + total + ' · in the order shown'));

  if (!list && films && films.error) {
    const line = el('div', 'dr-err');
    const retry = el('button', 'mc-link dr-retry', 'Retry');
    retry.type = 'button';
    retry.onclick = onRetry;
    line.append('The shared projects could not be loaded. ', retry);
    body.append(line);
  } else if (!list) {
    for (let i = 0; i < Math.min(pair.count, 6); i++) body.append(drawerSkeleton());
  } else {
    const fa = firstName(pair.a.name);
    const fb = firstName(pair.b.name);
    const perCollection = new Map();
    list.forEach((f) => f.collection && perCollection.set(f.collection.id, (perCollection.get(f.collection.id) || 0) + 1));
    list.forEach((f) => {
      const coll = f.collection && perCollection.get(f.collection.id) > 1 ? 'Part of ' + collectionLabel(f.collection.name) + ' collection' : null;
      const ra = (f.roles[pair.a.id] || []).join(' · ');
      const rb = (f.roles[pair.b.id] || []).join(' · ');
      body.append(drawerRow({ kind: 'film', poster: f.poster, title: f.title }, 'Film · ' + f.year, f.title, coll, [ra && fa + ': ' + ra, rb && fb + ': ' + rb]));
    });
    if (!list.length) body.append(el('div', 'dr-err', 'No shared projects found on TMDB right now.'));
  }
  const names = el('span', 'sr-only');
  names.id = 'dr-pairname';
  names.textContent = pair.a.name + ' and ' + pair.b.name;
  body.append(names);
  dr.setAttribute('aria-labelledby', 'dr-pairname');
  if (swap) [top, body].forEach((n) => n.classList.add('swap'));
  dr.append(head, top, body);
}
