# Usual Suspects

Follow the people who keep making movies together. Usual Suspects shows one person's career film by film: a contact-sheet timeline of their work, with lanes for co-stars, directors, writers, camera, music and producing studio. The key above the timeline filters Film and TV. Click a repeat collaborator to see your shared projects in a side drawer; click anyone else to open their page (browser back returns to the previous one).

## Run it
```
cp .env.example .env     # paste your TMDB read token (starts "eyJ") after VITE_TMDB_TOKEN=
npm install
npm run dev
```
No token = demo mode (sample data for Robert Pattinson and Elizabeth Debicki).

Other scripts: `npm run build`, `npm test`.

## Deploy to Vercel (Hobby plan)
In production the browser never sees a TMDB token. It calls `/api/tmdb/...`, and a Vercel Function (`api/tmdb.js`) adds the token server-side. `vercel.json` only holds the rewrite that routes `/api/tmdb/<path>` to that function. The Vite build itself is auto-detected.

1. Push the repo to GitHub. Only committed files are deployed, and `.env` is gitignored.
2. On vercel.com: **Add New… → Project**, then import the repo. Leave the detected settings: framework **Vite**, build `npm run build`, output `dist`.
3. Under **Settings → Environment Variables**, for Production and Preview:
   - `TMDB_TOKEN`: your TMDB **API Read Access Token** (the long one starting `eyJ`). It is server-side only.
   - `VITE_TMDB_BASE` = `/api/tmdb`
   - **Do not** set `VITE_TMDB_TOKEN` on Vercel. Anything prefixed `VITE_` is baked into the public JavaScript.
4. Deploy, or redeploy after changing env vars, since `VITE_` values are read at build time. Then check:
   - `https://<your-app>.vercel.app/api/tmdb/person/2440` returns JSON for Bill Nighy.
   - `https://<your-app>.vercel.app/api/tmdb/account/1` returns 404.
   - The page shows no yellow demo banner.

To deploy from your machine instead: `npx vercel` (preview) or `npx vercel --prod`. The CLI uploads every file not listed in `.vercelignore` (it doesn't read `.gitignore`), and `.vercelignore` excludes `.env`.

The proxy only forwards GET requests for `person/`, `movie/`, `tv/`, `search/person`, `search/company`, `credit/` and `collection/`; anything else is a 404. Successful responses are cached at Vercel's edge for a day (`s-maxage=86400, stale-while-revalidate`), which keeps TMDB traffic and function invocations low. The Hobby plan is for personal, non-commercial use.

## Notes
- Tune filtering in `src/config.js` (`RULES`): min votes, min TV episodes, co-stars shown, max works.
- Local dev (`npm run dev`) calls TMDB directly with `VITE_TMDB_TOKEN` from `.env`, which ships that token to your own browser only. Deployed builds use the proxy above instead.
- TMDB requires attribution (text is in the footer). TODO: add their official logo per their guidelines.
- Layout code: `src/grid.js`. Data shaping: `src/model.js`. API + cache: `src/tmdb.js`, `src/data.js`.
- Demo data is hand-entered from memory.
- The "Assemble the crew" game: `#/play/daily` (today's puzzle), `#/play/freeplay` (pick an anchor; a game is `#/play/freeplay?a=<id>&l=<level>`), `#/play/challenge?…` (challenge links). Old `#/crew…` links redirect there for good. In dev, `?date=YYYY-MM-DD` or `?anchor=<TMDB person id>` before the `#` (e.g. `/?date=2027-01-02#/play/daily`) plays another day or any anchor.
- Mobile (768px and narrower): one media block at the end of `src/styles.css` plus `src/sheet.js`. Full-bleed rules, a stacked profile hero, a vertical timeline grouped by decade (lean entries with Show more, a slim sticky overview scrubber), the Film/TV and Order controls inline, and the drawers as bottom sheets over a blurred page.

## Refreshing the homepage connections

The homepage's "Featured connections" counts and "Top connections" table (every era x pairing) come from `src/topConnections.json`, which is generated, not live. The counting rule lives in `src/pairings.js`, which the script, the homepage and the profile pages all use. Rebuild it by hand when you want fresh numbers:

```sh
node scripts/build-top-connections.mjs
```

- It needs a TMDB token: `TMDB_TOKEN` in the environment, or `VITE_TMDB_TOKEN` in `.env`. The token is never printed.
- It takes about a minute and about 9,000 calls (more if TMDB rate-limits). It prints the call count and runtime, the Featured counts, the number of qualifying pairs per era x pairing (warning below 20), and the all-time top 10 of each pairing. There is no popularity floor: the table ranks most projects together, and a pair needs one of its two people on the seed list.
- A decade needs at least 8 any-two-people pairs to get a button on the homepage, and every era x pairing should have 20+ pairs (the table shows up to 20). If one comes up short, add names from that era and role to the seed list and re-run.
- Edit the seed names at the top of the script, the Featured pool (`FEATURED_POOL`, rotated daily by `src/rotation.js`) and quick picks in `src/featured.js`. Every pool pair is stored in the JSON; `npm test` fails if one is missing. Commit the regenerated JSON.

## Design system: Link

Every person name that goes somewhere (a profile, or the shared-projects drawer) uses one link style, defined in `src/styles/links.css`:

- `.mc-link`: at rest it is the current text colour with no underline. On hover and keyboard focus the text turns `--film` (#8f88ea) and a 1px underline in the same colour draws in from the left. When the pointer leaves, it retracts out to the right.
- The underline is a `background-image` gradient, not `text-decoration`, so it can animate directionally. It never shifts layout, and it follows wrapped lines (`box-decoration-break: clone`).
- Put `.mc-link` on an inline element. Inside block or flex containers, wrap the text in a span.
- `.mc-row` is a larger click target, such as a person row, a collaborator tile or the drawer footer. Its `.mc-link` children take the hover state when the row is hovered or focused.
- With `prefers-reduced-motion`, the state changes instantly.

