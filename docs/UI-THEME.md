# UI Theme — "Spec Sheet"

A fabrication drawing for food: steel, a fine dot-paper ground, measured lines,
mono annotations. The industrial feel comes from the drawing conventions —
dimension lines, title-block labels, end ticks — not from decoration. It should
read like a well-made tool, not a fitness app, and never like default
component-library styling.

The previous "Industrial Loft" theme (Archivo/Inter/Plex, Edison amber, glow) is
kept on the `backup/industrial-loft` branch and the `ui-industrial-loft-v1` tag.

## Principles

1. **Floating panels on paper.** The page is dot paper; content sits on solid,
   borderless panels (`.panel`) with 2 px corners. No hairlines between rows —
   spacing separates them. Panels mask the dots, so text never sits on the grid.
2. **The numbers are the heroes.** Remaining kcal is a huge Hanken Grotesk
   number; everything else is quieter.
3. **Measured, not glowing.** Progress is drawn as dimension lines — a measured
   span with end ticks, the done part heavy, the rest a thin rule. No glows, no
   gradients, no shadows, no glassmorphism.
4. **Drawing-sheet labels.** Small uppercase JetBrains Mono labels (`.plaque`,
   10.5 px, tracking 0.1em) over values, like annotations on a drawing.
5. **Primary nav is words.** Tabs and rail links are mono labels with an accent
   bar for the active one — no icons. Thin-stroke icons (`components/Icon.tsx`)
   are only for secondary links and tool buttons.

## Palette (design tokens, `styles.css`)

Dark is the default ("blackened steel"); light is "galvanised steel" with grey
panels. Both are designed, not inverted.

| token | dark | light | use |
|---|---|---|---|
| `--bg` | `#0f1011` | `#f4f5f6` | the paper |
| `--surface` | `#161719` | `#e4e5e6` | floating panels |
| `--surface-raised` | `#1e2022` | `#d8dadc` | keys, steppers, row hover |
| `--field` | `#1e2022` | `#ffffff` | inputs |
| `--line` / `--line-strong` | `#26292c` / `#3b3f44` | `#cfd3d7` / `#a9b1b8` | rules, tracks, ticks |
| `--text` / `--text-muted` | `#e8e9ea` / `#8d9297` | `#15181b` / `#59616a` | ink |
| `--accent` | `#f06a2b` | `#d4521a` | safety orange — primary actions, active nav, section ticks |
| `--danger` | `#e5484d` | `#c0392b` | over target, delete |
| `--positive` | `#7cc27a` | `#3f8a3c` | success, under target |
| `--group` / `--group-text` | `#e8a13d` | `#c17f1f` / `#9a6414` | logged-together groups (meals, scans) |
| `--dim` | `#86a2bc` | `#3d6a93` | measurement lines: the "left" span of the calorie line |
| `--ai` / `--on-ai` | `#8f86ff` / `#0f1011` | `#5b4fd6` / `#ffffff` | AI actions only (describe, photo, label scan) — solid, never a gradient; `.ai-box` = faint `--ai` tint on a 2 px `--ai` left rule |
| `--paper-dot` | text @ 16 % | text @ 20 % | the dot grid |

Tailwind names: `bg`, `surface`, `raised`, `field`, `line`, `strong`, `ink`,
`muted`, `accent`, `on-accent`, `danger`, `ok`, `group`, `dim`, `ai`, `on-ai`.

### Chart series colors (validated, do not eyeball-edit)

Accent tokens are chrome, not data. Charts and the macro lines use these steps,
validated with the dataviz palette validator (lightness band, chroma floor, CVD
separation on all pairs, normal-vision floor, contrast) against each mode's panel
surface — re-run it if you change them:

| series | dark (`#161719`) | light (`#e4e5e6`) |
|---|---|---|
| protein (green) | `#65a467` | `#2f8d39` |
| carbs (steel blue) | `#4d92ca` | `#226ba0` |
| fat (red) | `#c44037` | `#8e3f36` |
| energy (amber, single series) | `#e8a13d` | `#a36a12` |

Fixed order protein, carbs, fat — never cycled. Energy is only ever drawn alone
(daily kcal bars, the weight trend, the day gauge's eaten span); it fails CVD
against green, so it never shares a chart with protein. Reference lines (target,
goal weight) are neutral dashed `--text-muted` with a direct label, never a
series colour.

## Typography

| role | face | usage |
|---|---|---|
| Display + UI | **Hanken Grotesk** (variable) | page titles, big numbers (700, tight tracking), all body text |
| Data + labels | **JetBrains Mono** (variable) | `.plaque` labels, number columns, readouts, tab labels |

Self-hosted via `@fontsource-variable/*`. Mono is for numbers and labels only —
prose, descriptions and empty states stay in Hanken.

## Signature pieces

- **Day gauge** (`DayGauge.tsx`): `REMAINING · KCAL`, the big number (tap for the
  fun-units easter egg), then the calorie dimension line — eaten span heavy in
  `--chart-energy`, the left span a thin `--dim` rule, `0 … target` scale under
  it; over target the whole span turns `--danger`. Eaten / target reads as a
  fraction under the big number (`1,280 / 2,000 kcal eaten`). Macros are dimension rows
  (`.dim-track` / `.dim-fill`): dashed track to the target's end tick, eaten
  part solid in the series colour, `eaten / target g` reading.
- **Sections**: a panel per diary slot — orange tick + mono name, ↑ ↓ for movable
  sections, a raised `+` key. Under the heading, the section totals: the legend
  strip (`SlotTotals`: colour square, label, number) with the section's kcal large
  on the right — deliberately bigger than any meal total. Then a tiny muted
  P / C / F / kcal header and the rows (name, amount, mono numbers). Desktop adds
  an amount column; phone puts the amount under the name.
- **Meal / scan groups** (`.meal-group`): indented on a 2 px `--group` rule with a
  faint `--group` tint; header is the name (in `--group-text`), a small muted kcal
  total, and visible camera (scans) / ✕ keys. No boxes, no tags. Rows keep the
  section's columns at the right edge.
- **Toolbar**: List / Timeline, Macros ⇄ Fibre · Na, and Select → meal are all on
  screen — never tucked into a menu.
- **Add food sheet**: slot + time + date on top, then the search field, then six
  keys — AI scan, Label scan, Barcode, Quick, New meal, New food — then saved-meal
  chips (tap to log) and recents with a one-tap + at the last portion. The portion
  screen is one grid: − amount +, unit row (grams · the food's servings · + unit),
  ×0.5 · ×1 · ×1.5 · ×2 · ×3 (plus 50–250 g presets in grams), then the kcal, P / C / F tiles and kcal left after
  logging. Desktop shows it as a dialog with search and portion side by side.
- **Pepsi Max strip**: the real can image, one per can, with a − / + stepper.
- **Plant**: the line-drawn plant stays as the only illustration (empty states).

## Layout

- **Phone** (primary): bottom bar `Diary · Foods · [+] · Progress · More`. The
  centre `+` is the primary action — it opens the add sheet on today's diary,
  aimed at the section for the time of day (`/?log=1`). Progress = Insights +
  Weight as two tabs. More holds Targets, Settings, Convert, Features and the
  theme switch.
- **Desktop** (≥ 768 px): left rail — brand, three label links, today's Pepsi
  cans, then the quiet icon links (Targets, Settings, Convert, Features, Light / dark).
- **Wide** (≥ 1024 px): the diary gets a sticky right panel with the gauge,
  Pepsi strip and log actions (Log food, Scan a photo, Scan a barcode).
- Diary header — phone: one centred pill `‹ [Today · Tue 27 Oct ▾] ›`, tap the
  date for the native picker; desktop: `‹ [DIARY · date] Today › 📅`. The toolbar
  (List · Timeline · Macros · Fibre · Na as four big keys, Select → meal under
  them) sits under the gauge on phone and under the header on desktop. The
  Macros ⇄ Fibre switch stays in Timeline view, where it switches the gauge.
- The page never scrolls sideways: `html { overflow-x: clip }`, and form text
  stays ≥ 16 px on phones so iOS never zooms into a field.
- Touch: targets ≥ 44 px, no hover-gated actions (`.row-action` stays visible
  on touch), destructive actions are two-tap.
- PWA manifest + icon (outlined square, orange core, dot paper).
