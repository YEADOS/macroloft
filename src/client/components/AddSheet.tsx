import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  apiAddServing,
  apiBarcode,
  apiCreateFood,
  apiEstimatePhoto,
  apiEstimateText,
  apiLogFood,
  apiLogMeal,
  apiLogQuick,
  apiReadLabel,
  useAiConfig,
  useDay,
  useFoodSearch,
  useMeals,
  useRecentFoods,
  useCustomFoods,
  type Food,
  type MealEstimate,
} from "../lib/api";
import { downscaleImage } from "../lib/image";
import { humanDate, kcal, g } from "../lib/format";
import { useWide } from "../lib/useWide";
import BarcodeScanner from "./BarcodeScanner";
import Composer from "./Composer";
import MealBuilder from "./MealBuilder";
import PhotoReview from "./PhotoReview";

type Tab = "search" | "quick" | "photo" | "meals" | "new";
export type AddStart = "search" | "photo" | "describe" | "label" | "barcode";

const sourceTag = { afcd: "AFCD", off: "OFF", custom: "MINE" } as const;

type ListTab = "recent" | "frequent" | "meals" | "mine";
const LIST_TABS: [ListTab, string][] = [
  ["recent", "Recent"],
  ["frequent", "Frequent"],
  ["meals", "Meals"],
  ["mine", "My foods"],
];

function FoodRow({
  food,
  onPick,
  onQuickLog,
  portionG,
  selected = false,
  note,
}: {
  food: Food;
  /** A short mono prefix for the meta line ("75×" in Frequent). */
  note?: string;
  onPick: (f: Food) => void;
  /** Recents: log the last portion again in one tap. */
  onQuickLog?: () => void;
  /** When set (recents), show this portion's energy instead of per-100g. */
  portionG?: number;
  selected?: boolean;
}) {
  const serving = food.servings[0];
  const scale = portionG != null ? portionG / 100 : 1;
  return (
    <div className={`flex items-center gap-2 ${selected ? "shadow-[inset_2px_0_0_var(--accent)]" : ""}`}>
      <button
        onClick={() => onPick(food)}
        className="flex min-h-[56px] min-w-0 flex-1 items-center justify-between gap-3 py-2 pl-2 text-left active:bg-raised md:hover:bg-raised/60"
      >
        <div className="min-w-0">
          <div className="truncate text-sm">{food.name}</div>
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
            <span className="shrink-0 bg-raised px-1 font-mono text-[9.5px] tracking-[0.08em]">{sourceTag[food.source]}</span>
            <span className="truncate">
              {note ? `${note} · ` : ""}
              {food.brand ? `${food.brand} · ` : ""}
              {portionG != null ? `${g(portionG)} g` : serving ? `${serving.name} · per 100 g` : "per 100 g"}
              {` · P ${g(food.proteinG * scale)} · C ${g(food.carbsG * scale)} · F ${g(food.fatG * scale)}`}
            </span>
          </div>
        </div>
        <div className="shrink-0 pr-1 text-right font-mono text-[13px] font-medium leading-tight">
          {kcal(food.energyKcal * scale)}
          <div className="text-[10.5px] font-normal text-muted">kcal</div>
        </div>
      </button>
      {onQuickLog && (
        <button
          onClick={onQuickLog}
          aria-label={`Log ${food.name}, ${g(portionG ?? 100)} g`}
          title={`Log ${g(portionG ?? 100)} g again`}
          className="mr-1 grid h-11 w-11 shrink-0 place-items-center bg-raised text-ink active:bg-strong md:hover:bg-strong"
        >
          <Icon name="plus" className="h-[18px] w-[18px]" />
        </button>
      )}
    </div>
  );
}

const MULTIPLIERS = [0.5, 1, 1.5, 2, 3];
const GRAM_PRESETS = [50, 100, 150, 200, 250];

/**
 * The portion screen. Every control sits on one 44–52 px grid: − amount +, a
 * unit row (grams, the food's servings, + unit), then ×0.5 · ×1 · ×1.5 · ×2 of
 * the starting portion. Below: the kcal, P / C / F tiles, and what's left today.
 */
function QuantityPicker({
  food,
  slot,
  date,
  onLog,
  onBack,
  busy,
  initialGrams,
}: {
  food: Food;
  slot: string;
  date: string;
  onLog: (opts: { quantityG?: number; serving?: { name: string; count: number } }) => void;
  onBack?: () => void;
  busy: boolean;
  /** Portion to pre-fill (from recents); falls back to the food's own serving. */
  initialGrams?: number;
}) {
  // Default to the product's serving when it has one — a packet's own portion
  // is nearly always what you want, and 100 g rarely is.
  const [servings, setServings] = useState(food.servings);
  const [servingIdx, setServingIdx] = useState<number>(
    initialGrams == null && food.servings.length > 0 ? 0 : -1,
  );
  const baseGrams = initialGrams ?? 100;
  const [grams, setGrams] = useState(String(baseGrams));
  const [count, setCount] = useState("1");
  // "+ unit" mini-form
  const [addingServing, setAddingServing] = useState(false);
  const [nsName, setNsName] = useState("");
  const [nsGrams, setNsGrams] = useState("");
  const [nsError, setNsError] = useState<string | null>(null);
  const qc = useQueryClient();
  const day = useDay(date);
  const serving = servingIdx >= 0 ? servings[servingIdx] : undefined;
  const effectiveG = serving ? serving.grams * (Number(count) || 0) : Number(grams) || 0;
  const scale = effectiveG / 100;
  const energy = food.energyKcal * scale;
  const target = day.data?.goals?.energyKcal;
  const leftAfter = target != null && day.data ? target - day.data.totals.energyKcal - energy : null;

  const value = serving ? count : grams;
  const setValue = serving ? setCount : setGrams;
  const step = (dir: 1 | -1) => {
    const cur = Number(value) || 0;
    const next = serving ? Math.max(0.5, cur + dir * 0.5) : Math.max(0, cur + dir * 10);
    setValue(String(Math.round(next * 100) / 100));
  };
  const multiple = (m: number) => (serving ? String(m) : String(Math.round(baseGrams * m * 10) / 10));
  const unitKey = "grid min-h-[44px] place-items-center bg-raised px-1 py-1 text-center font-mono text-[12.5px] leading-tight";
  const on = "text-ink shadow-[inset_0_-2px_0_var(--accent)]";

  return (
    <div>
      {onBack && (
        <button
          onClick={onBack}
          className="-ml-1 mb-1 flex min-h-[40px] items-center gap-1 px-1 font-mono text-xs text-muted active:text-ink md:hover:text-ink"
        >
          <Icon name="left" /> Back to results
        </button>
      )}
      <div className="text-lg font-bold leading-snug tracking-tight">{food.name}</div>
      <div className="mt-0.5 text-xs text-muted">
        <span className="font-mono text-[10px] tracking-[0.08em]">{sourceTag[food.source]}</span>
        {food.brand ? ` · ${food.brand}` : ""} · per 100 g: {kcal(food.energyKcal)} kcal · P {g(food.proteinG)} · C{" "}
        {g(food.carbsG)} · F {g(food.fatG)}
      </div>

      <section className="panel mt-3 p-3.5">
        <div className="plaque mb-1.5">Amount</div>
        <div className="grid grid-cols-[48px_minmax(0,1fr)_48px] gap-1">
          <button onClick={() => step(-1)} aria-label="Less" className="h-[52px] bg-raised text-xl active:bg-strong">
            −
          </button>
          <label className="flex h-[52px] items-center justify-center gap-1.5 border rule bg-field px-2">
            <input
              type="number"
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              aria-label={serving ? `Number of ${serving.name}` : "Grams"}
              className="w-20 !border-0 !bg-transparent !p-0 text-right font-mono !text-2xl font-semibold"
            />
            <span className="font-mono text-[13px] text-muted">{serving ? `× ${serving.name}` : "g"}</span>
          </label>
          <button onClick={() => step(1)} aria-label="More" className="h-[52px] bg-raised text-xl active:bg-strong">
            +
          </button>
        </div>

        <div className="plaque mb-1 mt-3">Unit</div>
        <div className="grid grid-cols-3 gap-1">
          <button
            onClick={() => { setServingIdx(-1); setAddingServing(false); }}
            className={`${unitKey} ${!serving && !addingServing ? on : "text-muted"}`}
          >
            grams
          </button>
          {servings.map((s, i) => (
            <button
              key={s.id}
              onClick={() => { setServingIdx(i); setCount("1"); setAddingServing(false); }}
              className={`${unitKey} ${servingIdx === i ? on : "text-muted"}`}
            >
              <span className="block max-w-full truncate">{s.name.replace(/\s*\([^)]*\)\s*$/, "")}</span>
              <span className="block text-[10px] text-muted">{g(s.grams)} g</span>
            </button>
          ))}
          <button
            onClick={() => setAddingServing(true)}
            title="Save a named portion for this food"
            className={`${unitKey} ${addingServing ? on : "text-muted"}`}
          >
            + unit
          </button>
        </div>

        {addingServing && (
          <div className="mt-2 bg-raised p-3">
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="plaque">Unit name</span>
                <input value={nsName} onChange={(e) => setNsName(e.target.value)} placeholder="1 slice" className="text-sm" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="plaque">Grams</span>
                <input
                  type="number"
                  inputMode="decimal"
                  value={nsGrams}
                  onChange={(e) => setNsGrams(e.target.value)}
                  className="w-20 font-mono text-sm"
                />
              </label>
              <button
                disabled={!nsName.trim() || !(Number(nsGrams) > 0)}
                onClick={async () => {
                  try {
                    const updated = await apiAddServing(food.id, { name: nsName.trim(), grams: Number(nsGrams) });
                    setServings(updated.servings);
                    setServingIdx(
                      updated.servings.findIndex((s) => s.name.toLowerCase() === nsName.trim().toLowerCase()),
                    );
                    setCount("1");
                    setAddingServing(false);
                    setNsName("");
                    setNsGrams("");
                    setNsError(null);
                    // Cached search/recent rows carry servings — refresh them.
                    for (const k of ["search", "recent", "food"]) qc.invalidateQueries({ queryKey: [k] });
                  } catch (e) {
                    setNsError((e as Error).message);
                  }
                }}
                className="btn-primary min-h-[44px] px-4 text-sm disabled:opacity-40"
              >
                Save
              </button>
              <button
                onClick={() => { setAddingServing(false); setNsError(null); }}
                className="min-h-[44px] bg-surface px-3 font-mono text-xs text-muted"
              >
                Cancel
              </button>
            </div>
            {nsError && <div className="mt-2 font-mono text-xs text-danger">{nsError}</div>}
          </div>
        )}

        <div className="plaque mb-1 mt-3">Portion</div>
        <div className="grid grid-cols-5 gap-1">
          {MULTIPLIERS.map((m) => (
            <button
              key={m}
              onClick={() => setValue(multiple(m))}
              className={`${unitKey} ${value === multiple(m) ? on : "text-muted"}`}
            >
              ×{m}
            </button>
          ))}
        </div>
        {!serving && (
          <div className="mt-1 grid grid-cols-5 gap-1">
            {GRAM_PRESETS.map((n) => (
              <button
                key={n}
                onClick={() => setGrams(String(n))}
                className={`${unitKey} ${Number(grams) === n ? on : "text-muted"}`}
              >
                {n} g
              </button>
            ))}
          </div>
        )}

        <div className="mt-4 font-display text-[44px] font-bold leading-none tracking-[-0.03em]">
          {kcal(energy)}
          <span className="ml-1 text-xs font-normal tracking-normal text-muted">kcal</span>
        </div>
        <div className="mt-2.5 grid grid-cols-3 gap-1">
          {(
            [
              ["Protein", food.proteinG, "var(--chart-protein)"],
              ["Carbs", food.carbsG, "var(--chart-carbs)"],
              ["Fat", food.fatG, "var(--chart-fat)"],
            ] as const
          ).map(([label, per100, color]) => (
            <div key={label} className="bg-raised px-2.5 py-2">
              <span className="plaque flex items-center gap-1.5">
                <span className="h-1.5 w-1.5" style={{ background: color }} />
                {label}
              </span>
              <div className="font-mono text-xl font-semibold">
                {g(per100 * scale)}
                <span className="ml-0.5 text-[11px] font-normal text-muted">g</span>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2.5 font-mono text-xs text-muted">
          {food.fibreG != null && <>Fibre {g(food.fibreG * scale)} g · </>}
          {serving && <>{g(effectiveG)} g · </>}
          {leftAfter != null && (
            <>
              after logging:{" "}
              <span className={leftAfter < 0 ? "text-danger" : "text-ink"}>
                {leftAfter < 0 ? `${kcal(-leftAfter)} over` : `${kcal(leftAfter)} left`}
              </span>{" "}
              today
            </>
          )}
        </div>
      </section>

      <button
        disabled={busy || effectiveG <= 0}
        onClick={() =>
          onLog(serving ? { serving: { name: serving.name, count: Number(count) || 1 } } : { quantityG: Number(grams) })
        }
        className="btn-primary mt-3 min-h-[52px] w-full text-[15px]"
      >
        {busy ? "Logging…" : `Log ${serving ? `${count} × ${serving.name}` : `${g(effectiveG)} g`} to ${slot.charAt(0).toUpperCase() + slot.slice(1)}`}
      </button>
    </div>
  );
}

export default function AddSheet({
  slot: initialSlot,
  slots,
  date,
  onDone,
  onClose,
  start = "search",
  initialFiles,
  initialHint,
}: {
  slot: string;
  slots: string[];
  date: string;
  onDone: () => void;
  onClose: () => void;
  /**
   * Where to open: the search list, the AI tab (photo, or "describe" to land
   * with the description box focused), the label reader (New food), or
   * straight into the barcode camera.
   */
  start?: AddStart;
  /** Shots already taken by the diary's AI launcher — meal photos, or one label. */
  initialFiles?: File[];
  /** A description sent from the diary's AI bar: estimated straight away. */
  initialHint?: string;
}) {
  const [slot, setSlot] = useState(initialSlot);
  // Optional log time (local "HH:MM"); empty means "now", stamped server-side.
  const [time, setTime] = useState("");
  const [tab, setTab] = useState<Tab>(
    start === "photo" || start === "describe" ? "photo" : start === "label" ? "new" : "search",
  );
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Food | null>(null);
  const [prefillG, setPrefillG] = useState<number | null>(null);
  const [scanning, setScanning] = useState(start === "barcode");
  // "My meals" doubles as the meal builder — the same tab you log a saved meal
  // from is where you make a new one.
  const [buildingMeal, setBuildingMeal] = useState(false);
  const [editingMealId, setEditingMealId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Photo estimation → itemised review list on the same tab. A non-null
  // estimate replaces the capture zone with PhotoReview.
  const [photoBusy, setPhotoBusy] = useState(false);
  const [estimate, setEstimate] = useState<MealEstimate | null>(null);
  // The photo that produced `estimate`, held so it can be saved with the group
  // once the user confirms — the first captured shot's downscaled bytes.
  const [photo, setPhoto] = useState<{ base64: string; mimeType: string } | null>(null);
  // Captured shots waiting to be estimated. More than one = the same meal from
  // different angles, which the model fuses for a better read on scale. Empty
  // is fine: with just a description the estimate runs from words alone.
  const [photos, setPhotos] = useState<{ base64: string; mimeType: string }[]>([]);
  // Optional user hint sent with the photo(s) — ingredients the camera can't see
  // (honey on the rice cakes), cooking method, or portion. Doubles as the whole
  // input when no photo is attached ("a Hungry Jack's storm with small chips").
  const [photoHint, setPhotoHint] = useState(initialHint ?? "");
  // Optional weighed total for the whole plate — pins the sum of item weights.
  const [photoWeight, setPhotoWeight] = useState("");
  // Label scan (New food tab): the AI read fires straight off the capture, so
  // there's no held-photo state — just a spinner while it's reading.
  const [labelBusy, setLabelBusy] = useState(false);
  const search = useFoodSearch(q);
  const recent = useRecentFoods();
  const custom = useCustomFoods();
  const [listTab, setListTab] = useState<ListTab>("recent");
  const meals = useMeals();
  const editingMeal = meals.data?.find((m) => m.id === editingMealId);
  const aiConfig = useAiConfig();
  const navigate = useNavigate();

  const pick = (f: Food, portionG?: number) => {
    setPrefillG(portionG ?? null);
    setPicked(f);
  };

  // quick tab state
  const [qp, setQp] = useState("");
  const [qc, setQc] = useState("");
  const [qf, setQf] = useState("");
  const [qlabel, setQlabel] = useState("");
  // "…for dinner at 7pm": the estimate names the section/time the person said,
  // and the sheet's Add-to picker and time follow it (still editable).
  const applyWhen = (est: MealEstimate) => {
    if (est.slot && slots.includes(est.slot)) setSlot(est.slot);
    if (est.time) setTime(est.time);
  };
  // Quick tab's AI fill: words in, the three macro boxes and the label out.
  const [qDesc, setQDesc] = useState("");
  const [qBusy, setQBusy] = useState(false);
  const fillQuickFromText = async () => {
    const text = qDesc.trim();
    if (!text) return;
    setQBusy(true);
    setError(null);
    try {
      const est = await apiEstimateText(text);
      const sum = (k: "proteinG" | "carbsG" | "fatG") =>
        Math.round(est.items.reduce((a, it) => a + (it[k] * it.quantityG) / 100, 0) * 10) / 10;
      setQp(String(sum("proteinG")));
      setQc(String(sum("carbsG")));
      setQf(String(sum("fatG")));
      setQlabel(est.name || text.slice(0, 60));
      applyWhen(est);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setQBusy(false);
    }
  };

  // new food tab state — macros are entered per 100 g or per serving; the DB
  // always stores per 100 g, so serving-basis inputs get converted on create.
  const [nf, setNf] = useState({
    name: "",
    brand: "",
    protein: "",
    carbs: "",
    fat: "",
    kcal: "",
    satfat: "",
    sugars: "",
    fibre: "",
    sodium: "",
    // Per serving first: it's the column people read off a pack.
    basis: "serving" as "100g" | "serving",
    servingG: "",
    servingsPerPack: "",
    itemsPer: "",
    // How much of the food was actually eaten (g / mL) — what gets logged.
    // Defaults to one serving when a label is scanned; a partial pour (a third
    // of a 425 mL can) is just a smaller number here.
    hadG: "",
    // The same amount counted in servings — kept in step with hadG both ways,
    // so "I had 2 servings" and "I had 60 g" are one field in two units.
    hadServings: "",
  });
  const perServing = nf.basis === "serving";
  const servingG = Number(nf.servingG) || 0;
  // What actually gets logged: the "I had" amount, or one serving / 100 g.
  const hadG = Number(nf.hadG) || 0;
  const logG = hadG > 0 ? hadG : perServing || servingG > 0 ? servingG || 100 : 100;
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const setHadServings = (v: string) =>
    setNf((prev) => {
      const s = Number(prev.servingG) || 0;
      const n = Number(v);
      return { ...prev, hadServings: v, hadG: v !== "" && n > 0 && s > 0 ? String(r1(n * s)) : prev.hadG };
    });
  const setHadG = (v: string) =>
    setNf((prev) => {
      const s = Number(prev.servingG) || 0;
      const n = Number(v);
      return { ...prev, hadG: v, hadServings: v !== "" && n > 0 && s > 0 ? String(Math.round((n / s) * 100) / 100) : "" };
    });
  const stepServings = (d: number) => {
    const cur = Number(nf.hadServings) || (servingG > 0 ? logG / servingG : 1);
    setHadServings(String(Math.max(0.5, Math.round((cur + d) * 2) / 2)));
  };
  // What the logged entry will hold — the entered nutrients scaled from their
  // basis (per 100 g or per serving) to the "I had" amount, shown before saving
  // so changing servings visibly changes the macros, not just the grams.
  const logScale = (perServing ? (servingG > 0 ? 100 / servingG : 0) : 1) * (logG / 100);
  const logged = (v: string) => (Number(v) || 0) * logScale;

  // Switching the 100 g ⇄ serving basis rescales the entered macros so the
  // numbers on screen stay truthful for the basis now selected (needs a serving
  // size to convert; without one it's just a relabel).
  const switchBasis = (b: "100g" | "serving") =>
    setNf((prev) => {
      if (prev.basis === b) return prev;
      const s = Number(prev.servingG) || 0;
      if (s <= 0) return { ...prev, basis: b };
      const factor = b === "serving" ? s / 100 : 100 / s;
      const conv = (v: string) =>
        v === "" ? "" : String(Math.round(Number(v) * factor * 10) / 10);
      return {
        ...prev,
        basis: b,
        protein: conv(prev.protein),
        carbs: conv(prev.carbs),
        fat: conv(prev.fat),
        kcal: conv(prev.kcal),
        satfat: conv(prev.satfat),
        sugars: conv(prev.sugars),
        fibre: conv(prev.fibre),
        sodium: conv(prev.sodium),
      };
    });

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Downscale each picked/snapped file and add it to the pending shots. The user
  // then hits Estimate — this lets them add a second angle before running.
  const addPhotos = async (files: File[]) => {
    setError(null);
    try {
      const shots = await Promise.all(files.map((f) => downscaleImage(f)));
      setPhotos((prev) => [...prev, ...shots].slice(0, 6));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // Run the estimate: from the pending photos if there are any (with the
  // description as a hint), otherwise from the description alone.
  const runEstimate = async () => {
    const hint = photoHint.trim();
    if (!photos.length && !hint) return;
    setPhotoBusy(true);
    setError(null);
    try {
      const weight = Number(photoWeight) || undefined;
      const est = photos.length
        ? await apiEstimatePhoto(photos, hint, weight)
        : await apiEstimateText(hint, weight);
      setEstimate(est);
      applyWhen(est);
      setPhoto(photos[0] ?? null);
      setPhotos([]);
      setPhotoHint("");
      setPhotoWeight("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPhotoBusy(false);
    }
  };

  // Label scan: read the panel photo and spill it into the new-food form, per
  // 100 g, so the user only names it and checks the numbers before saving. Fires
  // straight off the capture — like the meal scanner, the picker itself is the
  // retake, so there's no separate "read" step. The serving size and servings
  // per pack come along too, and "I had" seeds to one serving.
  const readLabel = async (img: { base64: string; mimeType: string }) => {
    setLabelBusy(true);
    setError(null);
    try {
      const r = await apiReadLabel(img.base64, img.mimeType);
      const s = (n: number | undefined) => (n == null ? "" : String(Math.round(n * 10) / 10));
      // Show the panel per serving whenever it has a serving size: the printed
      // per-serving column if the model read one, else per-100 g scaled down.
      // Without a serving size there's nothing to scale by — stay per 100 g.
      const sv = r.servingG;
      const ps = r.perServing;
      const per = (k: keyof NonNullable<typeof ps>, v100: number | undefined) =>
        !sv ? v100 : ps && ps[k] != null ? ps[k] : v100 == null ? undefined : (v100 * sv) / 100;
      setNf((prev) => ({
        ...prev,
        name: r.name || prev.name,
        brand: r.brand || prev.brand,
        protein: s(per("proteinG", r.proteinG)),
        carbs: s(per("carbsG", r.carbsG)),
        fat: s(per("fatG", r.fatG)),
        kcal: s(per("energyKcal", r.energyKcal)),
        satfat: s(per("satFatG", r.satFatG)),
        sugars: s(per("sugarsG", r.sugarsG)),
        fibre: s(per("fibreG", r.fibreG)),
        sodium: s(per("sodiumMg", r.sodiumMg)),
        basis: sv ? "serving" : "100g",
        servingG: r.servingG != null ? String(r.servingG) : prev.servingG,
        servingsPerPack: r.servingsPerPack != null ? String(r.servingsPerPack) : prev.servingsPerPack,
        hadG: r.servingG != null ? String(r.servingG) : prev.hadG,
        hadServings: r.servingG != null ? "1" : prev.hadServings,
      }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLabelBusy(false);
    }
  };

  const scanLabelFile = async (file: File) => {
    setError(null);
    try {
      await readLabel(await downscaleImage(file));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  // Ctrl/⌘+V a screenshot straight into whichever capture zone is showing — no
  // save-to-disk-then-pick round trip. Text pastes (into the description box,
  // the form fields) pass through untouched; only clipboard images are taken.
  // Photos handed over by the diary's AI launcher: load them once on open.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) return;
    if (initialHint && !initialFiles?.length) {
      seeded.current = true;
      void runEstimate();
      return;
    }
    if (!initialFiles?.length) return;
    seeded.current = true;
    if (start === "label") scanLabelFile(initialFiles[0]!);
    else addPhotos(initialFiles);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pasteTarget =
    !aiConfig.data?.enabled
      ? null
      : tab === "photo" && !estimate && !photoBusy && photos.length < 6
        ? "photo"
        : tab === "new" && !labelBusy
          ? "label"
          : null;
  useEffect(() => {
    if (!pasteTarget) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) =>
        f.type.startsWith("image/"),
      );
      if (!files.length) return;
      e.preventDefault();
      if (pasteTarget === "photo") addPhotos(files);
      else scanLabelFile(files[0]!);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const wide = useWide();
  // Wide screens put the portion beside the list instead of replacing it.
  const twoPane = wide && tab === "search";
  const goTab = (t: Tab) => {
    setTab(t);
    setPicked(null);
    setPrefillG(null);
    setError(null);
    setBuildingMeal(false);
    setEditingMealId(null);
  };
  const MODE_TITLES: Record<Tab, string> = {
    search: "Search",
    photo: "AI scan",
    quick: "Quick macros",
    meals: "My meals",
    new: "New food",
  };
  const aiOn = !!aiConfig.data?.enabled;
  const keyCls =
    "flex min-h-[64px] cursor-pointer flex-col items-center justify-center gap-1.5 bg-surface text-[12.5px] active:bg-raised md:hover:bg-raised";
  const logPicked = (opts: { quantityG?: number; serving?: { name: string; count: number } }) =>
    picked && run(() => apiLogFood({ foodId: picked.id, ...opts, slot, date, time: time || undefined }));
  const picker = picked && (
    <QuantityPicker
      key={picked.id}
      food={picked}
      slot={slot}
      date={date}
      busy={busy}
      initialGrams={prefillG ?? undefined}
      onBack={wide ? undefined : () => { setPicked(null); setPrefillG(null); }}
      onLog={logPicked}
    />
  );

  return (
    <div className="fixed inset-0 z-50 bg-bg md:grid md:place-items-center md:bg-black/55">
      <div
        className={`h-full overflow-y-auto md:h-[min(780px,92vh)] md:w-[min(1000px,94vw)] md:overflow-hidden md:border md:border-strong md:bg-bg ${
          twoPane ? "md:grid md:grid-cols-[minmax(0,1fr)_400px]" : ""
        }`}
      >
      <div className={wide ? "h-full min-w-0 overflow-y-auto px-6 pb-8 pt-5" : "mx-auto max-w-2xl px-4 py-4 pb-16"}>
        {/* One line: section · time · date · close. */}
        <div className={`sticky top-0 z-10 flex items-center gap-1.5 bg-bg py-1.5 ${wide ? "-mx-6 px-6" : "-mx-4 px-4"}`}>
          <select
            value={slot}
            onChange={(e) => setSlot(e.target.value)}
            aria-label="Add to section"
            className="min-w-0 flex-1 truncate !border-0 !bg-transparent !p-0 font-display !text-2xl font-bold capitalize tracking-tight"
          >
            {(slots.length > 0 ? slots : [slot]).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <label className="flex min-h-[44px] shrink-0 items-center gap-1.5 bg-surface pl-2.5 pr-1 font-mono text-xs text-muted">
            <Icon name="clock" />
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              aria-label="Log time"
              className={`!border-0 !bg-transparent !p-0 font-mono md:!text-xs ${time ? "w-[4.6rem]" : "w-0 opacity-0"}`}
            />
            {!time && <span className="pointer-events-none -ml-1.5 pr-1.5 text-ink">now</span>}
          </label>
          {time && (
            <button onClick={() => setTime("")} aria-label="Reset time to now" className="min-h-[44px] shrink-0 bg-surface px-2 font-mono text-xs text-muted active:text-ink">
              ×
            </button>
          )}
          <span className="flex min-h-[44px] shrink-0 items-center bg-surface px-2.5 font-mono text-xs text-muted">
            {humanDate(date)}
          </span>
          <button onClick={onClose} aria-label="Close" className="grid h-11 w-11 shrink-0 place-items-center bg-surface text-muted active:bg-raised md:hover:text-ink">
            <Icon name="x" className="h-[18px] w-[18px]" />
          </button>
        </div>

        {tab !== "search" && (
          <div className="mt-3 flex items-center gap-2">
            <button
              onClick={() => goTab("search")}
              className="flex min-h-[40px] items-center gap-1 bg-surface pl-1.5 pr-3 font-mono text-xs text-muted active:bg-raised md:hover:text-ink"
            >
              <Icon name="left" /> Search
            </button>
            <span className="plaque">{tab === "meals" && buildingMeal ? "New meal" : MODE_TITLES[tab]}</span>
          </div>
        )}

        {error && <div className="mt-3 bg-surface p-3 font-mono text-xs text-danger">{error}</div>}

        {tab === "search" && (
          <div className="mt-3">
            {picked && !wide ? (
              picker
            ) : (
              <>
                <label className="flex min-h-[48px] items-center gap-2.5 border rule bg-field px-3 focus-within:border-accent">
                  <span className="text-muted"><Icon name="search" /></span>
                  <input
                    value={q}
                    onChange={(e) => { setQ(e.target.value); setPicked(null); setPrefillG(null); }}
                    placeholder="Search 100k+ foods…"
                    className="w-full !border-0 !bg-transparent !p-0 text-base !outline-none"
                    autoFocus
                  />
                </label>

                {q.trim().length >= 2 ? (
                  <div className="panel mt-2 px-1">
                    {search.data?.map((f) => (
                      <FoodRow key={f.id} food={f} onPick={pick} selected={picked?.id === f.id} />
                    ))}
                    {search.data?.length === 0 && (
                      <div className="py-8 text-center text-sm text-muted">Nothing found. Try New food.</div>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                      {/* Opens the AI tab rather than the camera: a description
                          alone is a valid input, and a file picker here made the
                          photo look mandatory. The tab's dropzone is one tap away. */}
                      <button onClick={() => goTab("photo")} className={keyCls} style={{ background: "color-mix(in oklab, var(--ai) 12%, var(--surface))" }}>
                        <Icon name="sparkle" className="h-5 w-5 text-ai" />
                        AI
                      </button>
                      <button onClick={() => setScanning(true)} className={keyCls}>
                        <Icon name="barcode" className="h-5 w-5" />
                        Barcode
                      </button>
                      {aiOn ? (
                        <label className={keyCls}>
                          <Icon name="label" className="h-5 w-5 text-ai" />
                          Label
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              goTab("new");
                              if (file) scanLabelFile(file);
                            }}
                          />
                        </label>
                      ) : (
                        <button onClick={() => goTab("new")} className={keyCls}>
                          <Icon name="label" className="h-5 w-5" />
                          Label
                        </button>
                      )}
                      <button onClick={() => goTab("quick")} className={keyCls}>
                        <Icon name="bolt" className="h-5 w-5" />
                        Quick
                      </button>
                    </div>

                    {/* All your history, four ways in. New food / New meal sit at
                        the top of their own tabs so a long list never buries them. */}
                    <div role="tablist" className="mt-4 flex border-b rule">
                      {LIST_TABS.map(([id, label]) => (
                        <button
                          key={id}
                          role="tab"
                          aria-selected={listTab === id}
                          onClick={() => setListTab(id)}
                          className={`min-h-[44px] flex-1 font-mono text-[12px] ${
                            listTab === id ? "text-ink shadow-[inset_0_-2px_0_var(--accent)]" : "text-muted active:text-ink md:hover:text-ink"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {(listTab === "recent" || listTab === "frequent") && (
                      <div className="panel mt-2 px-1">
                        {(listTab === "frequent"
                          ? [...(recent.data ?? [])].sort((a, b) => b.timesLogged - a.timesLogged || b.lastUsedAt - a.lastUsedAt)
                          : recent.data ?? []
                        ).map((r) => (
                          <FoodRow
                            key={r.food.id}
                            food={r.food}
                            portionG={r.lastQuantityG}
                            note={listTab === "frequent" ? `${r.timesLogged}×` : undefined}
                            selected={picked?.id === r.food.id}
                            onPick={() => pick(r.food, r.lastQuantityG)}
                            onQuickLog={() =>
                              run(() =>
                                apiLogFood({ foodId: r.food.id, quantityG: r.lastQuantityG, slot, date, time: time || undefined }),
                              )
                            }
                          />
                        ))}
                        {recent.data?.length === 0 && (
                          <div className="py-8 text-center text-sm text-muted">
                            Nothing logged yet. Search to add your first food.
                          </div>
                        )}
                      </div>
                    )}

                    {listTab === "meals" && (
                      <div className="mt-2 grid gap-1.5">
                        <button
                          onClick={() => { goTab("meals"); setBuildingMeal(true); }}
                          className="min-h-[44px] border border-dashed border-strong font-mono text-xs text-muted active:text-ink md:hover:text-ink"
                        >
                          + New meal
                        </button>
                        <div className="panel px-1">
                          {meals.data?.map((m) => (
                            <div key={m.id} className="flex items-center gap-2 py-1 pl-2.5">
                              <button onClick={() => goTab("meals")} className="min-w-0 flex-1 py-1.5 text-left">
                                <div className="truncate text-[15px] font-semibold text-group">{m.name}</div>
                                <div className="font-mono text-[11px] text-muted">
                                  {m.items.length} items · P {g(m.totals.proteinG)} · C {g(m.totals.carbsG)} · F {g(m.totals.fatG)}
                                </div>
                              </button>
                              <span className="font-mono text-sm">{kcal(m.totals.energyKcal)}</span>
                              <button
                                disabled={busy}
                                onClick={() => run(() => apiLogMeal({ mealId: m.id, slot, date }))}
                                aria-label={`Log ${m.name}`}
                                className="grid h-11 w-11 shrink-0 place-items-center bg-raised active:bg-strong"
                              >
                                <Icon name="plus" className="h-[18px] w-[18px]" />
                              </button>
                            </div>
                          ))}
                          {meals.data?.length === 0 && (
                            <div className="py-8 text-center text-sm text-muted">No saved meals yet.</div>
                          )}
                        </div>
                      </div>
                    )}

                    {listTab === "mine" && (
                      <div className="mt-2 grid gap-1.5">
                        <button
                          onClick={() => goTab("new")}
                          className="min-h-[44px] border border-dashed border-strong font-mono text-xs text-muted active:text-ink md:hover:text-ink"
                        >
                          + New food
                        </button>
                        <div className="panel px-1">
                          {custom.data?.map((f) => (
                            <FoodRow key={f.id} food={f} onPick={() => pick(f)} selected={picked?.id === f.id} />
                          ))}
                          {custom.data?.length === 0 && (
                            <div className="py-8 text-center text-sm text-muted">No foods of your own yet.</div>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        )}

        {tab === "quick" && (
          <div className="mt-4 space-y-3">
            {aiOn && (
              <div className="ai-box p-3">
                <label htmlFor="ai-quick" className="plaque mb-1.5 flex items-center gap-1.5 !text-ai">
                  <Icon name="sparkle" className="h-3.5 w-3.5" />
                  Fill with AI
                </label>
                <Composer
                  id="ai-quick"
                  value={qDesc}
                  onChange={setQDesc}
                  onSubmit={fillQuickFromText}
                  canSubmit={!!qDesc.trim()}
                  busy={qBusy}
                  busyLabel="Reading…"
                  submitLabel="Fill the boxes"
                  placeholder="a chicken burrito bowl, no sour cream"
                />
                <div className="mt-1.5 font-mono text-[11px] text-muted">
                  Describe it and the boxes below fill in — check them, then log.
                </div>
              </div>
            )}
            <div className="grid grid-cols-3 gap-3">
              {(
                [
                  ["Protein g", qp, setQp],
                  ["Carbs g", qc, setQc],
                  ["Fat g", qf, setQf],
                ] as [string, string, (v: string) => void][]
              ).map(([label, val, set]) => (
                <label key={label} className="flex flex-col gap-1">
                  <span className="plaque">{label}</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={val}
                    onChange={(e) => set(e.target.value)}
                    className="font-mono"
                  />
                </label>
              ))}
            </div>
            <label className="flex flex-col gap-1">
              <span className="plaque">Label (optional)</span>
              <input value={qlabel} onChange={(e) => setQlabel(e.target.value)} placeholder="pub lunch" />
            </label>
            <div className="font-mono text-sm text-muted">
              ≈ {kcal((Number(qp) || 0) * 4 + (Number(qc) || 0) * 4 + (Number(qf) || 0) * 9)} kcal
            </div>
            <button
              disabled={busy}
              onClick={() =>
                run(() =>
                  apiLogQuick({
                    proteinG: Number(qp) || 0,
                    carbsG: Number(qc) || 0,
                    fatG: Number(qf) || 0,
                    label: qlabel || undefined,
                    slot,
                    date,
                    time: time || undefined,
                  }),
                )
              }
              className="btn-primary w-full min-h-[48px] text-sm"
            >
              Log quick entry
            </button>
          </div>
        )}

        {tab === "photo" && (
          <div className="mt-4">
            {aiConfig.data && !aiConfig.data.enabled ? (
              <div className="border rule p-5 text-center">
                <div className="plaque mb-2">Photo estimation is off</div>
                <p className="font-mono text-xs text-muted">
                  Turn on AI photo estimation and set a provider to snap a meal and
                  auto-fill its macros.
                </p>
                <button
                  onClick={() => { onClose(); navigate("/settings"); }}
                  className="mt-4 border rule px-4 py-2 font-mono text-xs text-muted active:bg-raised md:hover:text-ink"
                >
                  Open Settings ›
                </button>
              </div>
            ) : estimate ? (
              <PhotoReview
                estimate={estimate}
                photo={photo ?? undefined}
                slot={slot}
                date={date}
                time={time}
                onDone={onDone}
                onDiscard={() => {
                  setEstimate(null);
                  setPhoto(null);
                }}
              />
            ) : (
              <>
                <div className="mb-3 flex flex-col gap-1">
                  <label htmlFor="ai-describe" className="plaque">
                    {photos.length ? "Description (optional)" : "Describe it"}
                  </label>
                  <Composer
                    id="ai-describe"
                    value={photoHint}
                    onChange={setPhotoHint}
                    onSubmit={runEstimate}
                    canSubmit={!!photos.length || !!photoHint.trim()}
                    busy={photoBusy}
                    busyLabel="Estimating…"
                    submitLabel={photos.length ? "Estimate from photos" : "Estimate from description"}
                    autoFocus={start === "describe" && !initialFiles?.length}
                    placeholder={
                      photos.length
                        ? "Anything the camera can't see: oil, sauce, how much you ate"
                        : "Say or type what you ate, e.g. a Hungry Jack's storm with small chips"
                    }
                  />
                </div>
                <label className="mb-3 flex flex-col gap-1">
                  <span className="plaque">Total weight (g, optional)</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={photoWeight}
                    onChange={(e) => setPhotoWeight(e.target.value)}
                    disabled={photoBusy}
                    placeholder="e.g. 320"
                    className="font-mono"
                  />
                  <span className="font-mono text-[11px] text-muted">
                    If you weighed the plate, the item weights are scaled to add up to this.
                  </span>
                </label>

                {photos.length > 0 && (
                  <div className="mb-3 flex flex-wrap gap-2">
                    {photos.map((p, i) => (
                      <div key={i} className="relative">
                        <img
                          src={`data:${p.mimeType};base64,${p.base64}`}
                          alt={`Shot ${i + 1}`}
                          className="h-20 w-20 rounded object-cover"
                          style={{ border: "1px solid var(--rule)" }}
                        />
                        {!photoBusy && (
                          <button
                            type="button"
                            onClick={() => setPhotos((prev) => prev.filter((_, j) => j !== i))}
                            aria-label={`Remove shot ${i + 1}`}
                            className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-raised font-mono text-xs text-muted active:text-ink md:hover:text-ink"
                            style={{ border: "1px solid var(--rule)" }}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <label
                  className={`flex flex-col items-center justify-center gap-2 border-2 border-dashed rule py-8 text-center ${
                    photoBusy || photos.length >= 6
                      ? "opacity-60"
                      : "cursor-pointer active:bg-raised md:hover:bg-raised"
                  }`}
                >
                  <span className="font-mono text-3xl" style={{ color: "var(--accent)" }}>
                    ☐
                  </span>
                  <div className="font-mono text-[11px] text-muted">
                    {photos.length >= 6
                      ? "Up to 6 photos"
                      : photos.length
                        ? "Add another angle — better scale from a second shot"
                        : "Take a photo or pick one — different angles help the estimate"}
                    {photos.length < 6 && (
                      <span className="hidden md:inline"> · or paste a screenshot (Ctrl+V)</span>
                    )}
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={photoBusy || photos.length >= 6}
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []);
                      e.target.value = "";
                      if (files.length) addPhotos(files);
                    }}
                  />
                </label>

                {/* The composer's send key estimates too; this one is for the
                    photo-first path, where you're already down here. */}
                {photos.length > 0 && (
                  <button
                    type="button"
                    onClick={runEstimate}
                    disabled={photoBusy}
                    className="mt-3 w-full border rule py-2.5 text-sm active:bg-raised disabled:opacity-40 md:hover:bg-raised"
                  >
                    {photoBusy
                      ? "Estimating…"
                      : `Estimate from ${photos.length} photo${photos.length > 1 ? "s" : ""} ›`}
                  </button>
                )}

                {!photoBusy && (
                  <button
                    type="button"
                    onClick={() => goTab("new")}
                    className="ai-box mt-3 flex min-h-[52px] w-full items-center justify-center gap-2.5 px-3 text-sm active:brightness-110"
                  >
                    <Icon name="label" className="h-5 w-5 text-ai" />
                    Packaged food? Scan the nutrition label
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {tab === "meals" && (buildingMeal || editingMeal) && (
          <div className="mt-4">
            <MealBuilder
              key={editingMeal?.id ?? "new"}
              meal={editingMeal}
              onSaved={() => { setBuildingMeal(false); setEditingMealId(null); }}
              onCancel={() => { setBuildingMeal(false); setEditingMealId(null); }}
              onDeleted={() => setEditingMealId(null)}
            />
          </div>
        )}

        {tab === "meals" && !buildingMeal && !editingMeal && (
          <div className="mt-2">
            <div className="flex items-center justify-between gap-3 border-b rule pb-2 pt-1">
              <span className="plaque">Tap a meal to log it</span>
              <button
                onClick={() => setBuildingMeal(true)}
                className="min-h-[40px] bg-raised px-3 font-mono text-xs text-ink active:bg-strong md:hover:bg-strong"
              >
                + new meal
              </button>
            </div>
            {meals.data?.length === 0 && (
              <div className="py-8 text-center font-mono text-sm text-muted">
                No saved meals yet — hit “+ new meal” to build one from ingredients.
              </div>
            )}
            {meals.data?.map((m) => (
              <div key={m.id} className="flex items-stretch gap-2 border-b rule">
                <button
                  disabled={busy}
                  onClick={() => run(() => apiLogMeal({ mealId: m.id, slot, date }))}
                  className="flex min-w-0 flex-1 items-baseline justify-between gap-3 py-3 text-left active:bg-raised md:hover:bg-raised"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm">{m.name}</div>
                    <div className="font-mono text-[11px] text-muted">
                      {m.items.length} items · P{g(m.totals.proteinG)} C{g(m.totals.carbsG)} F{g(m.totals.fatG)}
                    </div>
                  </div>
                  <div className="shrink-0 font-mono text-sm">{kcal(m.totals.energyKcal)}</div>
                </button>
                <button
                  onClick={() => setEditingMealId(m.id)}
                  title={`Edit ${m.name}`}
                  className="shrink-0 px-3 font-mono text-xs text-muted active:bg-raised md:hover:text-ink"
                >
                  ✎
                </button>
              </div>
            ))}
          </div>
        )}

        {tab === "new" && (
          <div className="mt-4 space-y-4">
            {aiOn && (
              <label
                className={`ai-box flex min-h-[56px] items-center justify-center gap-2.5 px-3 py-3 text-center ${
                  labelBusy ? "opacity-60" : "cursor-pointer active:brightness-110"
                }`}
              >
                <Icon name="label" className="h-5 w-5 shrink-0 text-ai" />
                <div className="font-mono text-xs">
                  {labelBusy ? "Reading label…" : "Scan the nutrition label — fills everything below"}
                  {!labelBusy && <span className="hidden text-muted md:inline"> · or paste a screenshot</span>}
                </div>
                <input
                  type="file"
                  accept="image/*"
                  disabled={labelBusy}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) scanLabelFile(file);
                  }}
                />
              </label>
            )}

            {/* 1 · what it is */}
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2 flex flex-col gap-1">
                <span className="plaque">Name</span>
                <input value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} />
              </label>
              <label className="col-span-2 flex flex-col gap-1">
                <span className="plaque">Brand (optional)</span>
                <input value={nf.brand} onChange={(e) => setNf({ ...nf, brand: e.target.value })} />
              </label>
            </div>

            {/* 2 · the pack: what one serving is, and how many are in it */}
            <div>
              <div className="plaque mb-1.5 border-b rule pb-1.5">Serving</div>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="plaque">One serving is (g / mL)</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={nf.servingG}
                    onChange={(e) => {
                      const v = e.target.value;
                      // Serving size changed: keep the serving count, re-derive grams.
                      setNf((prev) => {
                        const sz = Number(v) || 0;
                        const n = Number(prev.hadServings) || 0;
                        return { ...prev, servingG: v, hadG: n > 0 && sz > 0 ? String(r1(n * sz)) : prev.hadG };
                      });
                    }}
                    placeholder="e.g. 40"
                    className="font-mono"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="plaque">Servings in the pack</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={nf.servingsPerPack}
                    onChange={(e) => setNf({ ...nf, servingsPerPack: e.target.value })}
                    placeholder="optional"
                    className="font-mono"
                  />
                </label>
                <label className="col-span-2 flex flex-col gap-1">
                  <span className="plaque">Pieces in one serving</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={nf.itemsPer}
                    onChange={(e) => setNf({ ...nf, itemsPer: e.target.value })}
                    placeholder="optional — e.g. 3 rice cakes"
                    className="font-mono"
                  />
                </label>
              </div>
            </div>

            {/* 3 · the numbers, as printed: per serving, or per 100 g */}
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b rule pb-1.5">
                <span className="plaque">Nutrition per</span>
                <div className="inline-flex border rule font-mono text-[11px]">
                  {(
                    [
                      ["serving", servingG > 0 ? `Serving · ${servingG} g` : "Serving"],
                      ["100g", "100 g"],
                    ] as const
                  ).map(([b, label]) => (
                    <button
                      key={b}
                      onClick={() => switchBasis(b)}
                      className={`min-h-[40px] px-3 ${nf.basis === b ? "bg-raised text-ink" : "text-muted"}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {perServing && servingG <= 0 && (
                <div className="mb-2 font-mono text-[11px] text-muted">
                  Enter the serving size above, or switch to per 100 g.
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                {(
                  [
                    ["kcal", "kcal"],
                    ["Protein g", "protein"],
                    ["Carbs g", "carbs"],
                    ["Fat g", "fat"],
                    ["Sat fat g", "satfat"],
                    ["Sugars g", "sugars"],
                    ["Fibre g", "fibre"],
                    ["Sodium mg", "sodium"],
                  ] as const
                ).map(([label, key]) => (
                  <label key={key} className="flex flex-col gap-1">
                    <span className="plaque">{label}</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={nf[key]}
                      onChange={(e) => setNf({ ...nf, [key]: e.target.value })}
                      placeholder={key === "protein" || key === "carbs" || key === "fat" ? "" : "optional"}
                      className="font-mono"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* 4 · how much of it you ate — what gets logged */}
            <div className="flex flex-col gap-1">
              <span className="plaque border-b rule pb-1.5">I had</span>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-2">
                {servingG > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => stepServings(-1)}
                      aria-label="One serving fewer"
                      className="h-11 w-11 shrink-0 border rule font-mono text-lg active:bg-raised md:hover:bg-raised"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={nf.hadServings}
                      onChange={(e) => setHadServings(e.target.value)}
                      placeholder="1"
                      aria-label="Servings eaten"
                      className="w-16 min-w-0 text-center font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => stepServings(1)}
                      aria-label="One serving more"
                      className="h-11 w-11 shrink-0 border rule font-mono text-lg active:bg-raised md:hover:bg-raised"
                    >
                      +
                    </button>
                    <span className="font-mono text-xs text-muted">servings =</span>
                  </>
                )}
                <input
                  type="number"
                  inputMode="decimal"
                  value={nf.hadG}
                  onChange={(e) => setHadG(e.target.value)}
                  placeholder={servingG > 0 ? String(servingG) : "100"}
                  aria-label="Grams eaten"
                  className="w-20 min-w-0 font-mono"
                />
                <span className="font-mono text-xs text-muted">g / mL</span>
              </div>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t rule pt-3 font-mono text-xs text-muted">
              <span className="plaque">Logs</span>
              <span>{r1(logG)} g</span>
              {nf.kcal && <span>{Math.round(logged(nf.kcal))} kcal</span>}
              <span>P {r1(logged(nf.protein))}</span>
              <span>C {r1(logged(nf.carbs))}</span>
              <span>F {r1(logged(nf.fat))}</span>
            </div>
            <button
              disabled={busy || !nf.name || (perServing && servingG <= 0)}
              onClick={() =>
                run(async () => {
                  const factor = perServing ? 100 / servingG : 1;
                  const items = Math.floor(Number(nf.itemsPer)) || 0;
                  const pack = Number(nf.servingsPerPack) || 0;
                  // A known serving size gives ready-made portions to log later —
                  // one serving, one piece, the whole pack.
                  const servings =
                    servingG > 0
                      ? [
                          { name: "1 serving", grams: servingG },
                          ...(items >= 2 ? [{ name: "1 piece", grams: r1(servingG / items) }] : []),
                          ...(pack >= 2 ? [{ name: "1 pack", grams: r1(servingG * pack) }] : []),
                        ]
                      : undefined;
                  // Optional micros: send only when filled, scaled per 100 g
                  // by the same factor as the macros (sodium is mg, same scaling).
                  const micro = (v: string) =>
                    v ? r1(Number(v) * factor) : undefined;
                  const food = await apiCreateFood({
                    name: nf.name,
                    brand: nf.brand || undefined,
                    energyKcal: nf.kcal ? r1(Number(nf.kcal) * factor) : undefined,
                    proteinG: r1((Number(nf.protein) || 0) * factor),
                    carbsG: r1((Number(nf.carbs) || 0) * factor),
                    fatG: r1((Number(nf.fat) || 0) * factor),
                    satFatG: micro(nf.satfat),
                    sugarsG: micro(nf.sugars),
                    fibreG: micro(nf.fibre),
                    sodiumMg: micro(nf.sodium),
                    servings,
                  });
                  await apiLogFood({
                    foodId: food.id,
                    quantityG: logG,
                    slot,
                    date,
                    time: time || undefined,
                  });
                })
              }
              className="btn-primary w-full min-h-[48px] text-sm disabled:opacity-40"
            >
              {`Create & log ${Math.round(logG * 10) / 10} g`}
            </button>
          </div>
        )}
      </div>
      {twoPane && (
        <aside className="hidden overflow-y-auto bg-surface p-5 md:block">
          {picker ?? (
            <div className="grid h-full place-items-center text-center text-sm text-muted">
              Pick a food to set the amount.
            </div>
          )}
        </aside>
      )}
      </div>

      {scanning && (
        <BarcodeScanner
          onClose={() => setScanning(false)}
          onScan={async (code) => {
            setScanning(false);
            try {
              const food = await apiBarcode(code);
              pick(food);
              setTab("search");
            } catch {
              setError(`Barcode ${code} not in the database — add it via New Food.`);
            }
          }}
        />
      )}
    </div>
  );
}
