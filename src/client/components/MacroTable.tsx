import { g } from "../lib/format";
import type { Totals } from "../lib/api";

/** Which trio of numbers the diary-style columns show. */
export type NutrMode = "macros" | "nutrients";

export type MacroSource = Pick<
  Totals,
  "proteinG" | "carbsG" | "fatG" | "fibreG" | "sugarsG" | "sodiumMg"
>;

export function macroCells(
  t: MacroSource,
  mode: NutrMode,
): [string, string, string, string][] {
  return mode === "macros"
    ? [
        ["P", g(t.proteinG), "var(--chart-protein)", "g"],
        ["C", g(t.carbsG), "var(--chart-carbs)", "g"],
        ["F", g(t.fatG), "var(--chart-fat)", "g"],
      ]
    : [
        ["FB", g(t.fibreG), "var(--line-strong)", "g"],
        ["SU", g(t.sugarsG), "var(--line-strong)", "g"],
        ["NA", `${Math.round(t.sodiumMg)}`, "var(--line-strong)", "mg"],
      ];
}

// Every row in a section (entries, group headers, the column header) ends in
// the same fixed cells, so the numbers stack into columns at the right edge.
const CELLS = "grid grid-cols-3 gap-x-2 text-right";
const CELL = "w-9";
export const KCAL_CELL = "w-11 text-right";

/** Per-entry numbers: one row of values, aligned under the section's column headers. */
export function MacroCells({ t, mode, strong = false }: { t: MacroSource; mode: NutrMode; strong?: boolean }) {
  return (
    <span className={`${CELLS} font-mono text-xs ${strong ? "text-ink" : "text-muted"}`}>
      {macroCells(t, mode).map(([label, value]) => (
        <span key={label} className={CELL}>
          {value}
        </span>
      ))}
    </span>
  );
}

/**
 * The tiny column header above a section's rows: P / C / F (or FB / SU / NA)
 * and kcal, muted, so the numbers below read as a mini table. `amount` leaves
 * room for the desktop amount column.
 */
export function MacroHeader({ mode, amount = false }: { mode: NutrMode; amount?: boolean }) {
  const labels = mode === "macros" ? ["P", "C", "F"] : ["FB", "SU", "NA"];
  return (
    <div className="flex items-end justify-end gap-3 pt-2 font-mono text-[9.5px] uppercase tracking-[0.08em] text-muted">
      {amount && <span className="hidden w-36 md:block" />}
      <span className={CELLS}>
        {labels.map((l) => (
          <span key={l} className={CELL}>
            {l}
          </span>
        ))}
      </span>
      <span className={KCAL_CELL}>kcal</span>
    </div>
  );
}

/** Totals strip for a builder or summary: colour key, label, number. */
export function SlotTotals({ t, mode }: { t: MacroSource; mode: NutrMode }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3.5 gap-y-1 bg-raised px-2.5 py-1.5 font-mono text-[11px] text-muted">
      {macroCells(t, mode).map(([label, value, color, unit]) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5" style={{ background: color }} />
          <span className="uppercase">{label}</span>
          <span className="text-ink">
            {value}
            <span className="text-muted">{unit}</span>
          </span>
        </span>
      ))}
    </span>
  );
}
