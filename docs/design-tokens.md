# Usual Suspects: design tokens (as built)

Every value below comes from the code on branch `top-connections-filters` (commit `b05afd0`). The sources are:

- `src/styles.css` and `src/styles/links.css`
- `index.html` and `src/config.js`
- `public/`
- Values set from JavaScript (`src/grid.js`, `src/main.js`, `src/menu.js`), with the file named

"Rendered" values were measured in headless Chrome on the dev server. "Not defined" means the code does not set the value.

---

## 1. Colors

### Backgrounds

| Value | Variable | Used for |
|---|---|---|
| `#0b0b0d` | `--bg` | Page background. Also the drawer, search results list, tooltip, timeline label column, native `<option>`, and the ring's gap. Also `theme-color`, the manifest colors, and the large icons' tile. |
| `linear-gradient(165deg, #3a3a41, #1b1b20)` | `--face-bg` | Missing headshots and posters, the hero portrait panel, and search avatars |
| `rgba(143,136,234,.08)` | `--pin-bg` | Pinned person row and pressed collaborator tile |
| `rgba(143,136,234,.12)` | none (hard-coded) | Pressed segment of the Order toggle (`.seg button[aria-pressed=true]`) |
| `#111114` | `--menu-bg` (referenced but **never defined**, so the fallback is used) | Custom dropdown menu (`.tok-menu`) |
| `#17171c` | none | Skeleton bars (`.skel-bar`) and the skeleton poster in the drawer |
| `#23232a` | none | Top bar of the skeleton poster in the drawer |
| `#1d1d23` | none | Count text while loading (`.tc-n.skel`) |

### Text

| Value | Variable | Used for |
|---|---|---|
| `#f1f0ec` | `--text` | Primary text, the big search underline, the global focus outline, and the overview crop marks |
| `#aeadb5` | `--muted-up` | Homepage tagline only |
| `#8c8b94` | `--muted` | Secondary text, labels, static words in the sentence, ▾ carets, menu rows at rest |
| `#6d6c75` | `--dim` | Tertiary text: ranks, column heads, placeholders, the footer, disabled items, repeated years |
| `#a9a8b0` | `--face-fg` | Initials on a missing headshot or poster |
| `#e6c66a` | none | Demo-mode banner text |

### Borders and hairlines

| Value | Variable | Used for |
|---|---|---|
| `#2a2a31` | `--line` | Every divider (1px), the frame and panel sides, the menu border, the drawer's left edge |
| `#4a4a52` | `--line-strong` | Profile nav search underline, studio chips, the dashed empty-slot circle, dashed "Upcoming" outlines, tooltip border |
| `#33333a` | `--chip-off` | Borders of unpressed chips: key chips, Order segments, Try chips, Show more |

### Accents

| Value | Variable | Used for |
|---|---|---|
| `#8f88ea` | `--film` | **Brand color.** Film type, links on hover, count numbers, the collaborator ring, count badges, token underlines, focus rings on tokens and counts, the selected-row bar in the menu, film poster bars, the × in pair mode |
| `#3fae93` | `--tv` | TV type: key chip, overview squares, poster bars |
| `#f0a35e` | `--accent` | Amber. Only marks where the pinned person connects in the overview; also the center cell of the icon (written `#F0A35E` in the SVG) |

### States

| Value | Where it is defined | Used for |
|---|---|---|
| `#b9b4f4` | hard-coded | Hover color of a sentence token's underline (`.tok select:hover`, `.tok-btn:hover`) |
| `#17171b` | hard-coded | Active or hovered menu row (`.tok-opt.active`) |
| `#16161a` | hard-coded | Search result hover and focus (`.si:hover`) |
| `#131317` | hard-coded | Hover on collaborator tiles, drawer header cells, and the drawer footer |
| `--film` | variable | Link hover and focus text, drawn underline, chip hover border, pressed chip border |
| `--text` | variable | 1px global focus outline |

### Other colors

- **TMDB logo:** a gradient from `#90cea1` through `#3cbec9` (56%) to `#00b3e5`. It is TMDB's own file; don't recolor it.
- **Icon ghost cells:**
  - `#8a8a94` at 40% opacity in `favicon.svg` and `favicon-32.png`
  - `#2d2d35` in the large PNG icons
- **Tinted faces:** `TINTS` in grid.js, five rgba tints. They are off (`COLOR_FACES = false`), so they never render.

---

## 2. Typography

### Families

Loaded from Google Fonts in `index.html`.

| Variable | Stack | Weights loaded | Role |
|---|---|---|---|
| `--sans` | `'Inter Tight', system-ui, -apple-system, 'Segoe UI', sans-serif` | 400, 500, 600 | Display and body |
| `--mono` | `'JetBrains Mono', ui-monospace, Menlo, monospace` | 400, 500 | Data: counts, years, sub lines, eyebrows |
| `--label` | `'League Gothic', 'Oswald', Impact, sans-serif` | 400 | `.lab` labels only. Oswald is a fallback name only; it is never loaded. |

- **Body default:** `14px / 1.35 var(--sans)`.
- **Text transform:** none unless listed.
- **Letter-spacing:** in em unless shown in px.

### Variable sizes at 375, 768 and 1280px

| Style | Formula | Min | Max | 375 | 768 | 1280 |
|---|---|---|---|---|---|---|
| Sentence filter (`.topc-sentence`) | `clamp(18px, 1.2vw + 11px, 28px)` | 18px (below 583px) | 28px (from 1417px) | **18px** | **20.2px** | **26.4px** |
| Homepage title (`.home-title`) | `--ts = min(--fit-w, clamp(72px, 94vh − 370px, 220px))` | 72px on one line; below that it stacks, 40px floor | 220px | **59px** (stacked, rendered) | **101px** (rendered) | **187px** (rendered; same at 800px and 1000px tall) |
| Profile hero name (`.hero-name`) | `fitName`, set by JS | 40px | 72px (2+ words) or 96px (one word) | depends on the name | depends on the name | depends on the name |

Notes on the homepage title:

- `--fit-w` is the width-fit size that `fitHomeTitle()` measures in JS.
- The vh limit caps it at 220px only from a 627px-tall viewport up.
- Rendered at 375×812, 768×1024, 1280×800 and 1280×1000.

### Text styles

| Style | Selector | Family | Weight | Size | Line-height | Letter-spacing | Transform | Where |
|---|---|---|---|---|---|---|---|---|
| Hero title | `.home-title` | sans | 500 | `--ts` (above) | .86 | −.065em | none | Homepage "Usual Suspects" |
| Tagline | `.home-tag` | sans | 400 | 24px | 36px | −.01em | none | Under the title |
| Big search | `.sb-big .sf` | sans | 500 | 72px (all widths) | 1 | −.04em | none | Homepage search field |
| Profile name | `.hero-name` | sans | 600 | 40–96px (JS) | .92 | −.05em | none | Profile hero |
| **Heading / Section** (token `heading-section`) | `.sec-h` | sans (Inter Tight) | 600 | 22px | 1.2 | −.02em | none (sentence case) | "Top collaborators", "Career timeline". CSS: `--heading-section: 600 22px/1.2 var(--sans)` and `--heading-section-tracking: -.02em` in `:root`; matches Figma "Heading / Section". Colour `--text`. |
| Section heading | `.topc-head h2` | sans | 600 | 40px | 1.35 (inherited) | −.04em | none | "Top connections" |
| Sentence filter | `.topc-sentence` | sans | 500 | clamp (above) | 1.6 | −.02em | none | Filter sentence; tokens inherit it |
| Menu row | `.tok-opt` | sans | 400 | 14px | 1 (row is 36px tall) | 0 | none | Custom dropdown |
| Pair cell | `.pair` (`.feat-pair`, `.tc-pair`) | sans | 500 | 22px; 20px at ≤1000px; 18px at ≤640px | 1.15 | −.025em | none | Featured and Top connections: "A ×" over "B" |
| Drawer name | `.dr-name` | sans | 600 | 30px | 1.05 | −.035em | none | Profile drawer person |
| Pair drawer name | `.dr-pname` | sans | 600 | 24px | 1.05 | −.03em | none | Pair mode |
| Drawer row title | `.dr-title` | sans | 600 | 21px | 1.1 | −.025em | none | Project rows |
| Timeline title | `.tt` | sans | 600 | 19px | 1.12 | −.025em | none | Film and TV column titles |
| Tile name | `.cct-name` | sans | 500 | 19px | 1.15 | −.02em | none | Closest collaborators |
| Wordmark | `.logo` | sans | 600 | 22px | 1.35 | −.03em | none | Profile header |
| Error title | `.et` | sans | 600 | 22px | 1.35 | −.02em | none | Error screen |
| Drawer footer | `.dr-foot` | sans | 500 | 16px | 1.35 | 0 | none | "View X's profile" |
| Lane name | `.nmx` | sans | 400 | 14px | 1.2 | 0 | none | Person rows |
| Search result | `.si` | sans | 400 (name 500) | 14px | 1.3 | 0 | none | Search results list |
| Drawer header cell | `.dr-cell` | sans | **300** (not loaded) | 22px; ‹ › 26px | 1 | 0 | none | ×, ‹, › |
| Label | `.lab` | League Gothic | 400 | 16px | 1.1 | .09em | uppercase | Lane headings, stat and role labels, key chips, section labels |
| Pair count | `.tc-n` | mono | 400 | 28px; 22px at ≤640px | 1 | −.04em | tabular-nums | Featured and the table |
| Hero fact value | `.hs dd` | mono | 400 | 18px | 1.3 | 0 | none | Age, Projects, and so on |
| Nav | `.hnav` | mono | 400 | 12px | 1 | .12em | uppercase | "Top connections ↓" |
| Nav search | `.sb-nav .sf` | mono | 400 | 12px | 1.3 | .08em | uppercase | Profile header search |
| Rank, years | `.tc-rank`, `.tc-yrs` | mono | 400 | 12px | 1 | 0 | none (rank: tabular-nums, plain "1", header "#") | Table |
| Year row | `.yr` | mono | 400 | 12px | 16px | 0 | tabular-nums | Timeline |
| Breadcrumb | `.crumbs` | mono | 400 | 11px | 1.4 | .12em | uppercase | Profile breadcrumb |
| Try chips | `.quick` | mono | 400 | 11px | 1 | .1em | uppercase | Homepage "Try" |
| Drawer counter | `.dr-count` | mono | 400 | 11px | 1 | .08em | tabular-nums | "3 / 55" |
| Range label | `.tlr` | mono | 400 | 11px | 1 | .08em | none | Timeline year range |
| Studio chip | `.co` | mono | 400 | 11px | 1.2 | .08em | uppercase | Produced by |
| Loading, error | `.load`, `.em`, `.sn` | mono | 400 | 11px | 1.4 | .08em / 0 / .04em | uppercase / none / none | Status messages |
| Drawer captions | `.dr-sum`, `.dr-rank`, `.dr-cap`, `.dr-err` | mono | 400 | 10.5px | 1.4–1.5 | .06–.08em | uppercase | Drawer summary, scope and rank lines |
| Sub lines | `.rl`, `.psub`, `.dr-line` | mono | 400 | 10.5px | 1.2–1.5 | .02em | none | "as Character", credit lines |
| Status line | `.status` | mono | 400 | 10.5px | 1.4 | .04em | none | Under the timeline |
| Eyebrow | `.feat-h`, `.feat-cols`, `.topc-cols`, `.topc-empty` | mono | 400 | 10px | 1.4 | .14em | uppercase | "Featured connections", column heads |
| Roles | `.tc-roles` | mono | 400 | 10px | 1.4 | .12em | uppercase | Table roles column |
| Tile sub line | `.cct-sub` | mono | 400 | 10px | 1.4 | .06em | none | "3 · 2008–2012" |
| Footer | `.ft` | mono | 400 | 10px | 1.6 | .08em | uppercase | TMDB attribution |
| Source note | `.topc-src` | mono | 400 | 10px | 1.6 | .06em | none | Under the table |
| Collection tag | `.dr-coll` | mono | 400 | 10px | 1.4 | .08em | uppercase | "Part of … collection" |
| Count badge | `.pip` | mono | 500 | 10px | 18px | 0 | tabular-nums | Ring badge |
| Show more (lane) | `.more` | mono | 400 | 10px | 1.4 | .06em | uppercase | "Show more" in the Co-stars label |
| Overview labels | `.oy`, `.ovr`, `.ovt` | mono | 400 | 10px | 1–1.2 | 0 / .04em / .12em | none / none / uppercase | Overview years, range, "Together" |
| Tooltip | `.kc.tip::after` | mono | 400 | 10px | 1.2 | .08em | none | "At least one type stays on" |
| Upcoming tag | `.upc-tag` | mono | 400 | 9.5px | 1.2 | .12em | uppercase | Unreleased works |

---

## 3. Spacing and layout

### Grid and page

| Token | Value |
|---|---|
| Base unit | `--unit: 220px`; `--lab: var(--unit)`. In JS: `COL_W = 220`, `LAB_W = 220` (grid.js). |
| Profile hero columns | `220 | 440 | 1fr`, a fixed 400px tall |
| Timeline grid | `220px repeat(N, 220px)` (set in JS) |
| Homepage vertical rhythm | `--row: 12px`. The title block's height and the tagline offset round up to whole rows. |
| Page padding | `.page { padding: 0 48px }` at every width (no breakpoint changes it) |
| Frame | `max-width: 1680px`, centered, with 1px `--line` sides |
| Content gutter inside the frame | **32px** in most bands. **22px** in the drawer, the Closest collaborators header and sub-header, and the drawer header label. **20px** for the table at ≤640px. **14px** inside timeline cells and collaborator tiles. |
| Gap between panels | `.pgap` 49px, no lines (the lower panel adds its own 1px top rule, making 50px) |

### Heights

| Item | Value |
|---|---|
| Homepage header | 72px plus a 1px rule (logo cell padding 20 + icon 32 + 20) |
| Profile header | 74px plus a 1px rule (padding 21 + 32 + 21; the code comment says "75px" including the rule) |
| Drawer header | `--dr-head`. The CSS default is 75px; JS sets it to the nav's bottom edge. |
| Drawer header cells | Square: `--dr-head − 1px` on each side |
| Featured and Closest collaborators header | 50px |
| Closest collaborators sub-header | 40px |
| Collaborator tile row | 155px |
| Hero name area | 244px; facts grid 156px (244 + 156 = 400) |
| Pair row (table and Featured) | min 88px, padding 20px (vertical), plus a 1px rule. The table body is reserved at `10 × 89px`. |
| Show more row | min 72px plus a 1px rule |
| Column-head row | padding 12px top and bottom |
| Featured row | `minmax(0,1fr) auto` (pair cell, count), 16px gap |
| Pair headshots | 40px (32px at ≤390px), the second overlapping the first by 25%, 2px `--bg` ring; 12px to the names |
| Drawer footer | 64px |
| Menu row | 36px |
| Sentence token | min 44px (tap target, from padding `7px 0 5px`) |
| Status line | min 38px |

### Section spacing

- **Title cell:** `.home-head` padding 36px 32px.
- **Search cell:** padding 48px 0.
- **Filter band and table header:** padding 20px 32px.
- **Try chips:** 24px above, 10px gap.
- **Hero facts:** padding 14px 32px 0.
- **Drawer person block:** 24px 22px.
- **Drawer rows:** 18px 22px with an 18px gap.

### Table columns

| Width | Columns |
|---|---|
| > 1000px | `80px minmax(260px,1fr) 130px 190px 150px`: # / pair / projects / roles / years |
| ≤ 1000px | `56px minmax(0,1fr) 80px 120px 100px` |
| ≤ 640px | `20px minmax(0,1fr) auto`, 16px gaps; the roles and years columns are hidden |

The homepage search and Featured row is `minmax(0,1.25fr) minmax(400px,1fr)`, and one column at ≤1100px.

### Breakpoints and media queries

| Query | What changes |
|---|---|
| `(max-width: 1000px)` | Featured stacks under the search. Its left border becomes a top border. The table columns tighten. `.tc-pair` becomes 20px, and `.tc-roles` gets 12px right padding. |
| `(max-width: 640px)` | Table, filter, Show more, source and empty states use 20px side padding. The table becomes 3 columns. `.tc-pair` becomes 18px and `.tc-n` 22px, right-aligned. |
| `(hover: hover) and (pointer: fine)` | The custom menu trigger replaces the native select (also the `FINE` constant in menu.js) |
| `(hover: hover)` | Enables hover styles on the count buttons |
| `(prefers-reduced-motion: reduce)` | Turns off the link and count underline transitions, the menu fade and caret turn, the row crossfade, the drawer slide and the drawer crossfade |

Thresholds in JS:

- **Homepage title:** fits one line only at 72px or more, otherwise it stacks (`TITLE_MIN_ONE_LINE`).
- **Drawer anchor:** it moves to the next grid line when less than 320px of width would be left.

There is no breakpoint for the profile page: narrow screens scroll it horizontally.

---

## 4. Shapes

- **Border width:**
  - Dividers are 1px solid `--line` everywhere.
  - 2px: token underlines, the film or TV bar above a timeline title (`.hdb`), and the selected-row bar in the menu.
  - 3px: the poster type bar in drawer rows.
- **Corners:** square everywhere (`border-radius: 0` is explicit on controls). Round shapes:
  - Headshots `.av` and search avatars `.sa` (50%).
  - The count badge `.pip`: `border-radius: 9px` on an 18px height, so a pill.
- **Headshot sizes:**
  - 44px: lanes, tiles, the empty-slot ghost.
  - 64px: drawer, both modes.
  - 34px: search results.
  - Initials are `round(size × .3)` px when a size is passed, otherwise 13px. In pair mode they are 18px.
- **Collaborator ring:** `box-shadow: 0 0 0 2px var(--bg), 0 0 0 3.5px var(--film)`. That is a 2px gap and a **1.5px** stroke, 5.5px total outside the headshot.
- **Count badge:** min 18 × 18px, 4px side padding, placed −8px right and −6px bottom.
- **Dashed treatments** (1px `--line-strong`):
  - Empty slot circle.
  - Upcoming poster outline, offset 2px.
  - Upcoming tag.
- **Full-bleed band rule:** `.band::after`, a 1px line from −100vw to +100vw, clipped at the frame.
- **Overview crop marks:** four corners with 8px arms, 1px `--text`, no fill.
- **Focus outlines:**

  | Where | Outline |
  |---|---|
  | Global `:focus-visible` | 1px solid `--text`, offset 2px |
  | Count buttons `.pc` | 2px solid `--film`, offset 2px (Featured −3px, inside the row) |
  | Sentence tokens (select and button) | 2px solid `--film`, offset 3px |
  | Nav search `.sf:focus-within` | No outline; the underline turns `--text` |
  | Big search | No outline; the underline turns `--film` |
  | Other `.sf` | 1px `--text`, offset 4px |
  | Links `.mc-link` | No outline; the drawn underline and purple text mark focus |
  | Pinned row and pressed tile | 1px `--film`, inset (−1px) |

---

## 5. Components

### Header and logo cell

- **Selectors:** `.hnav` (homepage), `.pnav` (profile), `.logo-cell`, `.logo-mark`, `.logo`, `.logo-word`.
- **Logo cell:** padding 20px 32px (21px top and bottom on profiles), a 32×32 icon, and a 1px `--line` right border the full header height.
- **Profile wordmark:** 32px left of the cell's rule. The nav search sits on the right with 32px right padding, min 260px wide.

### Nav link

- **Selectors:** `.hnav-link.mc-link`.
- **Placement:** right end of the header, 32px margin, 3px padding above and below.
- **States:** `--text` at rest; hover and focus use the `.mc-link` underline (below).

### Link (`.mc-link`, `.mc-row`)

- **Rest:** inherited color, no underline.
- **Hover and focus-visible:**
  - `--film` text.
  - A 1px underline drawn with a `linear-gradient` background. Its size animates from `0% 1px` to `100% 1px`; the anchor moves from 100% to 0%, so it grows from the left and retracts to the right.
- **Wrapped lines:** `box-decoration-break: clone`.

### Search

- **Big search (`.sb-big .sf`):**
  - 72px sans 500 text.
  - 1px `--text` underline with 14px below the text; the underline turns `--film` on focus.
  - 32px side padding; the placeholder is `--dim`.
- **Nav search (`.sb-nav .sf`):**
  - 12px mono uppercase.
  - 1px `--line-strong` underline that turns `--text` on focus.
  - Padding 6px 2px.
- **Results list (`.sl`):**
  - `--bg` with a 1px `--line` border, min 320px wide (360px in the nav), 8px below the field.
  - Rows `.si`: padding 10px 12px, a 34px avatar, a 12px gap, and hover `#16161a`.

### Chips

| Chip | Selectors | Shape | States |
|---|---|---|---|
| Try chip | `.qb` | Padding 7px 14px, 1px `--chip-off` border | Hover border `--film` |
| Key chip | `.kc`, `.ks` (10px square marker) | Padding 6px 14px, 8px gap | Pressed: border and filled marker in the type color, text `--text`. Off: `--chip-off` border, outlined marker. Disabled: `--dim`, not-allowed cursor. Tooltip `.kc.tip::after`. |
| Order toggle | `.seg button` | Padding 6px 14px, shared −1px border | Pressed: `--film` border and `rgba(143,136,234,.12)` fill. Hover on the unpressed segment: `--text`. |
| Studio chip | `.co`, `.con` | Padding 5px 9px, 1px `--line-strong` | Count in `--film` |

### Filter sentence tokens and custom menu

- **Selectors:** `.topc-filter`, `.topc-sentence`, `.topc-era`, `.topc-conn`, `.tok`, `.tok select`, `.tok-btn`, `.tok-val`, `.tok-caret`, `.tok-measure`, `.tok-menu`, `.tok-opt`.
- **Token:**
  - Text `--text`, a 2px `--film` underline, padding `7px .65em 5px 0` (select) or `7px 0 5px` (button), min height 44px.
  - Caret ▾ at `.55em`, `--muted`, with a `.3em` gap on the button.
  - Hover: underline `#b9b4f4`. Open: underline `--film`, caret rotated 180°.
- **Menu:**
  - Background `#111114`, 1px `--line` border, square, no shadow.
  - Width `max-content`: at least the trigger's width (set in JS), at most 320px. Max height 70vh, scrolls.
  - Sits under the trigger with no gap, opening upward (`.up`) when there is no room below. `z-index: 50`.
- **Menu rows:**
  - 36px tall, padding 0 14px, `--muted`.
  - Active: `#17171b` with `--text`.
  - Selected: `--text` and a 2px `--film` left bar (`::before`).
  - Disabled: `--dim` at 50% opacity.

### Purple count button

- **Selectors:** `.pc`, `.pc-cap`, `.tc-pc`, `.tc-n` (Featured and the table use the same button).
- **Button:** an unstyled button. The number carries `.pc-cap`, which gives it the link underline.
- **Both lists:** right-aligned, min 44 × 44px, padding 0 6px, margin-right −6px, so the ring fits the number.
- **States:**
  - Hover only under `(hover: hover)`.
  - Focus-visible: 2px `--film` ring plus the underline.
  - Disabled: default cursor.

### Ruled row

| Row | Selectors | Spec |
|---|---|---|
| Table row | `.topc-row`, `.topc-cols`, `.tc-*` | Min 88px, padding 20px 32px (20px at ≤640px), 1px bottom rule, `align-items: center` |
| Featured row | `.feat-row`, `.feat-cols` | Same as the table row without the rank; a PAIR / PROJECTS head row; the last row has no rule |
| Drawer project row | `.dr-row` | Padding 18px 22px, 64×96 poster with a 3px type bar, bottom rule |
| Search result | `.si` | See Search |

### Headshot with ring

- **Selectors:** `.av`, `.av img`, `.av.rep`, `.pip`, `.av.ghost`, `.sa`.
- **Image:** `object-fit: cover`, absolutely positioned and filling the circle.
- **Fallback:** initials on `--face-bg` in `--face-fg`, weight 500.

### Film and TV tags

| Element | Selectors | Spec |
|---|---|---|
| Timeline column head | `.hdb` | 2px top border, `--film` or `--tv` (`.hd.tvc`) |
| Drawer caption | `.dr-cap` | 10.5px mono uppercase in `var(--type)`, e.g. "Film · 2017" |
| Overview squares | `.ob.film`, `.ob.tv`, `.ob.acc` | 16px tall, 40% opacity outside the visible range |
| Upcoming | `.po.upc`, `.upc-tag` | Dashed, see Shapes |

### Drawer

- **Selectors:** `.drawer`, `.dr-head`, `.dr-tools`, `.dr-cell`, `.dr-prev`, `.dr-next`, `.dr-count`, `.dr-body`, `.dr-who`, `.dr-name`, `.dr-sum`, `.dr-rank`, `.dr-row`, `.dr-foot`, `.dr-arr`.
- **Pair mode:** `.dr-pairbox`, `.dr-pair` (grid `1fr auto 1fr`, 14px gap), `.dr-pp`, `.dr-pname`, `.dr-px` (purple × at 26px), `.dr-scope`.
- **Loading and errors:** skeletons `.dr-skel` and `.dr-sk-*`; error and retry `.dr-err`, `.dr-retry`.
- **Frame:**
  - Fixed from top 0 to bottom 0, `z-index: 25`, `--bg`, 1px `--line` left border.
  - Left edge (JS): the Featured divider, or the 880, 660 or 220 line inside the frame. Right edge: the frame.
- **Header:** height `--dr-head`, then square cells with 1px left borders.
- **Footer:** 64px, 16px sans 500, arrow 20px `--film`, hover `#131317`.

### Timeline

- **Selectors:** `.tlh`, `.key`, `.kcs`, `.ord`, `.seg`, `.ovb`, `.ovl`, `.ovc`, `.ov`, `.ovi`, `.ob`, `.oy`, `.ovr`, `.vp`, `.wr`, `.sc`, `.gr`, `.lb`, `.c`, `.rule`, `.yrow`, `.yr`, `.hd`, `.po`, `.tt`, `.rl`, `.pp`, `.pt`, `.nmx`, `.psub`, `.more`.
- **Label column:** sticky, `--bg`, padding 22px 12px 18px 32px.
- **Cells:** padding 18px 14px, 12px gap, right border only. Each row draws only its top border.
- **Posters:** 116×174px (JS), `object-fit: cover` with an 8px overscan (`calc(100% + 16px)`, margin −8px).
- **Person rows:** padding 8px with margin 0 −8px, 10px gap. Pinned: `--pin-bg` and a 1px inset `--film` outline.
- **Overview:**
  - Squares 16px, 2px column gap, 8px row gap.
  - Range label 22px above.
  - Crop frame: top 18px, 24px tall.

### Show more button

- **Table:** `.topc-more` holds `.kc.topc-more-b`, the key-chip style with `--type: var(--film)` and `--text` text, centered in a 72px row.
- **Timeline:** `.more`, plain 10px mono uppercase `--text` text with no border.

### Footer

- **Selectors:** `.ft`, `.ft-logo`.
- **Layout:** padding 20px 32px, 20px gap, wraps; 10px mono uppercase in `--dim`.
- **Contents:** the TMDB logo (12px tall, `width=92 height=12` attributes) linking to themoviedb.org, then "This product uses the TMDB API but is not endorsed or certified by TMDB."

### Other

| Component | Selectors | Spec |
|---|---|---|
| Closest collaborator tiles | `.cc`, `.cc-h`, `.cc-sub`, `.cc-tiles`, `.cct` | Padding 0 14px, 12px gap. Hover `#131317`. Pressed: `--pin-bg` and an inset 1px `--film` outline. |
| Hero facts | `.hero-stats`, `.hs` | 2×2 grid, ruled |
| Loading bar | `.lbar`, `.lfill` | 1px `--line` track, `--film` fill |

---

## 6. Motion

| What | Property | Duration | Easing | Notes |
|---|---|---|---|---|
| Link underline (`.mc-link`, nav link, names) | `background-size` | 280ms | `cubic-bezier(0.2, 0.7, 0.2, 1)` | Grows from the left, retracts to the right |
| Link color | `color` | 160ms | `ease` | |
| Count underline (`.pc-cap`) | `background-size` and `color` | 280ms and 160ms | Same as links | |
| Menu open and close (`.tok-menu`) | `opacity`, `transform` (translateY ∓4px → 0) | 120ms | `ease` | JS removes the menu 120ms after closing |
| Menu caret | `transform` (rotate 180°) | 150ms | `ease` | |
| Table rows after a filter change (`.topc-rows.swap`) | `@keyframes dr-swap` (opacity 0 → 1) | 150ms | `ease-out` | |
| Drawer open | `transform` (translateX 100% → 0) | 320ms | `cubic-bezier(.2, .7, .2, 1)` | |
| Drawer close | `transform` | 240ms | `ease-in` | |
| Drawer content swap | `dr-swap` | 150ms | `ease-out` | |
| Overview squares | `opacity` | .15s | `ease` (default) | |
| Loading bar | `width` | .2s | `ease` (default) | |

All of these are off under `prefers-reduced-motion: reduce`, except the overview squares and the loading bar.

The "Top connections ↓" link scrolls with `scrollIntoView({ behavior: 'smooth' })` (main.js). There are no other scroll animations, and no `@keyframes` besides `dr-swap`.

---

## 7. Icons and images

### Logo mark

- **favicon.svg:** `viewBox 0 0 16 16`, `shape-rendering: crispEdges`. Cells are 4 units with 1-unit gaps and a 1-unit margin.
  - Corners: `#8f88ea`.
  - Center: `#F0A35E`.
  - Edge cells: `#8a8a94` at `fill-opacity .4` on a transparent background.
  - It is shown at 32×32 in the header, as `/favicon.svg`.
- **PNG icons** (measured from the pixels): 15% margin, 20% cells, 5% gaps, on a `#0b0b0d` tile with `#2d2d35` ghost cells.
  - **apple-touch-icon.png:** 180×180, margin 27, cell 36, gap 9. Pixel-exact.
  - **icon-192.png:** 192×192, about 28.8 / 38.4 / 9.6, with 1px anti-aliased edges.
  - **icon-512.png:** 512×512, about 76.8 / 102.4 / 25.6, with 1px anti-aliased edges.
- **favicon-32.png:** 32×32, transparent, margin 2, cell 8, gap 2.
  - It is **not linked** in `index.html`.
- **favicon.ico:** 16, 32 and 48px.

`index.html` links `favicon.ico` (sizes any), `favicon.svg`, `apple-touch-icon.png` and `site.webmanifest`. The manifest lists icon-192 and icon-512, with theme and background `#0b0b0d`.

### Headshots

- **Source:** TMDB `w185` for every headshot, `w92` in search results, and `h632` for the hero portrait.
- **Crop:** `object-fit: cover`, round, centered (no `object-position` is set).
- **Hero portrait:** fills the 220×400 panel, cover.

### Posters

- **Source:** TMDB `w185`.
- **Sizes:** 116×174 on the timeline, 64×96 in the drawer (2:3).
- **Crop:** cover, with an 8px overscan.
- **Fallback:** initials on `--face-bg`.

### TMDB attribution

- **Logo:** `public/tmdb-logo.svg` (TMDB's official short logo, viewBox 273.42×35.52), shown 12px tall and linked to https://www.themoviedb.org/.
- **Text:** "This product uses the TMDB API but is not endorsed or certified by TMDB."

---

## Inconsistencies found

1. **Hover and fill grays are hard-coded and nearly identical, with no variables:**
   - `#131317` (tiles, drawer cells, footer)
   - `#16161a` (search results)
   - `#17171b` (menu row)
   - `#17171c` (skeleton)
   - `#111114` (menu background)
   - `#1d1d23`, `#23232a` (skeletons)

   That is seven near-black tones for about three roles.
2. **`--menu-bg` is used but never defined.** The menu always falls back to `#111114`.
3. **Purple tints repeat the RGB of `--film`.** `rgba(143,136,234,.08)` (`--pin-bg`) and `rgba(143,136,234,.12)` (the Order segment) are both written out instead of derived from `--film`. The segment's .12 has no variable at all.
4. **The token hover color `#b9b4f4`** is a lighter purple with no variable, used in two rules.
5. **Weight 300 is used but not loaded:** `.dr-cell` (×, ‹, ›) asks for Inter Tight 300, but `index.html` loads 400/500/600, so the browser falls back. League Gothic's fallback "Oswald" is also never loaded.
6. **Small mono sizes:** five of them (9.5, 10, 10.5, 11, 12px), with letter-spacing at .02, .04, .06, .08, .1, .12 and .14em. The uppercase eyebrows alone use .06, .08, .12 and .14em.
7. **Side padding:** 32px in most bands, but 22px in the drawer and the Closest collaborators headers, and 14px in cells and tiles.
8. **Header heights differ:** homepage 72 + 1px rule, profile 74 + 1px rule. The drawer header's CSS default (75px) is overwritten at runtime.
9. **Focus styles:** five different treatments. 1px `--text` with offset 2 (global), 2px `--film` with offset 2, 3 or −3 (counts and tokens), 1px with offset 4 (`.sf`), underline-only (links and search).
10. **The ring stroke is 1.5px** (3.5 − 2), not a whole pixel, unlike the "every line is 1px" rule.
11. **Stale or dead CSS:**
    - The `.topc-filter` comment refers to old "ERA, PAIRING" eyebrows.
    - An orphan comment remains, "square outlined profile links: 'Name →'".
    - `.tok-opt` uses `var(--sans, 'Inter Tight', sans-serif)`, a redundant fallback.
12. **`favicon-32.png` is in `public/` but not linked anywhere.**
13. **Table row height:** the table reserves `10 × 89px` but rows are `min-height: 88px`, so a row with a wrapping pair name is taller and the reservation can be short.
