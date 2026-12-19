import { beforeAll, describe, expect, test } from "bun:test";

process.env.DB_PATH = `${process.env.TMPDIR ?? "/tmp"}/macroloft-test-${Date.now()}.db`;

const { db } = await import("../db/client");
const { ensureFts } = await import("../db/fts");
const { migrate } = await import("drizzle-orm/bun-sqlite/migrator");
const foods = await import("./foods");
const diary = await import("./diary");
const mealsSvc = await import("./meals");
const goalsSvc = await import("./goals");
const weight = await import("./weight");
const insights = await import("./insights");
const pepsi = await import("./pepsi");
const photos = await import("./photos");
const settings = await import("./settings");
const { kcalFromMacros } = await import("../../shared/nutrition");

beforeAll(() => {
  migrate(db, { migrationsFolder: `${import.meta.dir}/../../../drizzle` });
  ensureFts();
});

describe("nutrition math", () => {
  test("atwater factors", () => {
    expect(kcalFromMacros(10, 20, 5)).toBe(10 * 4 + 20 * 4 + 5 * 9);
  });
});

describe("foods", () => {
  test("create custom food computes kcal from macros", () => {
    const f = foods.createCustomFood({
      name: "Whey Scoop",
      proteinG: 80,
      carbsG: 5,
      fatG: 6,
      servings: [{ name: "1 scoop", grams: 30 }],
    });
    expect(f.energyKcal).toBe(80 * 4 + 5 * 4 + 6 * 9);
    expect(f.servings).toHaveLength(1);
  });

  test("addServing works on any food and rejects duplicate names", () => {
    const whey = foods.searchFoods("whey scoop")[0]!;
    const updated = foods.addServing(whey.id, "1 heap", 45);
    expect(updated.servings.map((s) => s.name)).toContain("1 heap");
    expect(() => foods.addServing(whey.id, "1 HEAP", 45)).toThrow(/already has a serving/);
    // logging by the new serving name resolves grams
    const e = diary.logFood({ foodId: whey.id, serving: { name: "1 heap" }, slot: "lunch", date: "2026-07-05" });
    expect(e.quantityG).toBe(45);
  });

  test("fts search finds by partial name", () => {
    const hits = foods.searchFoods("whey sc");
    expect(hits.map((h) => h.name)).toContain("Whey Scoop");
  });

  test("search matches across a brand's spacing", () => {
    // OFF carries the same brand as both "Sun Rice" and "SunRice"; a run-together
    // query must reach either spelling.
    foods.createCustomFood({ name: "Jasmine Rice", brand: "Sun Rice", proteinG: 4, carbsG: 42, fatG: 1 });
    const hits = foods.searchFoods("sunrice jasmine");
    expect(hits.map((h) => h.brand)).toContain("Sun Rice");
  });

  test("search collapses duplicate name+brand rows", () => {
    const { sqlite } = require("../db/client");
    for (let i = 0; i < 3; i++)
      sqlite.run(
        `INSERT INTO foods (source, source_id, name, brand, energy_kcal, protein_g, fat_g, carbs_g, created_at, updated_at)
         VALUES ('off','DUP${i}','Duplicated Yoghurt','Dupebrand',100,10,1,10,0,0)`,
      );
    const hits = foods.searchFoods("duplicated yoghurt");
    expect(hits.filter((h) => h.name === "Duplicated Yoghurt")).toHaveLength(1);
  });

  test("non-custom foods are read-only", () => {
    // simulate an imported food
    const { sqlite } = require("../db/client");
    sqlite.run(
      `INSERT INTO foods (source, source_id, name, energy_kcal, protein_g, fat_g, carbs_g, created_at, updated_at)
       VALUES ('afcd','TEST1','Test Import Food',100,10,1,10,0,0)`,
    );
    const imported = foods.searchFoods("test import")[0]!;
    expect(() => foods.updateCustomFood(imported.id, { name: "nope" })).toThrow(/read-only/);
    expect(() => foods.deleteCustomFood(imported.id)).toThrow(/cannot be deleted/);
  });
});

describe("diary", () => {
  test("log by serving name snapshots scaled nutrients", () => {
    const whey = foods.searchFoods("whey scoop")[0]!;
    const entry = diary.logFood({
      foodId: whey.id,
      serving: { name: "1 scoop", count: 2 },
      slot: "breakfast",
      date: "2026-07-01",
    });
    expect(entry.quantityG).toBe(60);
    expect(entry.proteinG).toBeCloseTo(48, 1); // 80g/100g * 60g
  });

  test("unknown serving name errors helpfully", () => {
    const whey = foods.searchFoods("whey scoop")[0]!;
    expect(() =>
      diary.logFood({ foodId: whey.id, serving: { name: "1 cup" }, slot: "lunch" }),
    ).toThrow(/1 scoop/);
  });

  test("quick entry auto-computes kcal", () => {
    const e = diary.logQuick({
      proteinG: 30,
      carbsG: 40,
      fatG: 10,
      slot: "lunch",
      date: "2026-07-01",
    });
    expect(e.energyKcal).toBe(30 * 4 + 40 * 4 + 10 * 9);
  });

  test("quantity edit rescales the snapshot, not the food", () => {
    const whey = foods.searchFoods("whey scoop")[0]!;
    const e = diary.logFood({ foodId: whey.id, quantityG: 100, slot: "dinner", date: "2026-07-02" });
    const updated = diary.updateEntry(e.id, { quantityG: 50 });
    expect(updated.proteinG).toBeCloseTo(40, 1);
    expect(updated.energyKcal).toBeCloseTo(e.energyKcal / 2, 1);
  });

  test("getDay groups by slot and computes remaining vs goals", () => {
    goalsSvc.setGoals({ energyKcal: 2000, proteinG: 150, effectiveDate: "2026-06-01" });
    const day = diary.getDay("2026-07-01");
    expect(day.slots.breakfast!.length).toBe(1);
    expect(day.slots.lunch!.length).toBe(1);
    expect(day.remaining!.energyKcal).toBeCloseTo(2000 - day.totals.energyKcal, 1);
  });

  test("getDay carries per-slot totals and food names", () => {
    const day = diary.getDay("2026-07-01");
    expect(day.slots.breakfast![0]!.foodName).toBe("Whey Scoop");
    expect(day.slotTotals.breakfast!.energyKcal).toBeCloseTo(
      day.slots.breakfast![0]!.energyKcal,
      1,
    );
    expect(day.slotTotals.snacks!.energyKcal).toBe(0);
  });

  test("recent foods return the last quantity used, newest first", () => {
    const whey = foods.searchFoods("whey scoop")[0]!;
    diary.logFood({ foodId: whey.id, quantityG: 45, slot: "snacks", date: "2026-07-03" });
    const recent = foods.recentFoods(10);
    expect(recent[0]!.food.id).toBe(whey.id);
    expect(recent[0]!.lastQuantityG).toBe(45);
    expect(recent[0]!.timesLogged).toBeGreaterThan(1);
    // slot-scoped recents only see that slot's history
    expect(foods.recentFoods(10, "snacks")[0]!.lastQuantityG).toBe(45);
  });
});

describe("diary sections (slots)", () => {
  const slots = require("./slots") as typeof import("./slots");

  test("defaults are seeded in order", () => {
    expect(slots.listSlots().map((s) => s.name)).toEqual([
      "breakfast",
      "lunch",
      "dinner",
      "snacks",
    ]);
  });

  test("logging to an unknown section lists the valid ones", () => {
    const whey = foods.searchFoods("whey scoop")[0]!;
    expect(() =>
      diary.logFood({ foodId: whey.id, quantityG: 30, slot: "elevenses", date: "2026-07-04" }),
    ).toThrow(/breakfast, lunch, dinner, snacks/);
  });

  test("permanent custom section appears on every day; one-off only when used", () => {
    slots.createSlot("drinks", true);
    slots.createSlot("cheat", false);
    const empty = diary.getDay("2026-07-10");
    expect(empty.slotList.map((s) => s.name)).toContain("drinks");
    expect(empty.slotList.map((s) => s.name)).not.toContain("cheat");
    const whey = foods.searchFoods("whey scoop")[0]!;
    diary.logFood({ foodId: whey.id, quantityG: 30, slot: "cheat", date: "2026-07-10" });
    const used = diary.getDay("2026-07-10");
    expect(used.slotList.map((s) => s.name)).toContain("cheat");
    expect(used.slots.cheat!.length).toBe(1);
  });

  test("slot names are matched case-insensitively and canonicalised", () => {
    const whey = foods.searchFoods("whey scoop")[0]!;
    const e = diary.logFood({ foodId: whey.id, quantityG: 30, slot: "Drinks", date: "2026-07-10" });
    expect(e.slot).toBe("drinks");
  });

  test("moving an entry to another section", () => {
    const whey = foods.searchFoods("whey scoop")[0]!;
    const e = diary.logFood({ foodId: whey.id, quantityG: 30, slot: "lunch", date: "2026-07-11" });
    const moved = diary.updateEntry(e.id, { slot: "dinner" });
    expect(moved.slot).toBe("dinner");
    expect(moved.energyKcal).toBe(e.energyKcal);
  });

  test("deleting a section in use is refused; empty one deletes", () => {
    const cheat = slots.listSlots().find((s) => s.name === "cheat")!;
    expect(() => slots.deleteSlot(cheat.id)).toThrow(/entr/);
    const spare = slots.createSlot("spare", true);
    slots.deleteSlot(spare.id);
    expect(slots.listSlots().map((s) => s.name)).not.toContain("spare");
  });

  test("duplicate section names are rejected", () => {
    expect(() => slots.createSlot("Drinks")).toThrow(/already exists/);
  });

  test("custom sections move anywhere; breakfast/lunch/dinner keep their order", () => {
    const names = () => slots.listSlots().map((s) => s.name);
    const id = (n: string) => slots.listSlots().find((s) => s.name === n)!.id;
    // drinks: below dinner, above snacks
    slots.moveSlot(id("drinks"), id("snacks"), "before");
    expect(names().slice(0, 5)).toEqual(["breakfast", "lunch", "dinner", "drinks", "snacks"]);
    // between breakfast and lunch, by name (the MCP form)
    slots.moveSlotByName("Drinks", { after: "breakfast" });
    expect(names().slice(0, 3)).toEqual(["breakfast", "drinks", "lunch"]);
    // above breakfast is fine too
    slots.moveSlotByName("drinks", { before: "breakfast" });
    expect(names()[0]).toBe("drinks");
    // positions are renumbered densely
    expect(slots.listSlots().map((s) => s.position)).toEqual(names().map((_, i) => i));
    // the core three can't pass each other
    expect(() => slots.moveSlotByName("dinner", { before: "lunch" })).toThrow(/keep their order/);
    expect(() => slots.moveSlotByName("breakfast", { after: "dinner" })).toThrow(/keep their order/);
    expect(() => slots.moveSlotByName("drinks", {})).toThrow(/exactly one/);
    // getDay follows the new order
    expect(diary.getDay("2026-07-12").slotList[0]!.name).toBe("drinks");
  });
});

describe("meals", () => {
  test("create, log with scale, entries share meal_log_id", () => {
    const whey = foods.searchFoods("whey scoop")[0]!;
    const meal = mealsSvc.createMeal("Shake", [{ foodId: whey.id, quantityG: 60 }]);
    expect(meal.totals.proteinG).toBeCloseTo(48, 1);
    const entries = diary.logMeal(meal.id, "snacks", "2026-07-03", 0.5);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.quantityG).toBe(30);
    expect(entries[0]!.mealLogId).toBeTruthy();
    // The name is snapshotted so the diary can group and label the rows.
    expect(entries[0]!.mealName).toBe("Shake");
    const logged = diary.getDay("2026-07-03").slots.snacks!.find((e) => e.id === entries[0]!.id);
    expect(logged!.mealName).toBe("Shake");
  });

  test("a logged meal can be deleted from the diary in one call", () => {
    const whey = foods.searchFoods("whey scoop")[0]!;
    const meal = mealsSvc.createMeal("Double", [
      { foodId: whey.id, quantityG: 30 },
      { foodId: whey.id, quantityG: 60 },
    ]);
    const entries = diary.logMeal(meal.id, "snacks", "2026-07-06");
    diary.logQuick({ proteinG: 5, carbsG: 5, fatG: 5, slot: "snacks", date: "2026-07-06" });
    expect(diary.deleteMealLog(entries[0]!.mealLogId!)).toBe(2);
    // The meal's rows go; anything else logged that day stays.
    expect(diary.getDay("2026-07-06").slots.snacks).toHaveLength(1);
    expect(() => diary.deleteMealLog(entries[0]!.mealLogId!)).toThrow(/no logged meal/);
  });

  test("renaming a meal leaves already-logged entries alone", () => {
    const whey = foods.searchFoods("whey scoop")[0]!;
    const meal = mealsSvc.createMeal("Pre-gym", [{ foodId: whey.id, quantityG: 30 }]);
    const [entry] = diary.logMeal(meal.id, "snacks", "2026-07-04");
    mealsSvc.updateMeal(meal.id, { name: "Post-gym" });
    const logged = diary.getDay("2026-07-04").slots.snacks!.find((e) => e.id === entry!.id);
    expect(logged!.mealName).toBe("Pre-gym");
  });
});

describe("photo scans", () => {
  // A 1x1 JPEG's worth of bytes is enough — the service only stores them.
  const IMAGE = Buffer.from("hello-photo").toString("base64");

  // What PhotoReview does: one entry per component, all under one group id.
  const logScan = (mealLogId: string, date: string) => {
    const whey = foods.searchFoods("whey scoop")[0]!;
    return [40, 25].map((quantityG) =>
      diary.logFood({
        foodId: whey.id,
        quantityG,
        slot: "snacks",
        date,
        mealLogId,
        mealName: "Slice of cake",
      }),
    );
  };

  test("items logged with a shared id group like a meal does", () => {
    const entries = logScan("scan-1", "2026-07-20");
    expect(entries.every((e) => e.mealLogId === "scan-1")).toBe(true);
    expect(entries[0]!.mealName).toBe("Slice of cake");
    const day = diary.getDay("2026-07-20");
    expect(day.slots.snacks!.every((e) => e.mealLogId === "scan-1")).toBe(true);
  });

  test("a photo is filed under its group and listed on the day", () => {
    logScan("scan-2", "2026-07-21");
    const meta = photos.saveScanPhoto({
      mealLogId: "scan-2",
      imageBase64: IMAGE,
      mimeType: "image/jpeg",
      date: "2026-07-21",
    });
    expect(meta.bytes).toBe(11);
    expect(photos.getScanPhoto("scan-2")!.mimeType).toBe("image/jpeg");
    expect(diary.getDay("2026-07-21").photoLogIds).toEqual(["scan-2"]);
    expect(diary.getDay("2026-07-20").photoLogIds).toEqual([]);
  });

  test("a data: URL prefix is accepted and oversized photos are refused", () => {
    photos.saveScanPhoto({
      mealLogId: "scan-3",
      imageBase64: `data:image/jpeg;base64,${IMAGE}`,
      mimeType: "image/jpeg",
    });
    expect(photos.getScanPhoto("scan-3")!.data.length).toBe(11);
    expect(() =>
      photos.saveScanPhoto({
        mealLogId: "scan-3",
        imageBase64: Buffer.alloc(5 * 1024 * 1024).toString("base64"),
        mimeType: "image/jpeg",
      }),
    ).toThrow(/limit is 4 MB/);
  });

  test("a scan moved to another day takes its photo along", () => {
    const entries = logScan("scan-6", "2026-07-24");
    photos.saveScanPhoto({ mealLogId: "scan-6", imageBase64: IMAGE, mimeType: "image/jpeg", date: "2026-07-24" });
    for (const e of entries) diary.updateEntry(e.id, { date: "2026-07-25" });
    expect(diary.getDay("2026-07-24").photoLogIds).toEqual([]);
    expect(diary.getDay("2026-07-25").photoLogIds).toEqual(["scan-6"]);
  });

  test("deleting the group takes its photo with it", () => {
    logScan("scan-4", "2026-07-22");
    photos.saveScanPhoto({ mealLogId: "scan-4", imageBase64: IMAGE, mimeType: "image/jpeg", date: "2026-07-22" });
    expect(diary.deleteMealLog("scan-4")).toBe(2);
    expect(photos.getScanPhoto("scan-4")).toBeNull();
  });

  test("the photo survives until the last entry of its group is gone", () => {
    const entries = logScan("scan-5", "2026-07-23");
    photos.saveScanPhoto({ mealLogId: "scan-5", imageBase64: IMAGE, mimeType: "image/jpeg", date: "2026-07-23" });
    diary.deleteEntry(entries[0]!.id);
    expect(photos.getScanPhoto("scan-5")).not.toBeNull();
    diary.deleteEntry(entries[1]!.id);
    expect(photos.getScanPhoto("scan-5")).toBeNull();
  });
});

describe("goals history", () => {
  test("dated goals: past dates keep old targets", () => {
    goalsSvc.setGoals({ energyKcal: 1800, effectiveDate: "2026-07-10" });
    expect(goalsSvc.getGoals("2026-07-05")!.energyKcal).toBe(2000);
    expect(goalsSvc.getGoals("2026-07-15")!.energyKcal).toBe(1800);
    // carried over from previous goal row
    expect(goalsSvc.getGoals("2026-07-15")!.proteinG).toBe(150);
  });
});

describe("weight", () => {
  test("same-day log upserts; trend is 7-day moving average", () => {
    weight.logWeight(90, "2026-07-01");
    weight.logWeight(89, "2026-07-01"); // overwrite
    weight.logWeight(88, "2026-07-02");
    const h = weight.getWeightHistory("2026-07-01", "2026-07-02");
    expect(h.entries).toHaveLength(2);
    expect(h.entries[0]!.weightKg).toBe(89);
    expect(h.entries[1]!.trendKg).toBeCloseTo(88.5, 1);
    expect(h.changeOverRangeKg).toBeCloseTo(-1, 1);
  });
});

describe("pepsi max tally", () => {
  test("counts per day, sums all-time, floors at zero", () => {
    pepsi.addPepsi(1, "2026-07-10");
    pepsi.addPepsi(2, "2026-07-10");
    const s = pepsi.addPepsi(1, "2026-07-11");
    expect(s.count).toBe(1);
    expect(s.total).toBe(4);
    expect(s.days).toBe(2);
    expect(s.best).toEqual({ date: "2026-07-10", count: 3 });
    // two days in a row, ending on the day asked about
    expect(s.streak).toBe(2);

    // taking one back off an empty day can't go negative, and an emptied day
    // stops counting as a day with a can
    const back = pepsi.addPepsi(-1, "2026-07-11");
    expect(back.count).toBe(0);
    expect(back.days).toBe(1);
    expect(back.streak).toBe(0);
    expect(pepsi.addPepsi(-1, "2026-07-11").count).toBe(0);
    expect(pepsi.getPepsiStats("2026-07-10").count).toBe(3);
  });
});

describe("insights", () => {
  test("summary aggregates days, split, adherence", () => {
    const s = insights.getSummary("2026-07-01", "2026-07-05");
    expect(s.loggedDays).toBeGreaterThanOrEqual(3);
    expect(s.totalDays).toBe(5);
    const split = s.macroSplit!;
    expect(split.proteinPct + split.carbsPct + split.fatPct).toBeGreaterThanOrEqual(99);
    expect(s.targets!.energyKcal).toBe(2000); // targets active at range end
  });
});

describe("entry times (timeline feature)", () => {
  test("local time <-> epoch round-trips in the configured timezone", () => {
    // Default tz is Australia/Sydney. A wall-clock time resolves to an epoch
    // that reads back as the same "HH:MM".
    const epoch = settings.epochForLocalTime("2026-07-05", "13:37");
    expect(settings.localTimeOfDay(epoch)).toBe("13:37");
  });

  test("logFood honours an explicit time; getDay exposes it", () => {
    const f = foods.createCustomFood({ name: "Timed Snack", proteinG: 5, carbsG: 10, fatG: 2 });
    const e = diary.logFood({
      foodId: f.id,
      quantityG: 100,
      slot: "lunch",
      date: "2026-08-01",
      time: "09:15",
    });
    expect(settings.localTimeOfDay(e.loggedAt)).toBe("09:15");
    const day = diary.getDay("2026-08-01");
    const row = day.slots["lunch"]!.find((x) => x.id === e.id)!;
    expect(row.time).toBe("09:15");
  });

  test("logFood without a time stamps roughly now", () => {
    const f = foods.searchFoods("timed snack")[0]!;
    const before = Date.now();
    const e = diary.logFood({ foodId: f.id, quantityG: 50, slot: "dinner", date: "2026-08-02" });
    expect(e.loggedAt).toBeGreaterThanOrEqual(before);
    expect(e.loggedAt).toBeLessThanOrEqual(Date.now() + 1000);
  });

  test("updateEntry can re-time an existing entry", () => {
    const f = foods.searchFoods("timed snack")[0]!;
    const e = diary.logFood({ foodId: f.id, quantityG: 30, slot: "lunch", date: "2026-08-03", time: "12:00" });
    const updated = diary.updateEntry(e.id, { time: "18:45" });
    expect(settings.localTimeOfDay(updated.loggedAt)).toBe("18:45");
  });
});

describe("listCustomFoods", () => {
  test("lists only your own, live foods, newest first", () => {
    const a = foods.createCustomFood({ name: "Mine A", proteinG: 1, carbsG: 1, fatG: 1 });
    const b = foods.createCustomFood({ name: "Mine B", proteinG: 1, carbsG: 1, fatG: 1 });
    foods.deleteCustomFood(a.id);
    const list = foods.listCustomFoods();
    expect(list.every((f) => f.source === "custom")).toBe(true);
    expect(list.some((f) => f.id === a.id)).toBe(false);
    expect(list.some((f) => f.id === b.id)).toBe(true);
  });
});
