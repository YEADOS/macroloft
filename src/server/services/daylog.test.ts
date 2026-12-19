import { afterEach, beforeAll, describe, expect, test } from "bun:test";

process.env.DB_PATH = `${process.env.TMPDIR ?? "/tmp"}/macroloft-daylog-test-${Date.now()}.db`;

const { db } = await import("../db/client");
const { migrate } = await import("drizzle-orm/bun-sqlite/migrator");
const { ensureFts } = await import("../db/fts");
const config = await import("./ai/config");
const foods = await import("./foods");
const diary = await import("./diary");
const mealsSvc = await import("./meals");
const daylog = await import("./daylog");
const weight = await import("./weight");

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Fake the model's reply and capture the prompt it was sent. */
function reply(body: unknown) {
  const prompts: string[] = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    prompts.push(JSON.parse(init.body as string).messages[0].content[0].text);
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(body) } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return prompts;
}

const DATE = "2026-12-19";
let lamb: number, wrap: number, lcm: number, rice: number, mealId: number;

beforeAll(() => {
  migrate(db, { migrationsFolder: `${import.meta.dir}/../../../drizzle` });
  ensureFts();
  config.setAiConfig({ enabled: true, provider: "openai-compatible", baseUrl: "http://x/v1", model: "m", apiKey: "k" });
  lamb = foods.createCustomFood({ name: "Lamb Strips", brand: "Coles", proteinG: 16, carbsG: 9, fatG: 8 }).id;
  wrap = foods.createCustomFood({
    name: "Carb Balance Wraps",
    proteinG: 13,
    carbsG: 9,
    fatG: 5,
    servings: [{ name: "1 wrap", grams: 48 }],
  }).id;
  lcm = foods.createCustomFood({ name: "LCM Bar", proteinG: 3, carbsG: 74, fatG: 15 }).id;
  rice = foods.createCustomFood({ name: "Jasmine Rice", proteinG: 7, carbsG: 79, fatG: 0 }).id;
  // History on an earlier day: these become the "your food" matches with last amounts.
  diary.logFood({ foodId: lamb, quantityG: 250, slot: "dinner", date: "2026-12-18" });
  diary.logFood({ foodId: lcm, quantityG: 22, slot: "snacks", date: "2026-12-18" });
  diary.logFood({ foodId: wrap, quantityG: 96, slot: "dinner", date: "2026-12-18" });
  diary.logFood({ foodId: rice, quantityG: 60, slot: "dinner", date: "2026-12-18" });
  // Rice is already in today's dinner.
  diary.logFood({ foodId: rice, quantityG: 60, slot: "dinner", date: DATE });
  mealId = mealsSvc.createMeal("Beef n Rice", [{ foodId: rice, quantityG: 60 }]).id;
});

describe("parseDay", () => {
  test("matches history, resolves amounts, carries sections, flags duplicates and guesses", async () => {
    const prompts = reply({
      items: [
        { text: "lamb strips for lunch", slot: "lunch", foodId: lamb, name: "lamb strips" },
        { text: "two balance wraps", slot: null, foodId: wrap, name: "wraps", count: 2, unit: "wrap" },
        { text: "an LCM bar", slot: null, foodId: lcm, name: "LCM bar" },
        { text: "pringles", slot: "snacks", slotSaid: false, foodId: lcm, name: "guessed snack" },
        { text: "rice with dinner", slot: "Dinner", foodId: rice, name: "rice" },
        { text: "a muesli slice", slot: null, name: "muesli slice", estimate: { proteinG: 7, carbsG: 60, fatG: 18, portionG: 40 } },
        { text: "beef n rice", slot: "breakfast", mealId, name: "Beef n Rice" },
        { text: "a mystery", slot: null, name: "mystery" },
      ],
    });
    const out = await daylog.parseDay("…", DATE, "snacks");
    // The model is shown their foods and meals by id.
    expect(prompts[0]).toContain(`${lamb}: Lamb Strips · Coles · 250 g`);
    expect(prompts[0]).toContain(`${mealId}: Beef n Rice`);

    const [l, w, bar, guessed, r, slice, meal] = out.items;
    // A guessed section is used but flagged, and doesn't carry forward.
    expect(guessed).toMatchObject({ slot: "snacks", slotInferred: true });
    expect(l).toMatchObject({ source: "history", slot: "lunch", slotInferred: false, quantityG: 250, lastAmount: true });
    expect(w).toMatchObject({ slot: "lunch", slotInferred: true, quantityG: 96, amountNote: "2 × 48 g" });
    // No section said: it follows lunch, and says so.
    expect(bar).toMatchObject({ slot: "lunch", slotInferred: true, quantityG: 22 });
    // "Dinner" snaps to the real section; rice is already there today.
    expect(r).toMatchObject({ slot: "dinner", duplicate: true });
    expect(slice).toMatchObject({ source: "ai", slot: "dinner", quantityG: 40 });
    expect(slice!.estimate!.energyKcal).toBe(7 * 4 + 60 * 4 + 18 * 9);
    expect(meal).toMatchObject({ source: "meal", slot: "breakfast", mealId });
    expect(out.dropped).toEqual(["mystery"]);
  });

  test("ignores a foodId that isn't in their history", async () => {
    reply({ items: [{ slot: null, foodId: 999999, name: "ghost", estimate: { proteinG: 1, carbsG: 1, fatG: 1, portionG: 10 } }] });
    const out = await daylog.parseDay("ghost", DATE, "snacks");
    expect(out.items[0]).toMatchObject({ source: "ai", slot: "snacks", slotInferred: true });
  });
});

describe("weigh-ins", () => {
  test("a weight in the message comes back with today's existing one", async () => {
    weight.logWeight(75.8, DATE);
    reply({ weightKg: 76.04, items: [] });
    const out = await daylog.parseDay("weighed in at 76 kilos", DATE, "snacks");
    expect(out.weighIn).toEqual({ weightKg: 76, existingKg: 75.8 });
    expect(out.items).toEqual([]);
  });

  test("an impossible reading is dropped", async () => {
    reply({ weightKg: 7.6, items: [] });
    expect((await daylog.parseDay("7.6", DATE, "snacks")).weighIn).toBeNull();
  });

  test("a weight alone logs, replacing the day's weigh-in", () => {
    expect(daylog.commitDay(DATE, [], 76.2)).toEqual({ logged: 0, weighedIn: true });
    expect(weight.getWeighIn(DATE)?.weightKg).toBe(76.2);
    expect(() => daylog.commitDay(DATE, [])).toThrow();
  });
});

describe("commitDay", () => {
  test("logs foods, meals and AI guesses (tagged) into their sections", () => {
    const before = diary.getDay(DATE);
    const n = (d: typeof before) => Object.values(d.slots).flat().length;
    const res = daylog.commitDay(DATE, [
      { kind: "food", foodId: lcm, quantityG: 22, slot: "snacks" },
      { kind: "meal", mealId, slot: "breakfast" },
      { kind: "ai", food: { name: "Muesli slice", proteinG: 7, carbsG: 60, fatG: 18 }, quantityG: 40, slot: "dinner" },
    ]);
    expect(res.logged).toBe(3);
    const after = diary.getDay(DATE);
    expect(n(after) - n(before)).toBe(3);
    const guess = after.slots.dinner!.find((e) => e.quantityG === 40);
    expect(guess?.aiEstimate).toBe(1);
    expect(after.slots.snacks!.find((e) => e.foodId === lcm)?.aiEstimate).toBe(0);
  });

  test("rejects an unknown section before writing anything", () => {
    const before = Object.values(diary.getDay(DATE).slots).flat().length;
    expect(() =>
      daylog.commitDay(DATE, [
        { kind: "food", foodId: lcm, quantityG: 22, slot: "snacks" },
        { kind: "food", foodId: lcm, quantityG: 22, slot: "nope" },
      ]),
    ).toThrow();
    expect(Object.values(diary.getDay(DATE).slots).flat().length).toBe(before);
  });
});
