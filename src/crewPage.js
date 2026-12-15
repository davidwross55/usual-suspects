/*
 * "Assemble the crew" page (#/crew daily, #/crew/play free play, #/crew/play/<id> free play with an anchor).
 * Rules in src/crew.js, data in src/crewData.js. Main.js passes its page chrome (shell, footer, logo cell) in, so
 * this module never imports main.js.
 */
import './styles/crew.css';
import { DEMO } from './config.js';
import { api, img } from './tmdb.js';
import { search } from './data.js';
import { featuredDateKey } from './rotation.js';
import { lockScroll, scrim, dragToClose } from './sheet.js';
import { crewData } from './crewData.js';
import {
  WEIGHTS, anchorKind, slotsFor, collaborators, rankRole, validatePick, bonusAnswer, scoreCrew, benchmarkPicks,
  percentOf, dailyAnchor, crewNumber, bonusOptions, shareText,
} from './crew.js';

const el = (tag, cls, txt) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
};
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const D = crewData(api);
const STORE = 'us-crew-';

/* A face: the photo, or initials on the face gradient. */
function face(name, path, cls = 'cr-face', size = 'w185') {
  const f = el('span', cls);
  if (path) {
    const i = el('img');
    i.src = img(path, size);
    i.alt = '';
    i.loading = 'lazy';
    f.append(i);
  } else f.append(el('span', 'cr-ini', String(name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('')));
  return f;
}

/* ---------- the bottom sheet (a side panel on desktop), one at a time ---------- */
let sheet = null;
function openSheet(title, fill, onClosed) {
  closeSheet(true);
  const s = el('div', 'drawer cr-sheet');
  s.setAttribute('role', 'dialog');
  s.setAttribute('aria-modal', 'true');
  s.setAttribute('aria-labelledby', 'cr-sheet-t');
  const head = el('div', 'dr-head cr-sh-head');
  const grab = el('span', 'sheet-grab');
  const h = el('h2', 'lab', title);
  h.id = 'cr-sheet-t';
  const x = el('button', 'cr-x', '×');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close');
  x.onclick = () => closeSheet();
  head.append(grab, h, x);
  const body = el('div', 'cr-sh-body');
  s.append(head, body);
  document.body.append(s);
  const back = document.activeElement;
  sheet = { s, onClosed, back };
  fill(body);
  dragToClose(head, s, () => closeSheet());
  lockScroll(true);
  scrim(() => closeSheet());
  requestAnimationFrame(() => requestAnimationFrame(() => s.classList.add('open')));
  setTimeout(() => (body.querySelector('input, button') || x).focus(), reduced() ? 0 : 60);
  return body;
}
function closeSheet(instant = false) {
  if (!sheet) return;
  const { s, onClosed, back } = sheet;
  sheet = null;
  lockScroll(false);
  scrim(null);
  s.classList.remove('open');
  setTimeout(() => s.remove(), instant || reduced() ? 0 : 240);
  if (back && back.isConnected) back.focus();
  if (onClosed) onClosed();
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && sheet) closeSheet();
});

/* ---------- page ---------- */
/*
 * chrome: { shell(), footer(), logoCell(), appName }. mode: 'daily' | 'play'. anchorId: free play's anchor, if any.
 */
export function crewPage(chrome, mode, anchorId = null) {
  closeSheet(true);
  const frame = chrome.shell();
  const nav = el('header', 'band pnav cr-nav');
  const home = el('a', 'logo');
  home.href = '#/';
  home.append(chrome.logoCell(), el('span', 'logo-word', chrome.appName));
  const tabs = el('nav', 'cr-tabs');
  tabs.setAttribute('aria-label', 'Game');
  [['Daily', '#/crew', mode === 'daily'], ['Free play', '#/crew/play', mode === 'play']].forEach(([t, h, on]) => {
    const a = el('a', 'mc-link cr-tab', t);
    a.href = h;
    if (on) a.setAttribute('aria-current', 'page');
    tabs.append(a);
  });
  nav.append(home, tabs);
  const main = el('main', 'crew');
  frame.append(nav, main, chrome.footer());
  document.title = 'Assemble the crew · ' + chrome.appName;

  if (DEMO) {
    main.append(el('p', 'band cr-note', 'The crew game needs TMDB data. Add VITE_TMDB_TOKEN to .env.'));
    return;
  }
  if (mode === 'daily') return daily(main);
  if (anchorId == null) return chooseAnchor(main);
  return game(main, { anchorId: +anchorId, mode: 'play' });
}

async function daily(main) {
  const date = featuredDateKey();
  const status = el('p', 'band cr-note', 'Dealing today’s anchor…');
  main.append(status);
  let data;
  try {
    data = (await import('./crewData.json')).default;
  } catch (e) {
    status.textContent = 'Couldn’t load today’s game: ' + e.message;
    return;
  }
  const a = dailyAnchor(date, data.daily);
  status.remove();
  game(main, { anchorId: a.id, mode: 'daily', date, number: crewNumber(date), pools: data });
}

/* Free play without an anchor: search for a director or an actor. */
function chooseAnchor(main) {
  const head = el('section', 'band cr-head');
  head.append(el('p', 'lab cr-eyebrow', 'Assemble the crew · Free play'), el('h1', 'cr-title', 'Pick an anchor'), el('p', 'cr-sub', 'Any director or actor. You’ll build the crew around them.'));
  const box = el('div', 'band cr-pick');
  const field = searchField('Search a director or an actor', (r, msg) => {
    if (!anchorKind(r.dept)) return msg('Pick a director or an actor (' + r.name + ' is listed under ' + (r.dept || 'another department') + ').');
    location.hash = '#/crew/play/' + r.id;
  });
  box.append(field.root);
  main.append(head, box);
  field.input.focus();
}

/* A search input with a result list. onPick(result, showMessage). */
function searchField(placeholder, onPick) {
  const root = el('div', 'cr-search');
  const input = el('input', 'cr-input');
  input.type = 'search';
  input.placeholder = placeholder;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-label', placeholder);
  const msg = el('p', 'cr-msg');
  msg.setAttribute('role', 'alert');
  const list = el('div', 'cr-results');
  root.append(input, msg, list);
  let timer = 0;
  let seq = 0;
  const say = (t) => (msg.textContent = t || '');
  input.oninput = () => {
    clearTimeout(timer);
    say('');
    timer = setTimeout(async () => {
      const q = input.value.trim();
      const my = ++seq;
      if (q.length < 2) return list.replaceChildren();
      let res;
      try {
        res = await search(q);
      } catch (e) {
        return say('Search failed: ' + e.message);
      }
      if (my !== seq) return;
      list.replaceChildren(...(res.length ? [] : [el('p', 'cr-empty', 'No one found for “' + q + '”')]));
      res.forEach((r) => {
        const b = el('button', 'cr-res');
        b.type = 'button';
        const t = el('span', 'cr-res-t');
        t.append(el('span', 'cr-res-n', r.name), el('span', 'cr-res-m', [r.dept, (r.known || []).join(', ')].filter(Boolean).join(' · ')));
        b.append(face(r.name, r.photo, 'cr-res-f', 'w92'), t);
        b.onclick = () => onPick(r, say);
        list.append(b);
      });
    }, 250);
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      const f = list.querySelector('.cr-res');
      if (f) f.click();
    }
  };
  return { root, input, say };
}

/* ---------- one game ---------- */
async function game(main, opts) {
  const { anchorId, mode, date, number } = opts;
  const head = el('section', 'band cr-head');
  const status = el('p', 'cr-sub', 'Loading…');
  head.append(el('p', 'lab cr-eyebrow', mode === 'daily' ? 'Assemble the crew · Daily #' + number : 'Assemble the crew · Free play'), status);
  main.append(head);

  let anchor;
  try {
    anchor = await D.anchorIndex(anchorId, (n, of) => (status.textContent = 'Reading their films… ' + n + ' / ' + of));
  } catch (e) {
    status.textContent = 'Couldn’t load this anchor: ' + e.message;
    return;
  }
  if (!main.isConnected) return;
  const kind = mode === 'daily' ? 'director' : anchorKind(anchor.dept);
  if (!kind || !anchor.films.length) {
    status.textContent = anchor.name + ' has no films that count here (50+ votes, no shorts or documentaries).';
    return;
  }
  const pools = opts.pools || (await import('./crewData.json')).default;
  const collab = collaborators(anchor);
  const slots = slotsFor(kind);
  const answers = {
    composer: (bonusAnswer(collab, 'Composer', anchor.names) || {}).id ?? null,
    dp: (bonusAnswer(collab, 'Cinematographer', anchor.names) || {}).id ?? null,
  };
  const topActors = rankRole(collab, 'Actor', anchor.names).slice(0, WEIGHTS.deepCutTop).map((p) => p.id);
  const recall = slots.filter((s) => !s.bonus);
  const people = new Map(); // pid -> { name, photo }
  const who = (pid) => people.get(pid) || { name: anchor.names.get(pid) || '', photo: anchor.photos.get(pid) || null };

  const title = el('h1', 'cr-title');
  const anchorLine = el('span', 'cr-anchor-name', anchor.name);
  title.append('Build ', anchorLine, '’s crew');
  const need = kind === 'director' ? 'Pick six actors who have worked with ' + anchor.name + '.' : 'Pick five co-stars and a director who have worked with ' + anchor.name + '.';
  status.textContent = need + ' The two bonus crew slots are optional. One submission; no changes after.';
  head.insertBefore(title, status);

  /* saved daily game: show the result again */
  const saveKey = mode === 'daily' ? STORE + date : null;
  let saved = null;
  try {
    saved = saveKey ? JSON.parse(localStorage.getItem(saveKey) || 'null') : null;
  } catch {}
  if (saved && saved.anchorId !== anchor.id) saved = null;
  const picks = saved ? { ...saved.picks } : {};
  if (saved) Object.entries(saved.people || {}).forEach(([k, v]) => people.set(+k, v));

  const boardWrap = el('section', 'band cr-boardwrap');
  const board = el('div', 'cr-board');
  board.setAttribute('role', 'group');
  board.setAttribute('aria-label', 'Your crew');
  const bar = el('div', 'cr-bar');
  const count = el('p', 'cr-count');
  count.setAttribute('aria-live', 'polite');
  const submit = el('button', 'cr-submit', 'Submit crew');
  submit.type = 'button';
  bar.append(count, submit);
  boardWrap.append(board, bar);
  main.append(boardWrap);
  const result = el('div', 'cr-result');
  main.append(result);

  const optionsCache = new Map();
  const bonusChoices = async (s) => {
    if (!optionsCache.has(s.kind)) {
      optionsCache.set(s.kind, (async () => {
        const answer = answers[s.kind];
        const seed = (mode === 'daily' ? 'crew-' + date : 'crew-' + anchor.id) + '-' + s.kind;
        const decoys = await D.decoys(s.kind === 'dp' ? pools.dps : pools.composers, anchor, collab, seed);
        decoys.forEach((d) => people.set(d.id, { name: d.name, photo: null }));
        const ids = bonusOptions(answer, decoys.map((d) => d.id), seed);
        await Promise.all(ids.map(async (id) => {
          try {
            const p = await D.person(id);
            people.set(id, { name: p.name, photo: p.profile_path || null });
          } catch {}
        }));
        return ids;
      })());
    }
    return optionsCache.get(s.kind);
  };

  const filled = () => recall.filter((s) => picks[s.pos] != null).length;
  function renderBoard() {
    board.replaceChildren();
    for (let pos = 0; pos < 9; pos++) {
      if (pos === 4) {
        const c = el('div', 'cr-cell cr-anchor');
        c.append(face(anchor.name, anchor.photo, 'cr-face', 'h632'), el('span', 'cr-cap'));
        c.lastChild.append(el('span', 'lab cr-role', kind === 'director' ? 'Director' : 'Anchor'), el('span', 'cr-name', anchor.name));
        board.append(c);
        continue;
      }
      const s = slots.find((x) => x.pos === pos);
      const pid = picks[pos];
      const b = el('button', 'cr-cell cr-slot' + (s.bonus ? ' cr-bonus' : '') + (pid != null ? ' cr-filled' : ''));
      b.type = 'button';
      const unavailable = s.bonus && answers[s.kind] == null;
      if (pid != null) {
        const p = who(pid);
        b.append(face(p.name, p.photo), el('span', 'cr-cap'));
        b.lastChild.append(el('span', 'lab cr-role', s.label + (s.bonus ? ' · bonus' : '')), el('span', 'cr-name', p.name));
        b.setAttribute('aria-label', s.label + ': ' + p.name + '. Change');
      } else if (unavailable) {
        b.disabled = true;
        b.append(el('span', 'cr-plus', '–'), el('span', 'lab cr-role', 'No repeat ' + s.label.toLowerCase()));
      } else {
        b.append(el('span', 'cr-plus', '+'), el('span', 'lab cr-role', s.label), s.bonus ? el('span', 'cr-opt', 'Bonus · optional') : '');
        b.setAttribute('aria-label', (s.bonus ? 'Bonus ' : '') + s.label + ': empty. Pick');
      }
      b.onclick = () => (s.bonus ? bonusSheet(s) : recallSheet(s));
      board.append(b);
    }
    const bonusFilled = slots.filter((s) => s.bonus && picks[s.pos] != null).length;
    const bonusAvail = slots.filter((s) => s.bonus && answers[s.kind] != null).length;
    count.textContent = filled() + ' of ' + recall.length + ' required · ' + bonusFilled + ' of ' + bonusAvail + ' bonus';
    submit.disabled = filled() < recall.length;
  }

  function place(s, pid, info) {
    if (info) people.set(pid, info);
    picks[s.pos] = pid;
    if (pid != null) D.personFilms(pid).catch(() => {}); // warm the cache for scoring
    renderBoard();
  }

  function recallSheet(s) {
    const current = picks[s.pos];
    openSheet(s.label + ' · ' + (recall.indexOf(s) + 1) + ' of ' + recall.length, (body) => {
      if (current != null) {
        const row = el('div', 'cr-current');
        const rm = el('button', 'cr-ghost', 'Remove');
        rm.type = 'button';
        rm.onclick = () => {
          place(s, null);
          closeSheet();
        };
        row.append(face(who(current).name, who(current).photo, 'cr-res-f', 'w92'), el('span', 'cr-res-n', who(current).name), rm);
        body.append(row);
      }
      const hint = s.role === 'Director' ? 'Search a director of a film with ' + anchor.name : 'Search an actor who worked with ' + anchor.name;
      const field = searchField(hint, (r, say) => {
        const crew = Object.entries(picks).filter(([pos, v]) => +pos !== s.pos && v != null).map(([, v]) => v);
        const why = validatePick(s, r.id, { anchor, collab, crew, anchorName: anchor.name });
        if (why) return say(why + ' Choose again.');
        place(s, r.id, { name: r.name, photo: r.photo });
        closeSheet();
      });
      body.append(field.root);
    });
  }

  function bonusSheet(s) {
    openSheet('Bonus · ' + s.label, async (body) => {
      body.append(el('p', 'cr-sh-note', 'Who has scored the most of ' + anchor.name + '’s films' + (s.kind === 'dp' ? ' as cinematographer' : '') + '? One of these four. Skipping costs nothing.'));
      const list = el('div', 'cr-options');
      list.append(...[0, 1, 2, 3].map(() => el('div', 'cr-opt-skel')));
      body.append(list);
      let ids;
      try {
        ids = await bonusChoices(s);
      } catch (e) {
        list.replaceChildren(el('p', 'cr-msg', 'Couldn’t load the options: ' + e.message));
        return;
      }
      if (!list.isConnected) return;
      list.replaceChildren(...ids.map((id) => {
        const b = el('button', 'cr-res cr-option');
        b.type = 'button';
        b.setAttribute('aria-pressed', String(picks[s.pos] === id));
        b.append(face(who(id).name, who(id).photo, 'cr-res-f', 'w92'), el('span', 'cr-res-n', who(id).name));
        b.onclick = () => {
          const crew = Object.entries(picks).filter(([pos, v]) => +pos !== s.pos && v != null).map(([, v]) => v);
          if (crew.includes(id)) return;
          place(s, id);
          closeSheet();
        };
        return b;
      }));
      const skip = el('button', 'cr-ghost cr-skip', picks[s.pos] != null ? 'Clear this slot' : 'Skip this slot');
      skip.type = 'button';
      skip.onclick = () => {
        place(s, null);
        closeSheet();
      };
      body.append(skip);
    });
  }

  submit.onclick = async () => {
    if (submit.disabled) return;
    submit.disabled = true;
    submit.textContent = 'Scoring…';
    board.querySelectorAll('button').forEach((b) => (b.disabled = true));
    try {
      await reveal(true);
    } catch (e) {
      submit.textContent = 'Submit crew';
      submit.disabled = false;
      renderBoard();
      count.textContent = 'Scoring failed: ' + e.message + '. Try again.';
      return;
    }
    if (saveKey) {
      try {
        const keep = {};
        Object.values(picks).forEach((pid) => pid != null && (keep[pid] = who(pid)));
        localStorage.setItem(saveKey, JSON.stringify({ anchorId: anchor.id, picks, people: keep }));
      } catch {}
    }
  };

  /* score the player and the benchmark, then reveal slot by slot */
  async function reveal(animate) {
    const bench = benchmarkPicks(slots, collab, anchor.names);
    const all = [...Object.values(picks), ...Object.values(bench)].filter((x) => x != null);
    const links = D.linkGetter(await D.hiddenLinks(all, anchor));
    const scoredPicks = { ...picks };
    slots.forEach((s) => (scoredPicks[s.pos] = picks[s.pos] ?? null));
    const mine = scoreCrew({ slots, picks: scoredPicks, collab, topActors, answers, links });
    const theirs = scoreCrew({ slots, picks: bench, collab, topActors, answers, links });
    const pct = percentOf(mine.total, theirs.total);
    bar.remove();
    renderResultBoard(board, mine, animate);
    result.replaceChildren();
    const score = el('section', 'band cr-score');
    const big = el('p', 'cr-total');
    big.append(el('span', 'cr-pts', String(mine.total)), el('span', 'cr-unit', ' pts'));
    const vs = el('p', 'cr-vs', pct > 100 ? 'Beat the benchmark: ' + pct + '% of the strongest crew we found (' + theirs.total + ' pts)' : pct + '% of the strongest crew we found (' + theirs.total + ' pts)');
    score.append(el('p', 'lab cr-eyebrow', 'Your crew'), big, vs);
    if (pct > 100) score.classList.add('cr-beat');
    result.append(score, receipts(mine), benchBlock(theirs), shareBlock(mine, pct));
    if (animate && !reduced()) {
      const n = 8 * 160 + 200;
      result.classList.add('cr-later');
      result.style.animationDelay = n + 'ms';
    }
  }

  function tileFor(r, s) {
    const c = el('div', 'cr-cell cr-tile' + (s.bonus ? ' cr-bonus' : '') + (r.pid == null ? ' cr-miss' : ''));
    if (r.pid == null) {
      c.append(el('span', 'cr-plus', '–'), el('span', 'lab cr-role', s.label + (s.bonus ? ' · skipped' : '')));
      return c;
    }
    const p = who(r.pid);
    const tags = el('span', 'cr-tags');
    if (r.linked) tags.append(el('span', 'cr-tag cr-tag-link', 'Hidden link'));
    if (r.deepCut) tags.append(el('span', 'cr-tag', 'Deep cut'));
    if (r.correct === false) tags.append(el('span', 'cr-tag cr-tag-off', 'Decoy'));
    /* the badge alone in the corner; labels replace the role line in the caption (the board position says the role) */
    c.append(face(p.name, p.photo), el('span', 'cr-pts-b', '+' + r.points), el('span', 'cr-cap'));
    c.lastChild.append(tags.childNodes.length ? tags : el('span', 'lab cr-role', s.label), el('span', 'cr-name', p.name));
    c.setAttribute('aria-label', s.label + ': ' + p.name + ', ' + r.points + ' points' + (r.linked ? ', hidden link' : '') + (r.deepCut ? ', deep cut' : '') + (r.correct === false ? ', decoy' : ''));
    return c;
  }
  function renderResultBoard(target, res, animate) {
    target.replaceChildren();
    target.classList.add('cr-done');
    let i = 0;
    for (let pos = 0; pos < 9; pos++) {
      let c;
      if (pos === 4) {
        c = el('div', 'cr-cell cr-anchor');
        c.append(face(anchor.name, anchor.photo, 'cr-face', 'h632'), el('span', 'cr-cap'));
        c.lastChild.append(el('span', 'lab cr-role', kind === 'director' ? 'Director' : 'Anchor'), el('span', 'cr-name', anchor.name));
      } else {
        const s = slots.find((x) => x.pos === pos);
        c = tileFor(res.slots.find((r) => r.pos === pos), s);
        if (animate && !reduced()) {
          c.classList.add('cr-rev');
          c.style.animationDelay = i++ * 160 + 'ms';
        }
      }
      target.append(c);
    }
  }

  function receipts(res) {
    const sec = el('section', 'band cr-receipts');
    const pts = res.links.reduce((s, l) => s + l.points, 0);
    sec.append(el('h2', 'sec-h', 'Hidden links'), el('p', 'cr-sub', res.links.length ? 'Films your crew made together without ' + anchor.name + ': +' + pts + ' pts (up to ' + WEIGHTS.linkCap + ' per pair).' : 'None this time: no two of your picks share a film without ' + anchor.name + '.'));
    res.links.forEach((l) => {
      const pair = el('div', 'cr-link');
      const h = el('p', 'cr-link-h');
      h.append(el('span', 'cr-link-names', who(l.a).name + ' × ' + who(l.b).name), el('span', 'cr-link-pts', '+' + l.points));
      pair.append(h);
      l.films.forEach((f) => {
        const r = el('div', 'cr-receipt');
        const poster = el('span', 'cr-poster');
        if (f.poster) {
          const i = el('img');
          i.src = img(f.poster, 'w92');
          i.alt = '';
          i.loading = 'lazy';
          poster.append(i);
        }
        const t = el('p', 'cr-rc-t');
        t.append('Also together in ', el('span', 'cr-rc-title', f.title), ', ' + f.year);
        r.append(poster, t);
        pair.append(r);
      });
      sec.append(pair);
    });
    return sec;
  }

  function benchBlock(res) {
    const sec = el('section', 'band cr-bench');
    sec.append(el('h2', 'sec-h', 'The strongest crew we found'), el('p', 'cr-sub', anchor.name + '’s most frequent collaborators in each slot, scored by the same rules: ' + res.total + ' pts.'));
    const b = el('div', 'cr-board cr-board-sm');
    renderResultBoard(b, res, false);
    sec.append(b);
    return sec;
  }

  function shareBlock(res, pct) {
    const sec = el('section', 'band cr-share');
    const text = shareText({ number: mode === 'daily' ? number : null, total: res.total, percent: pct, result: res });
    const pre = el('pre', 'cr-share-t', text);
    const copy = el('button', 'cr-submit', 'Copy result');
    copy.type = 'button';
    const done = el('span', 'cr-copied');
    done.setAttribute('aria-live', 'polite');
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(text);
        done.textContent = 'Copied';
      } catch {
        const r = document.createRange();
        r.selectNodeContents(pre);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
        done.textContent = 'Select and copy the text above';
      }
    };
    const row = el('div', 'cr-share-row');
    row.append(copy, done);
    if (mode === 'play') {
      const again = el('a', 'mc-link cr-again', 'Play again →');
      again.href = '#/crew/play';
      row.append(again);
    }
    sec.append(el('h2', 'sec-h', 'Share'), pre, row);
    return sec;
  }

  if (saved) {
    renderBoard();
    submit.disabled = true;
    try {
      await reveal(false);
    } catch (e) {
      count.textContent = 'Couldn’t score your saved crew: ' + e.message;
    }
  } else renderBoard();
}
