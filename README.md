# Arcade

A small household puzzle PWA: one daily puzzle per game (same for everyone, day = America/Toronto),
unlimited random puzzles (`/play/sudoku?seed=48213&v=hard`), per-profile saves that sync to the server,
a household board with streaks, and full offline play. Svelte 5 + Vite client, Bun + Hono + SQLite server.
No accounts, analytics, ads or third-party origins. Profiles are names without passwords: run it on a trusted network.

Licence: code MIT; data files as listed in NOTICE (the Five answer list and the crossword word list are derived from FrequencyWords and are CC BY-SA 4.0).

## Run
`npm ci`, then `npm run build` and `ARCADE_DB=./data/arcade.sqlite npm start` (serves `dist/` on :8080).
`npm run dev` (Vite, proxies `/api` to `PORT`, default 8080) next to `npm run dev:server`.
Env: `PORT`, `ARCADE_DB` (default `/data/arcade.sqlite`), `ARCADE_DIST`, `ARCADE_BACKUP_DIR`.

## Test
`npm run verify` = `check` (tsc games/server/e2e + svelte-check), `test` (vitest), `test:server` (bun test),
`build`, `budgets` (initial JS <= 150 KB gz, each game its own lazy chunk, precache <= 3 MB), `test:e2e`
(Playwright against the real server on `PORT`, default 4300, temp DB; first run: `npx playwright install chromium`).
Layouts must hold in wider text than the Windows fonts they were fitted in: `ARCADE_E2E_FONT=Verdana PORT=4333 npm run test:e2e` forces that family in every page (e2e/fixtures.ts); CI's Linux fonts are about as wide, so run the suite both ways before pushing layout work.
The shell specs drive `demo`, a hidden fixture game nobody owns (`/play/demo`), never a real game. `/kit` is an unlinked gallery of the shared components (Keyboard, NumPad, Board, Tile) at phone size.

## The card games
Klondike (Draw 1 and Draw 3) and Spider (1, 2 and 4 suits) are played on one shared card table (`web/src/lib/cards`: `CardTable.svelte`, `geometry.ts`; each game keeps only its layout and rules). Every deal on offer can be won (Klondike's list and Spider's `winnable.json` come from the solvers).
- **Moving.** Drag a card, or the run on top of it, to where it goes; a card lifts as soon as the finger moves and the legal landing spot is outlined. A tap sends a card (or run) to its best spot, and tapping it again sends it to the next one. A thumb that slips a few pixels is still a tap. Tap the stock to draw (Klondike; tap the empty stock to turn the waste over) or to deal a row (Spider). Undo, Hint and Restart (it asks first, and replays the same deal) are under the table, or in a rail beside it on a phone turned on its side. Klondike's Auto-finish appears once every card is face up and the solver says the rest is a formality. Keys: D draws or deals, U or Ctrl+Z undoes, H hints; Klondike also has Space, 1 to 7 (with Shift, the whole run), W and F; Spider has the arrows, Enter and S, and Shift-click or right-click selects a run.
- **Where.** The table uses the whole window on a computer (pointer cursor on a card that can move, no text selection) and fills the screen when a phone is turned on its side, with the felt running under the notch and the cards and buttons inside the safe area. Screen readers hear a pile as its top card and its control (the stock button), not card by card.
- **Settings.** Settings, Appearance: card sounds (soft ticks and chimes; the sound starts with the first tap) and the four-colour deck (clubs green, diamonds blue), which makes 2 and 4 suits easier to tell apart. Reduced motion skips every glide and the win show; the red outline of a refused move stays.
- **Saves.** Spider's saves of genVersion 1 (cards as bare values) are migrated on open to the identity cards of genVersion 2 (`migrate` in `games/spider/index.ts`); a finished one stays finished. A migrated row is written back at the first move, or at once when it is finished. `e2e/spider-migrate.spec.ts` drives it through the real shell.
- **Specs.** `e2e/klondike.spec.ts`, `spider.spec.ts` (the solver's line through the UI), `cards-touch|landscape|desktop.spec.ts` (the engine on a phone, on its side with notch insets, in a desktop window), `shell-table.spec.ts` (the shell around a table). The Spider specs are slow (about six minutes): run one with `PORT=4301 npx playwright test spider -g "<title>"`.

## The two endless games
Kindlewood (a card run of eight nights) and Coaster Cove (a 3D theme park, `three`) are `kind: 'sandbox'`: one save per profile, no daily, no random and no streak. They keep their own full-screen look and set `layout: 'table'`, so they also play with the phone on its side.
- **Kindlewood** keeps its pictures, font and music in `web/public/kindlewood` (precached). The music is fetched whole and played from a blob, because Safari wants byte ranges and the offline cache can't answer them; that is what `media-src blob:` in the server's CSP is for.
- **Coaster Cove** needs WebGL 2 and says so if it is missing. The park runs only while it is on screen and saves every few seconds, when a panel changes something and when the page is hidden.

## Deploy
CI (`.github/workflows/build.yml`) pushes `ghcr.io/meshaelr/arcade:<YYYYMMDD>-<shortsha>` and `:<fullsha>`.
Run it as `docker run -p 8080:8080 -v arcade-data:/data <image>` behind a TLS proxy (the service worker needs HTTPS);
the public hostname is the proxy's business. Health: `GET /healthz`. Runs as uid 1000, idle RSS about 40 MB (VmRSS of the bun process, measured 2026-12-08).
First rollout: (1) a mounted volume is root-owned, so the pod needs `securityContext: {runAsUser: 1000, runAsGroup: 1000, fsGroup: 1000}`
(only `/data` is written; a read-only root filesystem works); (2) GitHub creates the ghcr package private: after the first CI push
set it to public (Package settings, Change visibility) or give the cluster an imagePullSecret.

## Backup and restore
The server writes a consistent copy with `VACUUM INTO` one minute after start and every 24 h to
`/data/backup/arcade-<weekday 0-6>.sqlite` (7 rolling files), so volume-level backups always hold a good copy.
On demand: `docker exec <ctr> bun /app/backup.js /data/manual.sqlite` (or `bun server/backup.ts out.sqlite`).
Restore: stop the server, copy a backup over `/data/arcade.sqlite`, delete `arcade.sqlite-wal` and `-shm`, start.
Devices re-sync from the server, so a lost phone loses nothing; and if the server is restored from an older copy, each device
re-registers its profile under the same id and re-sends its saves and unsent results.
Devices notice a restored server by the `x-arcade-latest` header on `GET /api/progress`: a cursor newer than it means the server went back in time.
Profiles can be renamed or removed from Who's playing (the three-dot button). Removing deletes that profile's saves, results and streaks
for everyone and is final; a restore from an older backup would bring a removed profile back.

## Licence notices
The image serves `/LICENSE.txt`, `/NOTICE.txt` and `/THIRD-PARTY-LICENSES.txt` (also linked from About), and carries `LICENSE` and `NOTICE` in `/app`.

## The look
Cosy and readable, in that order of giving way. Everything visual comes from tokens in `web/src/app.css` ("milk tea" light, "lamplit dusk" dark); a component never names its own text or ground colour.
- **Type.** Fredoka (`--font-display`) for titles, tiles, keys and numbers, Nunito (`--font`) for everything you read. Both are bundled (OFL, `NOTICE`), so every phone lays out alike.
- **Contrast.** `web/src/lib/contrast.test.ts` reads the tokens and fails under 4.5:1 for any text pair, in both themes and the colourblind palette. Add a pair there when you add a colour.
- **Pictures.** `GameIcon` (a character per game), `Cat` (Biscuit: happy, cheer, oops), `Nook` (the window on Home), `Icon` (line icons for controls). Never an emoji for a control: each device draws them differently.
- **App icon.** `npm run icons` redraws it. An iPhone keeps the old one until the app is removed from the Home Screen and added again.

## How to add a game
A game agent edits ONLY these files. Never edit `games/core/*`, `games/meta.ts`, `web/src/games/registry.ts`,
`web/src/lib`, `web/src/components`, `server/`. A card game sets `meta.layout: 'table'` and builds on `web/src/lib/cards` (see "The card games"). (A brand-new game also needs one line in `games/meta.ts` and in `registry.ts`.)
1. `games/<id>/meta.ts`: name, icon, `variants` (>= 1), `dailyVariant`, a one-sentence blurb, `howTo` (short lines, shown as a list in How to play) and `keys` (shown only with a mouse). List `variants` from gentlest to toughest, each with a `note`: with more than one, the challenge slider offers them for random puzzles (the daily stays at `dailyVariant` for everyone). Never delete a released variant, mark it `retired`; to change the daily's level, add the old one to `dailyWas` with the day it stops, always a coming midnight. Static, no imports beyond the type. Its character and colour are a drawing in `web/src/components/GameIcon.svelte` and a `--t-<id>` token in `web/src/app.css`; without them it gets the plain smiling tile and no tint.
2. `games/<id>/index.ts`: default-export a `GameLogic` (`games/core/types.ts`), spreading `...meta`.
   Pure TypeScript, no DOM: `generate(seed, variant)` must be deterministic (use `rng(seed)` from `games/core/prng.ts`; never
   `Math.random` or `Date`). Bump `genVersion` whenever output for an existing seed OR the shape of the state changes. State must be
   JSON-serializable and under about 50 KB (it is saved and synced on every move): undo = a short capped list of compact moves,
   never board snapshots. Optional hooks: `validate` (reject a state you cannot read; the shell then restarts the puzzle) and
   `merge` (sandbox games whose saves only grow: a set union keeps both devices' progress).
   Put data (word lists, JSON) in `games/<id>/`; it is bundled into that game's lazy chunk and precached.
3. `games/<id>/*.test.ts` (vitest). The generic contract test in `games/contract.test.ts` already covers every game.
4. `web/src/games/<id>/Game.svelte`: props `{ puzzle, state, update, ctx }` (`GameProps<P, S>`). Render the play surface and your own
   input at the bottom; call `update(nextState)` with a NEW object on every move; never touch storage, timers, network or routing.
   `ctx.done` means read-only. Use `Keyboard`, `NumPad`, `Board`, `Tile`, `Sheet`, `IconButton`, `haptic()`, `toast()`; colours
   `--ok/--near/--miss`; add class `play-surface` to grids (`touch-action: none`, no text selection); 44 px targets; 16 px inputs.
5. `e2e/<id>.spec.ts` (Playwright; see `e2e/helpers.ts`): play to completion; the shell handles saves, timer, results, board.
6. `NOTICE`: one line per data file (source, license, changes). Content must be original or openly licensed.
The shell does the rest: daily/random/seed/variant resolution, save + sync, timer (pauses when hidden or a sheet is open),
completion sheet, share, result outbox, board, streaks. Run `npm run verify` before committing.
