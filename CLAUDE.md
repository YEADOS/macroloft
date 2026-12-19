# MacroLoft

Self-hosted, single-user nutrition tracker (MyFitnessPal core) with an MCP server
so Claude can log food and pull insights. Runs as one Docker container on the home
server, accessed over Tailscale. Australian food data (AFCD + Open Food Facts).

## Status

Implemented and working: schema + migrations, AFCD + OFF imports, full REST API,
MCP server (24 tools at `/mcp`), React frontend (diary, foods/meals, insights,
weight, targets, settings), AI photo macro estimation, tests (`bun test`),
Docker. `docs/PLAN.md` holds the locked decisions; the other docs are the spec:

- `docs/ARCHITECTURE.md` — stack, container shape, Tailscale/HTTPS, MCP transport, repo layout
- `docs/DATA-MODEL.md` — SQLite schema (Drizzle)
- `docs/FOOD-DATA.md` — AFCD + OFF import pipeline and search ranking
- `docs/MCP-TOOLS.md` — the MCP tool surface
- `docs/AI-PHOTO.md` — pluggable-LLM photo→macros feature (provider adapters, config, prompt)
- `docs/UI-THEME.md` — the Spec Sheet design system (tokens, type, layout); the old
  Industrial Loft UI lives on the `backup/industrial-loft` branch / `ui-industrial-loft-v1` tag

## Stack (locked)

Bun · Hono · SQLite + Drizzle · React 19 + Vite + TypeScript · Tailwind v4 ·
`@modelcontextprotocol/sdk` (Streamable HTTP at `/mcp`) · Docker.

## Commands (once scaffolded)

```bash
bun install
bun run dev            # everything: API/MCP on :3001 + Vite on :5174, against
                       # data/macroloft.dev.db (seeded from the real db on first
                       # run) so it never collides with the container on :3000.
                       # Override with API_PORT / CLIENT_PORT / DB_PATH.
bun run dev:server     # API + MCP alone on :3000 (hot reload)
bun run dev:client     # Vite dev server alone on :5173, proxies /api + /mcp
bun run build          # build frontend to dist/
bun run db:generate    # drizzle-kit generate migrations from schema
bun run db:migrate     # apply migrations + ensure FTS
bun run import:afcd    # needs data/sources/afcd/nutrient-profiles.xlsx
bun run import:off     # needs duckdb CLI + data/sources/off/food.parquet
bun run scripts/refresh-foods.ts   # re-download OFF parquet + re-import
bun run backup         # VACUUM INTO data/backups/ (safe on the live db), keeps newest 14
bun test
docker compose -f docker/compose.yml up --build    # prod: ONLY from ~/macroloft on main
bun run staging:db     # (staging tree) copy the live db into its ./data
bun run staging:up     # (staging tree) build + run MacroLoft β on :3010
```

Staging ("MacroLoft β"): a git worktree at `~/macroloft-staging` on branch
`staging`, its own container (`docker/compose.staging.yml`, :3010) and its own
copy of the db, served to the phone at `https://<host>.<tailnet>.ts.net:8450`.
Work goes straight to `main` by default; staging is only for a big or uncertain
feature, when Nick asks for it. Staged work reaches prod by merging `staging`
into `main` and rebuilding from `~/macroloft`. Never build prod from the staging tree.

Keep this list truthful as scripts are added — update it in the same change.

Gotchas: the FTS virtual table + triggers live in `src/server/db/fts.ts`
(`ensureFts()`), not in Drizzle migrations — bump `FTS_VERSION` there when the
index shape changes and it rebuilds itself on next start. Chart series colors in
`styles.css`/`docs/UI-THEME.md` are validator-approved — don't tweak by eye.
Barcode scanning needs HTTPS — served at `https://<host>.<tailnet>.ts.net` via
`tailscale serve --bg http://localhost:3000` (already configured on the server;
it's tailscaled state, not repo config, so rebuilds don't touch it). The pre-1.98
form with an explicit `https /` mount point now hard-errors.

Saved meals are built *and edited* in one place: `MealBuilder.tsx`, reached from
the Foods page (tap a saved meal to edit it), the add sheet's "My meals" tab
(`+ new meal`, or ✎ per row), and a diary selection ("Select → meal" → tick
logged rows → Create meal, which seeds ingredients from the entries via
`itemFromEntry`; on desktop shift-click a row to start or extend a selection).
Passing a `meal` prop switches it to edit mode (PATCH + delete) — `getMeal`
returns each item's per-100g macros so the editor can re-scale lines locally. Its rows use the diary's own column grammar — the shared
`MacroTable.tsx` primitives (`MacroHeader`/`MacroCells`/`SlotTotals`) — so
per-ingredient and total macros read the same as a diary section. A logged meal
stays visible as a unit in the diary: entries are grouped by `meal_log_id` and
labelled with the `meal_name` snapshot, drawn as an indented block on an amber rule with a faint tint
(`.meal-group`), headed by its name, a small kcal total, and photo / delete keys;
the rows keep the section's columns and are still individually editable. `meal_log_id` is the general
"logged together" key, not a meals-only field — `logFood` takes it, so a photo
scan groups through the same `MealGroup` block (see below). Note "new food" (add sheet) is a
different thing: a custom food you type macros for, not
a combo of existing ones.

The Pepsi Max counter is a tally, not food: `pepsi_days` holds one row per day
with a can (`services/pepsi.ts`, `GET|POST /api/pepsi`), zero-energy so it never
touches diary nutrient math, and an emptied day deletes its row so "days with a
can" stays honest. `components/PepsiCounter.tsx` has both faces — `PepsiRail`
(today's cans) under the desktop nav links, `PepsiStrip` in the diary (the footer
row of the gauge panel, `bare`), one can image per can beside a
− / + stepper. Both count against the client-local date, like diary entries. The can PNG in `client/public/` is cut
out of an Open Food Facts product photo (CC BY-SA).

AI has one front door on the diary: the AI bar (`components/AiBar.tsx`, a
`Composer` in its one-row `bar` variant), pinned above the phone tab bar and
inline on wider screens. Text and dictation go to "Log my day" (below); its camera
and label keys are file inputs, so the camera opens from the key and the shots
ride into `AddSheet` via `initialFiles` (`start` = `photo` / `label`). The add sheet's own AI scan key opens
the AI tab (description + photo dropzone) rather than the camera — a photo is
never required. Quick macros has a "Fill with AI" box that runs the text
estimate and sums its items into P/C/F + label. Both AI description boxes are a
`components/Composer.tsx` chat-style composer: full-width field (grows to ~5
lines, then scrolls inside so a transcript can't shove the sheet), with the mic
and send (→ estimate / fill) keys on a row inside the box, and recording and
transcribing shown on that row so the box never changes shape. Keep buttons out
of `<label>`s: a label wrapping the mic made it the label's control, and WebKit
re-delivered taps (Stop → Cancel). The engine is `useDictate` in
`components/Dictate.tsx`: tap the mic to record (MediaRecorder — webm/opus
on Chrome, mp4/AAC on iOS), tap again to stop (it never stops on a pause; 3 min
safety cap, counted down in the key), then `POST /api/ai/transcribe` sends the clip
through the configured AI provider (`services/transcribe.ts`, an `input_audio`
part; the anthropic adapter refuses audio with a clear error) and the words are
appended to the field. Not the Web Speech API: iOS home-screen apps don't get it
and it end-points on the first pause. Every phase (mic prompt, recording,
transcribing) is cancelled by tapping the key again. A clip whose mic level never
rose above room noise is not sent — Gemini invents whole sentences for silence. AI surfaces use the `--ai` token / `.ai-box`, nothing else does.

"Log my day" is the diary's AI bar (`components/AiBar.tsx`, pinned above the
phone tab bar): one message → `POST /api/ai/parse-day` (`services/daylog.ts`)
→ `DayReview.tsx` → `POST /api/diary/log-day`. The model only *reads* the message:
it splits items, says each one's section, and points at the person's saved meals
and last 200 logged foods by id. Numbers come from those rows; only an item that
matches nothing gets an AI estimate (created as a custom food on log). Amounts:
said > count × serving > last logged amount. Sections: said (carried forward to
following items) > the model's guess (flagged) > the last said > the time-of-day
section; only permanent sections. An item already in that section today is
pre-skipped ("Add anyway"). A weigh-in said in the message ("weighed 76 kg") comes back as
`weighIn` and is logged with the food via `logWeight` (replacing that day's). Entries whose numbers are AI estimates carry
`diary_entries.ai_estimate = 1` (photo scans, day-log guesses, Quick "Fill with
AI") and show an "AI guess" tag in the diary.

New food reads top-down: name → serving (size, servings in pack, pieces) →
nutrition per **serving** (default) ⇄ 100 g → I had. A label scan lands per
serving when the panel has a serving size, using the printed per-serving column
(`perServing` in the label reading) rather than rescaling per-100 g.

The unit converter (`pages/Convert.tsx`, `/convert`, kJ↔kcal · lb↔kg · in↔mm)
deliberately has **no mobile tab** — the phone bar is Diary · Foods · + · Progress ·
More — so it's reached from the More page (`pages/More.tsx`, which also holds
Targets, Settings, Features and the theme switch) and the desktop rail's
secondary links. Progress (`pages/Progress.tsx`) is Weight + Intake as two
tabs, opening on Weight (log today's weigh-in, the last 7 weigh-ins with
day-to-day and net change, then the chart); `/weight` and `/insights`
(→ `?tab=intake`) redirect to it. The phone's centre + links to
`/?log=1`, which opens the add sheet aimed at the section for the time of day. Pairs are declared in `lib/convert.ts` (`CONVERSIONS`); adding one is
a table entry, not a new form.

AI photo estimation is **itemized**: one photo comes back as one row per
component (chicken breast 100 g, avocado 65 g, 2 wraps, mayo 15 g), each with
per-100g macros and `quantityG` = the total on the plate. Countable components
also carry `count`/`unit`/`unitGrams` — `normalizePortion()` guarantees all
three are present with `count * unitGrams === quantityG`, or none are, which is
what lets the UI say "AI counted 2 × wrap at 60 g each" instead of leaving you
to guess whether to hit ×2. `PhotoReview.tsx` is the confirm screen; logging
loops `POST /foods` + `POST /diary/entries` per item — no new save path.

One scan lands as **one group**: PhotoReview mints a `mealLogId` and sends it
with every item (`mealName` = the estimate's name, or "Photo scan"), so the four
components of a slice of cake read as one block in the diary instead of four
loose rows. The photo itself is kept — `scan_photos` holds one row per group
(`services/photos.ts`, `POST /api/diary/photos`, `GET /api/diary/photos/:mealLogId`
serving raw image bytes), written after the entries land so a failed upload never
costs you the log. `getDay` returns `photoLogIds` so `MealGroup` can offer a
▸ photo toggle; deleting the group — or its last remaining row — deletes the
photo, and orphans from an abandoned scan are swept after a day. Photos are
stored as the client already downscaled them (1024 px JPEG, ~4 MB hard cap).

The service lives in `src/server/services/vision.ts` +
`src/server/services/ai/` (pluggable `openai-compatible`/`anthropic` adapters,
plain `fetch`, no SDK). Config is in the `settings` table (`ai_*` keys) and
editable via the Settings page / `GET|PUT /api/ai/config`; the API key also
falls back to the `AI_API_KEY` env var and is never returned in GETs. It's off
by default (`ai_enabled=false`). `ai_region` (default "Australia", Settings → Country)
adds a regional steer to every meal estimate — a named chain or brand means the
local menu and serve sizes; blank = none. When the description says *when*
("for dinner", "at 7pm"), the estimate also returns `slot` (snapped to a real
section by `resolveWhen`, else dropped) and `time`, and the add sheet's Add-to
picker and time follow it — never inferred from the food alone. Endpoints: `/api/ai/estimate` takes an `images`
array (1–6 photos of the *same* meal — extra angles just sharpen the portion/scale
read, they aren't extra servings — the model is told to estimate once) and/or a
`description`; with photos the description is a hint, with no photo it *is* the
input, so you can log "a Hungry Jack's storm with small chips" from words alone.
Optionally takes a weighed `totalWeightG` for the whole plate — the item weights
are scaled to sum to it. `/api/ai/read-label` (reads macros straight off a photographed nutrition panel,
per 100 g and the printed per-serving column, plus the serving size and servings-per-pack, to seed a new custom food
— reached from the New food tab's label dropzone, which fires the model straight
off the capture like the meal scanner, no separate "read" step. The form's
100 g ⇄ serving toggle rescales the entered macros by the serving size, so the
panel fills both bases; an "I had (g/mL)" field logs a partial serving, e.g. a
third of a 425 mL can), `/api/ai/config`, `/api/ai/test`; MCP mirror: `estimate_food_from_photo`
(with `total_weight_g`). See `docs/AI-PHOTO.md`.

## Rules

- REST routes and MCP tools are **thin wrappers over `src/server/services/`** —
  business logic lives only in services. If a feature needs logic in a route
  handler or tool definition, it's in the wrong place.
- Diary dates are local `YYYY-MM-DD` strings; never route diary logic through UTC
  conversions. Timezone comes from the settings table (default Australia/Sydney).
- Food nutrients are per 100 g; diary entries snapshot computed nutrients at log
  time. Never "fix" history by recomputing old entries from current food rows.
- AFCD/OFF food rows are read-only; imports must upsert on `(source, source_id)`
  and preserve `usage_count` / `last_used_at`.
- No auth by design (tailnet is the boundary) — don't add login scaffolding.
- UI work must follow `docs/UI-THEME.md` tokens/type — no default component-library
  styling, no gradient/glassmorphism drift. Dark theme is the default; both themes
  must stay styled.
- MCP tool descriptions and error messages are UX for a model consumer — keep them
  specific and actionable.
