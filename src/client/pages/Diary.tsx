import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { format, parseISO } from "date-fns";
import { DEFAULT_SLOTS } from "@shared/nutrition";
import {
  apiCreateSlot,
  apiDeleteEntry,
  apiDeleteMealLog,
  apiDeleteSlot,
  apiMoveSlot,
  apiUpdateEntry,
  scanPhotoUrl,
  useDay,
  useFood,
  type DiarySlot,
  type Entry,
} from "../lib/api";
import { humanDate, kcal, g, shiftDate, todayStr } from "../lib/format";
import { useQueryClient } from "@tanstack/react-query";
import DayGauge from "../components/DayGauge";
import AddSheet, { type AddStart } from "../components/AddSheet";
import AiBar from "../components/AiBar";
import DayReview from "../components/DayReview";
import Plant from "../components/Plant";
import Icon from "../components/Icon";
import { KCAL_CELL, MacroCells, MacroHeader, SlotTotals, type NutrMode } from "../components/MacroTable";
import MealBuilder, { itemFromEntry, type BuilderItem } from "../components/MealBuilder";
import { PepsiStrip } from "../components/PepsiCounter";
import DiaryTimeline from "../components/DiaryTimeline";

type DiaryView = "list" | "timeline";

export type { NutrMode };

const isDefaultSlot = (name: string) => (DEFAULT_SLOTS as readonly string[]).includes(name);
// Breakfast → lunch → dinner hold their order; everything else moves around them.
const isCoreSlot = (name: string) => ["breakfast", "lunch", "dinner"].includes(name);

/** The section a "log something" tap most likely means, by the clock. */
function slotForNow(slots: DiarySlot[]): string {
  const h = new Date().getHours();
  const guess = h < 11 ? "breakfast" : h < 15 ? "lunch" : h < 21 ? "dinner" : "snacks";
  return slots.find((s) => s.name === guess)?.name ?? slots[0]?.name ?? "snacks";
}

/** Inline editor opened by tapping a row: quantity (grams or servings), move, delete. */
function EntryEditor({
  entry,
  slots,
  onClose,
  onChanged,
}: {
  entry: Entry;
  slots: DiarySlot[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const food = useFood(entry.kind === "food" ? entry.foodId : null);
  const servings = food.data?.servings ?? [];
  const [unit, setUnit] = useState(-1); // -1 = grams, else index into servings
  const [amount, setAmount] = useState(entry.quantityG?.toString() ?? "");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const serving = unit >= 0 ? servings[unit] : undefined;
  const newGrams = serving ? serving.grams * (Number(amount) || 0) : Number(amount) || 0;
  const ratio = entry.quantityG ? newGrams / entry.quantityG : 1;
  const changed = entry.quantityG != null && newGrams > 0 && newGrams !== entry.quantityG;

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      onChanged();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-2 bg-raised p-3">
      {entry.kind === "food" && entry.quantityG != null && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="plaque">Amount</span>
            <input
              type="number"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && changed)
                  act(() => apiUpdateEntry(entry.id, { quantityG: newGrams }));
                if (e.key === "Escape") onClose();
              }}
              className="w-24 font-mono text-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="plaque">Unit</span>
            <select
              value={unit}
              onChange={(e) => {
                const idx = Number(e.target.value);
                setUnit(idx);
                // Re-express the current portion in the new unit so kcal doesn't jump.
                const s = idx >= 0 ? servings[idx] : undefined;
                setAmount(
                  s
                    ? (Math.round(((entry.quantityG ?? 0) / s.grams) * 100) / 100).toString()
                    : (entry.quantityG ?? 0).toString(),
                );
              }}
              className="max-w-[11rem] text-sm"
            >
              <option value={-1}>grams</option>
              {servings.map((s, i) => (
                <option key={s.id} value={i}>
                  {s.name} ({g(s.grams)}g)
                </option>
              ))}
            </select>
          </label>
          <div className="ml-auto text-right font-mono text-xs text-muted">
            <div className="text-base text-ink">{kcal(entry.energyKcal * ratio)} kcal</div>
            {serving ? `= ${g(newGrams)}g` : " "}
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className="plaque">Section</span>
          <select
            value={entry.slot}
            disabled={busy}
            onChange={(e) => act(() => apiUpdateEntry(entry.id, { slot: e.target.value }))}
            className="text-sm capitalize"
          >
            {slots.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="plaque">Time</span>
          <input
            type="time"
            defaultValue={entry.time}
            disabled={busy}
            onChange={(e) => e.target.value && act(() => apiUpdateEntry(entry.id, { time: e.target.value }))}
            className="text-sm"
          />
        </label>

        <div className="ml-auto flex gap-1.5">
          {confirming ? (
            <>
              <button
                disabled={busy}
                onClick={() => act(() => apiDeleteEntry(entry.id))}
                className="min-h-[44px] border px-3 font-mono text-xs text-danger"
                style={{ borderColor: "var(--danger)" }}
              >
                Delete
              </button>
              <button
                onClick={() => setConfirming(false)}
                className="min-h-[44px] bg-surface px-3 font-mono text-xs text-muted"
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => setConfirming(true)}
                className="min-h-[44px] bg-surface px-3 font-mono text-xs text-muted md:hover:text-danger"
              >
                Delete
              </button>
              {changed ? (
                <button
                  disabled={busy}
                  onClick={() => act(() => apiUpdateEntry(entry.id, { quantityG: newGrams }))}
                  className="btn-primary min-h-[44px] px-4 text-sm"
                >
                  Save
                </button>
              ) : (
                <button onClick={onClose} className="min-h-[44px] bg-surface px-3 font-mono text-xs text-muted">
                  Close
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Quick entries point at no food, so they can't become meal ingredients. */
const isSelectable = (e: Entry) => e.kind === "food" && e.foodId != null && !!e.quantityG;

const amountLabel = (e: Entry) => (e.kind === "food" ? `${g(e.quantityG ?? 0)} g` : "quick entry");

const macroSource = (e: Entry) => ({
  proteinG: e.proteinG,
  carbsG: e.carbsG,
  fatG: e.fatG,
  fibreG: e.fibreG ?? 0,
  sugarsG: e.sugarsG ?? 0,
  sodiumMg: e.sodiumMg ?? 0,
});

function EntryRow({
  entry,
  slots,
  mode,
  onChanged,
  selecting,
  selected,
  onSelect,
}: {
  entry: Entry;
  slots: DiarySlot[];
  mode: NutrMode;
  onChanged: () => void;
  selecting: boolean;
  selected: boolean;
  /** `range` = shift-click: extend from the last picked row instead of toggling. */
  onSelect: (range: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const selectable = isSelectable(entry);
  return (
    <div>
      <button
        // Shift-click picks meal ingredients straight from the diary on desktop —
        // no need to flip the picker on first.
        onMouseDown={(e) => e.shiftKey && e.preventDefault()}
        onClick={(e) => {
          if (selecting || e.shiftKey) return selectable && onSelect(e.shiftKey);
          setOpen(!open);
        }}
        disabled={selecting && !selectable}
        className={`-mx-2 flex min-h-[48px] w-[calc(100%+1rem)] items-center justify-between gap-3 px-2 py-2 text-left active:bg-raised md:hover:bg-raised/60 ${
          open ? "bg-raised/60" : ""
        } ${selecting && !selectable ? "opacity-40" : ""}`}
      >
        {selecting && (
          <span
            aria-hidden
            className="flex h-6 w-6 shrink-0 items-center justify-center border border-strong font-mono text-xs leading-none"
            style={
              selected
                ? { background: "var(--accent)", borderColor: "var(--accent)", color: "var(--on-accent)" }
                : undefined
            }
          >
            {selected ? "✓" : ""}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm">{entry.label ?? entry.foodName ?? "…"}</div>
          <div className="flex items-center gap-1.5 text-xs text-muted">
            <span className="md:hidden">{amountLabel(entry)}</span>
            {entry.aiEstimate ? <AiGuessTag /> : null}
          </div>
        </div>
        <span className="hidden w-36 shrink-0 truncate text-xs text-muted md:block">{amountLabel(entry)}</span>
        <div className="flex shrink-0 items-baseline gap-3">
          <MacroCells t={macroSource(entry)} mode={mode} />
          <span className={`${KCAL_CELL} font-mono text-[13px] font-medium`}>{kcal(entry.energyKcal)}</span>
        </div>
      </button>
      {open && !selecting && (
        <EntryEditor entry={entry} slots={slots} onClose={() => setOpen(false)} onChanged={onChanged} />
      )}
    </div>
  );
}

/**
 * Entries logged together from a saved meal stay a visible unit in the diary.
 * Grouping is by `mealLogId` rather than adjacency, so an entry that gets moved
 * or re-sorted still belongs to its meal.
 */
type Block =
  | { kind: "entry"; entry: Entry }
  | { kind: "meal"; key: string; name: string; entries: Entry[] };

function groupEntries(entries: Entry[]): Block[] {
  const blocks: Block[] = [];
  const byMeal = new Map<string, Extract<Block, { kind: "meal" }>>();
  for (const entry of entries) {
    const id = entry.mealLogId;
    if (!id) {
      blocks.push({ kind: "entry", entry });
      continue;
    }
    const open = byMeal.get(id);
    if (open) {
      open.entries.push(entry);
      continue;
    }
    const block = { kind: "meal" as const, key: id, name: entry.mealName ?? "Meal", entries: [entry] };
    byMeal.set(id, block);
    blocks.push(block);
  }
  return blocks;
}

/**
 * A logged meal or photo scan: indented on an amber rule with a faint tint, so
 * its rows read as one unit while keeping the section's columns at the right
 * edge. The header carries only the group's kcal — small and muted, so it never
 * competes with the section total — plus the photo (scans) and delete keys.
 */
function MealGroup({
  name,
  entries,
  selecting,
  hasPhoto,
  onDeleted,
  children,
}: {
  name: string;
  entries: Entry[];
  selecting: boolean;
  /** A scan group: its photo can be pulled up under the heading. */
  hasPhoto: boolean;
  onDeleted: () => void;
  children: React.ReactNode;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showPhoto, setShowPhoto] = useState(false);
  const mealLogId = entries[0]?.mealLogId;
  const total = entries.reduce((n, e) => n + e.energyKcal, 0);
  const key = "grid h-10 w-10 shrink-0 place-items-center text-muted active:text-ink md:hover:text-ink";

  return (
    <div className="meal-group relative -mx-2 my-1 py-0.5 pl-[18px] pr-2">
      <div className="flex min-h-[44px] items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-group">{name}</span>
        {confirming ? (
          <span className="flex shrink-0 items-center gap-1.5">
            <button
              disabled={busy || !mealLogId}
              onClick={async () => {
                setBusy(true);
                try {
                  await apiDeleteMealLog(mealLogId!);
                  onDeleted();
                } finally {
                  setBusy(false);
                  setConfirming(false);
                }
              }}
              className="min-h-[40px] border px-3 font-mono text-xs text-danger"
              style={{ borderColor: "var(--danger)" }}
            >
              Delete all {entries.length}
            </button>
            <button onClick={() => setConfirming(false)} className="min-h-[40px] bg-raised px-3 font-mono text-xs text-muted">
              Keep
            </button>
          </span>
        ) : (
          <>
            <span className="shrink-0 font-mono text-[11.5px] text-muted">
              {entries.length} item{entries.length === 1 ? "" : "s"} · <span className="font-medium text-ink">{kcal(total)}</span> kcal
            </span>
            {hasPhoto && (
              <button
                onClick={() => setShowPhoto((v) => !v)}
                aria-expanded={showPhoto}
                aria-label={showPhoto ? "Hide the photo" : `See the photo logged as ${name}`}
                title={showPhoto ? "Hide the photo" : "See the photo"}
                className={`${key} ${showPhoto ? "!text-ink" : ""}`}
              >
                <Icon name="camera" className="h-[18px] w-[18px]" />
              </button>
            )}
            {!selecting && (
              <button
                onClick={() => setConfirming(true)}
                aria-label={`Remove all of ${name} from the diary`}
                title={`Remove all of ${name}`}
                className={`${key} -mr-1 md:hover:!text-danger`}
              >
                <Icon name="x" className="h-[18px] w-[18px]" />
              </button>
            )}
          </>
        )}
      </div>

      {showPhoto && mealLogId && (
        <a
          href={scanPhotoUrl(mealLogId)}
          target="_blank"
          rel="noreferrer"
          title="Open the full-size photo"
          className="mb-2 block bg-raised"
        >
          <img
            src={scanPhotoUrl(mealLogId)}
            alt={`The photo logged as ${name}`}
            loading="lazy"
            className="max-h-72 w-full object-contain"
          />
        </a>
      )}

      {children}
    </div>
  );
}

function AddSection({ onCreated, chip }: { onCreated: (slot: DiarySlot) => void; chip?: boolean }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [permanent, setPermanent] = useState(true);
  const [error, setError] = useState<string | null>(null);

  if (!open)
    return (
      <button
        onClick={() => setOpen(true)}
        className={
          chip
            ? "min-h-[44px] border border-dashed border-strong px-3.5 font-mono text-xs text-muted hover:text-ink"
            : "mt-3 min-h-[48px] w-full border border-dashed border-strong font-mono text-xs uppercase tracking-[0.08em] text-muted hover:text-ink"
        }
      >
        + {chip ? "section" : "Section"}
      </button>
    );

  return (
    <div className={`panel p-3 ${chip ? "basis-full" : "mt-3"}`}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="plaque">New section</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="drinks"
            className="text-sm"
          />
        </label>
        <label className="flex items-center gap-2 py-2.5 font-mono text-xs text-muted">
          <input
            type="checkbox"
            checked={permanent}
            onChange={(e) => setPermanent(e.target.checked)}
            className="!p-0 h-4 w-4"
          />
          every day
        </label>
        <div className="flex gap-1.5">
          <button
            disabled={!name.trim()}
            onClick={async () => {
              try {
                const slot = await apiCreateSlot({ name: name.trim(), permanent });
                setOpen(false);
                setName("");
                setError(null);
                onCreated(slot);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
            className="btn-primary min-h-[44px] px-4 text-sm disabled:opacity-40"
          >
            Create
          </button>
          <button
            onClick={() => { setOpen(false); setError(null); }}
            className="min-h-[44px] bg-raised px-3 font-mono text-xs text-muted"
          >
            Cancel
          </button>
        </div>
      </div>
      {error && <div className="mt-2 font-mono text-xs text-danger">{error}</div>}
    </div>
  );
}

/** Open the browser's date picker on a hidden input (focus as the fallback). */
const openPicker = (el: HTMLInputElement | null) => {
  if (!el) return;
  try {
    el.showPicker();
  } catch {
    el.focus();
  }
};

/**
 * The day switcher. Phone: one centred pill — ‹ [Today · Tue 27 Oct ▾] › — tap
 * the date for the calendar. Desktop: the drawing-sheet title with ‹ › and a
 * calendar key.
 */
function DateBar({ date, onChange }: { date: string; onChange: (d: string) => void }) {
  // One hidden input per layout: the other layout's is display:none, and a
  // picker can't open from a hidden element.
  const phonePicker = useRef<HTMLInputElement>(null);
  const deskPicker = useRef<HTMLInputElement>(null);
  const label = humanDate(date);
  const short = format(parseISO(date), "EEE d MMM");
  const stamp = format(parseISO(date), "EEE d MMM yyyy");
  const arrow = "grid h-11 w-11 shrink-0 place-items-center text-muted active:text-ink md:hover:text-ink";
  const hidden = (ref: React.RefObject<HTMLInputElement | null>) => (
    <input
      ref={ref}
      type="date"
      value={date}
      tabIndex={-1}
      aria-hidden
      onChange={(e) => e.target.value && onChange(e.target.value)}
      className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
    />
  );
  return (
    <>
      {/* phone */}
      <div className="flex w-full items-center gap-1 md:hidden">
        <button onClick={() => onChange(shiftDate(date, -1))} aria-label="Previous day" className={`panel ${arrow}`}>
          <Icon name="left" className="h-5 w-5" />
        </button>
        <span className="relative min-w-0 flex-1">
          <button
            onClick={() => openPicker(phonePicker.current)}
            aria-label={`${stamp} — pick a date`}
            className="panel flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3 text-[15px] active:bg-raised"
          >
            <span className="truncate">
              <span className="font-semibold">{label}</span>
              {label !== short && <span className="text-muted"> · {short}</span>}
            </span>
            <Icon name="down" className="h-4 w-4 text-muted" />
          </button>
          {hidden(phonePicker)}
        </span>
        <button onClick={() => onChange(shiftDate(date, 1))} aria-label="Next day" className={`panel ${arrow}`}>
          <Icon name="right" className="h-5 w-5" />
        </button>
      </div>

      {/* desktop */}
      <div className="hidden min-w-0 items-center gap-1 md:flex">
        <button onClick={() => onChange(shiftDate(date, -1))} aria-label="Previous day" className={arrow}>
          <Icon name="left" className="h-5 w-5" />
        </button>
        <div className="min-w-0 px-1">
          <div className="plaque truncate">Diary · {stamp}</div>
          <h1 className="truncate font-display text-2xl font-bold leading-tight tracking-tight">{label}</h1>
        </div>
        <button onClick={() => onChange(shiftDate(date, 1))} aria-label="Next day" className={arrow}>
          <Icon name="right" className="h-5 w-5" />
        </button>
        <span className="relative shrink-0">
          <button onClick={() => openPicker(deskPicker.current)} aria-label="Pick a date" className={arrow}>
            <Icon name="calendar" className="h-5 w-5" />
          </button>
          {hidden(deskPicker)}
        </span>
      </div>
    </>
  );
}

/**
 * The diary's switches, all on screen, as big keys like the add sheet's: the
 * view (List / Timeline), which numbers (Macros / Fibre · Na — in Timeline it
 * still switches the gauge), and Select → meal for the list.
 */
/** Marks an entry whose numbers are an AI estimate rather than real food data. */
function AiGuessTag() {
  return (
    <span
      className="px-1.5 font-mono text-[10px] text-ai"
      style={{ background: "color-mix(in oklab, var(--ai) 18%, var(--surface))" }}
    >
      AI guess
    </span>
  );
}

function DiaryTools({
  view,
  mode,
  selecting,
  onView,
  onMode,
  onSelect,
}: {
  view: DiaryView;
  mode: NutrMode;
  selecting: boolean;
  onView: (v: DiaryView) => void;
  onMode: (m: NutrMode) => void;
  onSelect: () => void;
}) {
  // Phone: one row — two segmented pairs and the select key. Desktop: a strip.
  const seg = (on: boolean) =>
    `min-h-[44px] flex-1 px-1.5 font-mono text-[12px] md:flex-none md:px-4 md:font-sans md:text-[13px] ${
      on ? "bg-raised text-ink shadow-[inset_0_-2px_0_var(--accent)]" : "text-muted active:bg-raised md:hover:text-ink"
    }`;
  return (
    <div className="flex gap-1.5 md:flex-wrap md:items-center">
      <div className="panel flex min-w-0 flex-1 md:flex-none">
        <button onClick={() => onView("list")} className={seg(view === "list")}>
          List
        </button>
        <button onClick={() => onView("timeline")} className={seg(view === "timeline")}>
          Timeline
        </button>
      </div>
      <div className="panel flex min-w-0 flex-1 md:ml-1 md:flex-none">
        <button onClick={() => onMode("macros")} className={seg(mode === "macros")}>
          Macros
        </button>
        <button onClick={() => onMode("nutrients")} title="Fibre · sugar · sodium" className={seg(mode === "nutrients")}>
          Fibre·Na
        </button>
      </div>
      {view === "list" && (
        <button
          onClick={onSelect}
          aria-label={selecting ? "Cancel select" : "Select foods → meal"}
          title="Pick logged foods and save them as a meal — on a desktop, shift-click a row to start"
          className={`panel flex min-h-[44px] w-12 shrink-0 items-center justify-center gap-2 md:ml-1 md:w-auto md:px-4 md:text-[13px] ${
            selecting ? "bg-raised text-ink shadow-[inset_0_-2px_0_var(--accent)]" : "text-muted active:bg-raised md:hover:text-ink"
          }`}
        >
          <Icon name={selecting ? "x" : "check"} className="h-[18px] w-[18px]" />
          <span className="hidden md:inline">{selecting ? "Cancel select" : "Select → meal"}</span>
        </button>
      )}
    </div>
  );
}

/** Log actions for the desktop side panel. */
function QuickLog({ onLog }: { onLog: (start: AddStart) => void }) {
  const btn = "flex min-h-[44px] items-center gap-2.5 px-3.5 text-sm";
  return (
    <div className="grid gap-1.5">
      <button onClick={() => onLog("search")} className={`btn-primary ${btn}`}>
        <Icon name="search" />
        Log food
      </button>
      <button onClick={() => onLog("photo")} className={`panel ${btn} md:hover:bg-raised`}>
        <Icon name="camera" />
        Scan a photo
      </button>
      <button onClick={() => onLog("barcode")} className={`panel ${btn} md:hover:bg-raised`}>
        <Icon name="barcode" />
        Scan a barcode
      </button>
    </div>
  );
}

export default function Diary() {
  const [date, setDate] = useState(todayStr());
  const [adding, setAdding] = useState<{ slot: string; start: AddStart; files?: File[] } | null>(null);
  // A message from the AI bar, being read into diary items for review.
  const [dayText, setDayText] = useState<string | null>(null);
  const [mode, setMode] = useState<NutrMode>(
    () => (localStorage.getItem("nutrMode") as NutrMode) ?? "macros",
  );
  const [view, setView] = useState<DiaryView>(
    () => (localStorage.getItem("diaryView") as DiaryView) ?? "list",
  );
  // Entry opened from the timeline (list view edits inline within each row).
  const [editing, setEditing] = useState<Entry | null>(null);
  // One-off sections created this session: keep each visible (while empty) only
  // on the day it was created for — that's the whole point of non-permanent.
  const [ephemeral, setEphemeral] = useState<{ slot: DiarySlot; forDate: string }[]>([]);
  // Pick logged entries → save them as a reusable meal. Selection is by entry id
  // and only lives while the picker is open.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  // Last row picked — the other end of a shift-click range.
  const [anchor, setAnchor] = useState<number | null>(null);
  const [mealDraft, setMealDraft] = useState<{ name: string; items: BuilderItem[] } | null>(null);
  const [params, setParams] = useSearchParams();
  const day = useDay(date);
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["day"] });
    qc.invalidateQueries({ queryKey: ["summary"] });
    qc.invalidateQueries({ queryKey: ["recent"] });
    qc.invalidateQueries({ queryKey: ["custom-foods"] });
    qc.invalidateQueries({ queryKey: ["weight"] });
  };
  const setModePersist = (m: NutrMode) => {
    setMode(m);
    localStorage.setItem("nutrMode", m);
  };
  const setViewPersist = (v: DiaryView) => {
    setView(v);
    localStorage.setItem("diaryView", v);
    // Selecting rows to build a meal is a list-view affordance; drop it on switch.
    if (v === "timeline") {
      setSelecting(false);
      setSelected([]);
      setAnchor(null);
    }
  };

  const slotList: DiarySlot[] = day.data
    ? [
        ...day.data.slotList,
        ...ephemeral
          .filter((e) => e.forDate === date && !day.data!.slotList.some((s) => s.name === e.slot.name))
          .map((e) => e.slot),
      ]
    : [];

  // Section chip whose × has been tapped once (removal needs a second tap).
  const [armed, setArmed] = useState<string | null>(null);
  const filled = slotList.filter((s) => (day.data?.slots[s.name] ?? []).length > 0);
  const empty = slotList.filter((s) => (day.data?.slots[s.name] ?? []).length === 0);

  const logNow = (start: AddStart = "search", files?: File[]) =>
    setAdding({ slot: slotForNow(slotList), start, files });

  // The phone's centre Log key links here with ?log=1.
  useEffect(() => {
    if (params.get("log") !== "1" || !day.data) return;
    setDate(todayStr());
    setAdding({ slot: slotForNow(day.data.slotList), start: "search" });
    setParams({}, { replace: true });
  }, [params, day.data, setParams]);

  /** Every selectable row of the day, in the order they're rendered. */
  const selectableIds = () =>
    slotList.flatMap((s) => (day.data?.slots[s.name] ?? []).filter(isSelectable).map((e) => e.id));

  const pick = (id: number, range: boolean) => {
    setSelecting(true);
    if (range && anchor != null && anchor !== id) {
      const ids = selectableIds();
      const from = ids.indexOf(anchor);
      const to = ids.indexOf(id);
      if (from >= 0 && to >= 0) {
        const span = ids.slice(Math.min(from, to), Math.max(from, to) + 1);
        setSelected((s) => [...new Set([...s, ...span])]);
        setAnchor(id);
        return;
      }
    }
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    setAnchor(id);
  };

  const row = (entry: Entry) => (
    <EntryRow
      key={entry.id}
      entry={entry}
      slots={slotList}
      mode={mode}
      onChanged={refresh}
      selecting={selecting}
      selected={selected.includes(entry.id)}
      onSelect={(range) => pick(entry.id, range)}
    />
  );

  const stopSelecting = () => {
    setSelecting(false);
    setSelected([]);
    setAnchor(null);
  };

  /** Selected entries, in diary order, with the slot they came from. */
  const selectedEntries = () =>
    slotList.flatMap((s) =>
      (day.data?.slots[s.name] ?? [])
        .filter((e) => selected.includes(e.id))
        .map((e) => ({ entry: e, slot: s.name })),
    );

  const buildFromSelection = () => {
    const picked = selectedEntries();
    const items = picked.map((p) => itemFromEntry(p.entry)).filter((i): i is BuilderItem => !!i);
    if (items.length === 0) return;
    // A selection inside one section is almost always "that meal" — name it so.
    const slots = new Set(picked.map((p) => p.slot));
    const name = (slots.size === 1 ? [...slots][0] : "") ?? "";
    setMealDraft({ name: name.charAt(0).toUpperCase() + name.slice(1), items });
    stopSelecting();
  };

  const tools = (
    <DiaryTools
      view={view}
      mode={mode}
      selecting={selecting}
      onView={setViewPersist}
      onMode={setModePersist}
      onSelect={() => (selecting ? stopSelecting() : setSelecting(true))}
    />
  );

  const aiBar = (
    <AiBar
      onDescribe={setDayText}
      onPick={(start, files) => logNow(start, files)}
    />
  );
  const summary = day.data && <DayGauge day={day.data} mode={mode} footer={<PepsiStrip date={date} bare />} />;

  return (
    // Extra bottom room while the selection bar floats over the page.
    // Phone: room under the last section for the pinned AI bar (or the selection bar).
    <div className={`pb-24 md:pb-0 lg:grid ${selecting ? "md:pb-20" : ""} lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8`}>
      <div className="min-w-0">
        <header className="mb-3 flex items-center justify-between gap-2">
          <DateBar date={date} onChange={setDate} />
        </header>
        {day.data && <div className="mb-3 hidden md:block">{tools}</div>}

        {/* phone and narrow screens: the gauge leads; wide screens move it to the side panel */}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2 lg:hidden">
          {summary}
          <div className="hidden md:block">{aiBar}</div>
        </div>

        {day.data && <div className="mt-3.5 md:hidden">{tools}</div>}

        {day.data && view === "timeline" && (
          <>
            <DiaryTimeline
              entries={slotList.flatMap((s) => day.data!.slots[s.name] ?? [])}
              onPick={(entry) => setEditing(entry)}
            />
            {editing && (
              <div className="mt-4">
                <EntryEditor
                  entry={editing}
                  slots={slotList}
                  onClose={() => setEditing(null)}
                  onChanged={refresh}
                />
              </div>
            )}
          </>
        )}

        {day.data && view === "list" && (
          <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2.5 md:mt-0">
            {filled.map((slot, i) => {
              const entries = day.data!.slots[slot.name] ?? [];
              const t = day.data!.slotTotals[slot.name];
              const removable = false; // only empty sections can go, and those are chips below
              // Move relative to the neighbour on screen, not a hidden one-off between.
              const above = filled.slice(0, i).reverse().find((s) => s.id > 0);
              const below = filled.slice(i + 1).find((s) => s.id > 0);
              const movable = !isCoreSlot(slot.name) && slot.id > 0 && !selecting;
              const move = async (anchor: DiarySlot, where: "before" | "after") => {
                await apiMoveSlot(slot.id, anchor.id, where);
                refresh();
              };
              return (
                <section key={slot.name} className="panel px-3.5 pb-2.5 pt-2.5">
                  <div className="flex items-center gap-2">
                    <h2 className="flex min-w-0 flex-1 items-center gap-2 font-mono text-[12.5px] font-medium uppercase tracking-[0.1em]">
                      <span aria-hidden className="h-[2px] w-2.5 shrink-0 bg-accent" />
                      <span className="truncate">{slot.name}</span>
                      {removable && (
                        <button
                          onClick={async () => {
                            await apiDeleteSlot(slot.id);
                            setEphemeral((e) => e.filter((s) => s.slot.id !== slot.id));
                            refresh();
                          }}
                          title={`Remove ${slot.name}`}
                          className="px-1.5 py-2 font-sans text-[11px] normal-case tracking-normal text-muted hover:text-danger"
                        >
                          remove
                        </button>
                      )}
                    </h2>
                    {selecting ? (
                      (() => {
                        const ids = entries.filter(isSelectable).map((e) => e.id);
                        const allOn = ids.length > 0 && ids.every((id) => selected.includes(id));
                        return (
                          <button
                            disabled={ids.length === 0}
                            onClick={() =>
                              setSelected((s) =>
                                allOn
                                  ? s.filter((id) => !ids.includes(id))
                                  : [...new Set([...s, ...ids])],
                              )
                            }
                            className="min-h-[40px] bg-raised px-3 font-mono text-xs text-muted disabled:opacity-30 md:hover:text-ink"
                          >
                            {allOn ? "none" : "all"}
                          </button>
                        );
                      })()
                    ) : (
                      <div className="flex items-center gap-1">
                        {movable && (
                          <>
                            <button
                              disabled={!above}
                              onClick={() => above && move(above, "before")}
                              title={`Move ${slot.name} up`}
                              className="h-11 w-9 font-mono text-sm text-muted disabled:opacity-25 active:bg-raised md:hover:text-ink"
                            >
                              ↑
                            </button>
                            <button
                              disabled={!below}
                              onClick={() => below && move(below, "after")}
                              title={`Move ${slot.name} down`}
                              className="h-11 w-9 font-mono text-sm text-muted disabled:opacity-25 active:bg-raised md:hover:text-ink"
                            >
                              ↓
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => setAdding({ slot: slot.name, start: "search" })}
                          aria-label={`Add to ${slot.name}`}
                          className="grid h-11 w-11 place-items-center bg-raised text-ink active:bg-strong md:hover:bg-strong"
                        >
                          <Icon name="plus" className="h-[18px] w-[18px]" />
                        </button>
                      </div>
                    )}
                  </div>
                  {entries.length > 0 && t ? (
                    <>
                      <div className="mt-2.5 flex items-center justify-between gap-3">
                        <SlotTotals t={t} mode={mode} />
                        <span className="shrink-0 font-display text-[22px] font-bold leading-none tracking-tight">
                          {kcal(t.energyKcal)}
                          <span className="ml-1 font-sans text-[11px] font-normal tracking-normal text-muted">kcal</span>
                        </span>
                      </div>
                      <MacroHeader mode={mode} amount />
                      {groupEntries(entries).map((block) =>
                        block.kind === "entry" ? (
                          row(block.entry)
                        ) : (
                          <MealGroup
                            key={block.key}
                            name={block.name}
                            entries={block.entries}
                            selecting={selecting}
                            hasPhoto={day.data!.photoLogIds.includes(block.key)}
                            onDeleted={refresh}
                          >
                            {block.entries.map(row)}
                          </MealGroup>
                        ),
                      )}
                    </>
                  ) : (
                    <div className="pb-1.5 pt-1 text-[13px] text-muted">Nothing logged yet.</div>
                  )}
                </section>
              );
            })}

            {filled.length === 0 && (
              <div className="flex flex-col items-center pb-2 pt-6 text-center">
                <Plant className="h-24 w-24" />
                <div className="mt-3 text-sm text-muted">
                  Nothing logged {humanDate(date).toLowerCase()}. Tell the AI bar what you ate, or tap a section.
                </div>
              </div>
            )}

            {/* Empty sections fold into a row of chips: still one tap to log into,
                without a "nothing logged yet" panel each. */}
            <div className="mt-1">
              {empty.length > 0 && <div className="plaque mb-2">Nothing yet · tap to add</div>}
              <div className="flex flex-wrap gap-1.5">
                {empty.map((slot) => {
                  const removable = !isDefaultSlot(slot.name) && slot.id > 0;
                  return (
                    <span key={slot.name} className="panel flex items-stretch">
                      <button
                        onClick={() => setAdding({ slot: slot.name, start: "search" })}
                        className="min-h-[44px] px-3.5 font-mono text-xs active:bg-raised md:hover:bg-raised"
                      >
                        + {slot.name}
                      </button>
                      {removable && (
                        // Two taps: the first arms it, the second removes the section.
                        <button
                          onClick={async () => {
                            if (armed !== slot.name) return setArmed(slot.name);
                            setArmed(null);
                            await apiDeleteSlot(slot.id);
                            setEphemeral((e) => e.filter((s) => s.slot.id !== slot.id));
                            refresh();
                          }}
                          onBlur={() => setArmed((a) => (a === slot.name ? null : a))}
                          aria-label={armed === slot.name ? `Confirm removing ${slot.name}` : `Remove the ${slot.name} section`}
                          className={`grid min-w-9 place-items-center px-1 font-mono text-[11px] ${
                            armed === slot.name ? "bg-danger px-2.5 text-white" : "text-muted active:text-danger md:hover:text-danger"
                          }`}
                        >
                          {armed === slot.name ? "remove" : <Icon name="x" className="h-3.5 w-3.5" />}
                        </button>
                      )}
                    </span>
                  );
                })}
                <AddSection
                  chip
                  onCreated={(slot) => {
                    if (!slot.permanent) setEphemeral((e) => [...e, { slot, forDate: date }]);
                    refresh();
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* wide screens: the day's numbers and log actions stay put while the list scrolls */}
      <aside className="hidden lg:block">
        <div className="sticky top-8 grid grid-cols-[minmax(0,1fr)] gap-2.5">
          {summary}
          {aiBar}
          <QuickLog onLog={logNow} />
        </div>
      </aside>

      {/* phone: the AI bar rides just above the tab bar on every scroll position */}
      {day.data && !selecting && (
        <div
          className="fixed inset-x-0 z-30 border-t rule bg-bg px-3 pb-[22px] pt-2 md:hidden"
          style={{ bottom: "calc(60px + env(safe-area-inset-bottom))" }}
        >
          {aiBar}
        </div>
      )}

      {selecting && (
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-40 mt-4 md:bottom-6 lg:col-span-2">
          <div className="flex items-center justify-between gap-3 border border-strong bg-surface px-3 py-2">
            <span className="font-mono text-xs text-muted">
              {selected.length === 0
                ? "Tap logged foods to pick ingredients"
                : `${selected.length} selected`}
              <span className="hidden md:inline"> · shift-click for a range</span>
            </span>
            <span className="flex gap-1.5">
              <button onClick={stopSelecting} className="min-h-[44px] bg-raised px-3 font-mono text-xs text-muted">
                Cancel
              </button>
              <button
                disabled={selected.length === 0}
                onClick={buildFromSelection}
                className="btn-primary min-h-[44px] px-4 text-sm disabled:opacity-40"
              >
                Create meal
              </button>
            </span>
          </div>
        </div>
      )}

      {mealDraft && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-bg">
          <div className="mx-auto max-w-2xl px-4 py-5 pb-16">
            <div className="mb-3">
              <div className="plaque">From your diary</div>
              <h2 className="font-display text-2xl font-bold tracking-tight">New meal</h2>
            </div>
            <MealBuilder
              initialName={mealDraft.name}
              initialItems={mealDraft.items}
              mode={mode}
              onSaved={() => setMealDraft(null)}
              onCancel={() => setMealDraft(null)}
            />
          </div>
        </div>
      )}

      {dayText && day.data && (
        <DayReview
          text={dayText}
          date={date}
          slot={slotForNow(slotList)}
          slots={day.data.slotList.filter((s) => s.permanent).map((s) => s.name)}
          onClose={() => setDayText(null)}
          onDone={() => {
            setDayText(null);
            refresh();
          }}
        />
      )}

      {adding && (
        <AddSheet
          slot={adding.slot}
          start={adding.start}
          initialFiles={adding.files}
          slots={slotList.map((s) => s.name)}
          date={date}
          onClose={() => setAdding(null)}
          onDone={() => {
            setAdding(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
