import { and, eq, gte, lte } from "drizzle-orm";
import { db } from "../db/client";
import { diaryEntries, mealItems, meals, type DiaryEntry, type Goal } from "../db/schema";
import { kcalFromMacros, per100, round1, type Slot } from "../../shared/nutrition";
import { bumpUsage, getFood } from "./foods";
import { getGoals } from "./goals";
import { listSlots, validateSlot } from "./slots";
import { deleteScanPhoto, photosAmong } from "./photos";
import { epochForLocalTime, localTimeOfDay, today } from "./settings";

export interface LogFoodInput {
  foodId: number;
  quantityG?: number;
  serving?: { name: string; count?: number };
  slot: Slot;
  date?: string;
  /**
   * Log this entry as part of a group — a saved meal, or the several components
   * of one photo scan. Every entry sharing the id draws as one block in the
   * diary; `mealName` is the label, snapshotted here so it never changes later.
   */
  mealLogId?: string;
  mealName?: string;
  /** Local wall-clock "HH:MM" to stamp the entry at; defaults to right now. */
  time?: string;
  /** The food's numbers are an AI estimate (photo scan, AI guess): tag the entry. */
  aiEstimate?: boolean;
}

function resolveQuantity(input: LogFoodInput, servings: { name: string; grams: number }[]): number {
  if (input.quantityG != null) return input.quantityG;
  if (input.serving) {
    const match = servings.find(
      (s) => s.name.toLowerCase() === input.serving!.name.toLowerCase(),
    );
    if (!match)
      throw new Error(
        `no serving named "${input.serving.name}"; available: ${
          servings.map((s) => s.name).join(", ") || "none — pass quantityG in grams"
        }`,
      );
    return match.grams * (input.serving.count ?? 1);
  }
  throw new Error("provide quantityG (grams) or a serving name");
}

export function logFood(input: LogFoodInput): DiaryEntry {
  const food = getFood(input.foodId);
  if (!food) throw new Error(`no food with id ${input.foodId}; use search_foods first`);
  const quantityG = resolveQuantity(input, food.servings);
  const date = input.date ?? today();
  const entry = db
    .insert(diaryEntries)
    .values({
      date,
      slot: validateSlot(input.slot),
      kind: "food",
      foodId: food.id,
      mealLogId: input.mealLogId ?? null,
      mealName: input.mealLogId ? (input.mealName ?? null) : null,
      quantityG,
      energyKcal: per100(food.energyKcal, quantityG),
      proteinG: per100(food.proteinG, quantityG),
      carbsG: per100(food.carbsG, quantityG),
      fatG: per100(food.fatG, quantityG),
      satFatG: per100(food.satFatG, quantityG),
      sugarsG: per100(food.sugarsG, quantityG),
      fibreG: per100(food.fibreG, quantityG),
      sodiumMg: per100(food.sodiumMg, quantityG),
      aiEstimate: input.aiEstimate ? 1 : 0,
      loggedAt: input.time ? epochForLocalTime(date, input.time) : Date.now(),
    })
    .returning()
    .get();
  bumpUsage(food.id);
  return entry;
}

export interface LogQuickInput {
  proteinG: number;
  carbsG: number;
  fatG: number;
  energyKcal?: number;
  label?: string;
  slot: Slot;
  date?: string;
  /** Local wall-clock "HH:MM" to stamp the entry at; defaults to right now. */
  time?: string;
  /** Macros came from "Fill with AI": tag the entry. */
  aiEstimate?: boolean;
}

export function logQuick(input: LogQuickInput): DiaryEntry {
  const date = input.date ?? today();
  return db
    .insert(diaryEntries)
    .values({
      date,
      slot: validateSlot(input.slot),
      kind: "quick",
      label: input.label ?? null,
      aiEstimate: input.aiEstimate ? 1 : 0,
      energyKcal:
        input.energyKcal ??
        round1(kcalFromMacros(input.proteinG, input.carbsG, input.fatG)),
      proteinG: input.proteinG,
      carbsG: input.carbsG,
      fatG: input.fatG,
      loggedAt: input.time ? epochForLocalTime(date, input.time) : Date.now(),
    })
    .returning()
    .get();
}

export function logMeal(
  mealId: number,
  slot: Slot,
  date?: string,
  scale = 1,
): DiaryEntry[] {
  const meal = db.select().from(meals).where(eq(meals.id, mealId)).get();
  if (!meal || meal.isDeleted)
    throw new Error(`no meal with id ${mealId}; use list_meals`);
  const items = db.select().from(mealItems).where(eq(mealItems.mealId, mealId)).all();
  if (items.length === 0) throw new Error(`meal "${meal.name}" has no items`);
  const mealLogId = crypto.randomUUID();
  return items.map((item) =>
    logFood({
      foodId: item.foodId,
      quantityG: round1(item.quantityG * scale),
      slot,
      date,
      mealLogId,
      mealName: meal.name,
    }),
  );
}

export interface UpdateEntryInput {
  quantityG?: number;
  slot?: Slot;
  date?: string;
  label?: string;
  /** New local wall-clock "HH:MM" for the entry, on its (possibly new) date. */
  time?: string;
}

export function updateEntry(id: number, patch: UpdateEntryInput): DiaryEntry {
  const entry = db.select().from(diaryEntries).where(eq(diaryEntries.id, id)).get();
  if (!entry) throw new Error(`no diary entry with id ${id}`);
  const set: Partial<DiaryEntry> = {};
  if (patch.slot) set.slot = validateSlot(patch.slot);
  if (patch.date) set.date = patch.date;
  if (patch.label !== undefined) set.label = patch.label;
  if (patch.time) set.loggedAt = epochForLocalTime(patch.date ?? entry.date, patch.time);
  if (patch.quantityG != null) {
    if (entry.kind !== "food" || entry.quantityG == null || entry.foodId == null)
      throw new Error("quantity only applies to food entries");
    // Rescale the existing snapshot rather than re-reading the food row, so
    // history stays consistent even if the food has since changed.
    const ratio = patch.quantityG / entry.quantityG;
    set.quantityG = patch.quantityG;
    set.energyKcal = round1(entry.energyKcal * ratio);
    set.proteinG = round1(entry.proteinG * ratio);
    set.carbsG = round1(entry.carbsG * ratio);
    set.fatG = round1(entry.fatG * ratio);
    set.satFatG = entry.satFatG === null ? null : round1(entry.satFatG * ratio);
    set.sugarsG = entry.sugarsG === null ? null : round1(entry.sugarsG * ratio);
    set.fibreG = entry.fibreG === null ? null : round1(entry.fibreG * ratio);
    set.sodiumMg = entry.sodiumMg === null ? null : round1(entry.sodiumMg * ratio);
  }
  return db
    .update(diaryEntries)
    .set(set)
    .where(eq(diaryEntries.id, id))
    .returning()
    .get();
}

export function deleteEntry(id: number) {
  const existing = db.select().from(diaryEntries).where(eq(diaryEntries.id, id)).get();
  if (!existing) throw new Error(`no diary entry with id ${id}`);
  db.delete(diaryEntries).where(eq(diaryEntries.id, id)).run();
  // Picking a group apart row by row ends the same way as deleting it whole:
  // once the last entry is gone there's nothing for its photo to belong to.
  if (existing.mealLogId && isMealLogEmpty(existing.mealLogId))
    deleteScanPhoto(existing.mealLogId);
}

function isMealLogEmpty(mealLogId: string): boolean {
  return !db
    .select({ id: diaryEntries.id })
    .from(diaryEntries)
    .where(eq(diaryEntries.mealLogId, mealLogId))
    .limit(1)
    .get();
}

/**
 * Remove every entry logged together — a saved meal or one photo scan — in one
 * go. The diary shows them as a unit, so they come out as a unit, photo and
 * all. Returns how many went.
 */
export function deleteMealLog(mealLogId: string): number {
  const rows = db
    .select()
    .from(diaryEntries)
    .where(eq(diaryEntries.mealLogId, mealLogId))
    .all();
  if (rows.length === 0)
    throw new Error(`no logged meal with mealLogId ${mealLogId}; get the day first`);
  db.delete(diaryEntries).where(eq(diaryEntries.mealLogId, mealLogId)).run();
  deleteScanPhoto(mealLogId);
  return rows.length;
}

export interface DayTotals {
  energyKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  satFatG: number;
  sugarsG: number;
  fibreG: number;
  sodiumMg: number;
}

/** A diary row plus the food's display name, resolved for read paths only. */
export interface EntryWithFood extends DiaryEntry {
  foodName: string | null;
  brand: string | null;
  /** `loggedAt` as local wall-clock "HH:MM" — the timeline view positions by it. */
  time: string;
}

function withFoodNames(entries: DiaryEntry[]): EntryWithFood[] {
  const cache = new Map<number, { name: string; brand: string | null } | null>();
  return entries.map((e) => {
    const time = localTimeOfDay(e.loggedAt);
    if (e.foodId == null) return { ...e, foodName: null, brand: null, time };
    if (!cache.has(e.foodId)) {
      const f = getFood(e.foodId);
      cache.set(e.foodId, f ? { name: f.name, brand: f.brand } : null);
    }
    const f = cache.get(e.foodId);
    return { ...e, foodName: f?.name ?? null, brand: f?.brand ?? null, time };
  });
}

export interface DaySummary {
  date: string;
  /** Sections to render, in order: permanent slots plus any one-off slot used that day. */
  slotList: { id: number; name: string; permanent: boolean }[];
  slots: Record<Slot, EntryWithFood[]>;
  /** mealLogIds on this day that have a saved scan photo to show. */
  photoLogIds: string[];
  totals: DayTotals;
  slotTotals: Record<Slot, DayTotals>;
  goals: Goal | null;
  remaining: { energyKcal: number; proteinG: number | null; carbsG: number | null; fatG: number | null } | null;
}

export function entriesForRange(start: string, end: string): DiaryEntry[] {
  return db
    .select()
    .from(diaryEntries)
    .where(and(gte(diaryEntries.date, start), lte(diaryEntries.date, end)))
    .all();
}

export function sumEntries(entries: DiaryEntry[]): DayTotals {
  const t: DayTotals = { energyKcal: 0, proteinG: 0, carbsG: 0, fatG: 0, satFatG: 0, sugarsG: 0, fibreG: 0, sodiumMg: 0 };
  for (const e of entries) {
    t.energyKcal += e.energyKcal;
    t.proteinG += e.proteinG;
    t.carbsG += e.carbsG;
    t.fatG += e.fatG;
    t.satFatG += e.satFatG ?? 0;
    t.sugarsG += e.sugarsG ?? 0;
    t.fibreG += e.fibreG ?? 0;
    t.sodiumMg += e.sodiumMg ?? 0;
  }
  for (const k of Object.keys(t) as (keyof DayTotals)[]) t[k] = round1(t[k]);
  return t;
}

export function getDay(date?: string): DaySummary {
  const d = date ?? today();
  const entries = entriesForRange(d, d);
  const defined = listSlots();
  const used = new Set(entries.map((e) => e.slot));
  const slotList = defined
    .filter((s) => s.permanent === 1 || used.has(s.name))
    .map((s) => ({ id: s.id, name: s.name, permanent: s.permanent === 1 }));
  // Entries in a since-deleted section still need a home on their day.
  for (const name of used)
    if (!slotList.some((s) => s.name === name))
      slotList.push({ id: -1, name, permanent: false });
  const slots = Object.fromEntries(slotList.map((s) => [s.name, [] as EntryWithFood[]])) as Record<Slot, EntryWithFood[]>;
  for (const e of withFoodNames(entries)) slots[e.slot]!.push(e);
  const totals = sumEntries(entries);
  const slotTotals = Object.fromEntries(
    slotList.map((s) => [s.name, sumEntries(slots[s.name]!)]),
  ) as Record<Slot, DayTotals>;
  const g = getGoals(d);
  return {
    date: d,
    slotList,
    slots,
    photoLogIds: photosAmong([
      ...new Set(entries.flatMap((e) => (e.mealLogId ? [e.mealLogId] : []))),
    ]),
    totals,
    slotTotals,
    goals: g,
    remaining: g
      ? {
          energyKcal: round1(g.energyKcal - totals.energyKcal),
          proteinG: g.proteinG === null ? null : round1(g.proteinG - totals.proteinG),
          carbsG: g.carbsG === null ? null : round1(g.carbsG - totals.carbsG),
          fatG: g.fatG === null ? null : round1(g.fatG - totals.fatG),
        }
      : null,
  };
}
