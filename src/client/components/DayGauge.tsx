import { useEffect, useRef, useState } from "react";
import type { Day } from "../lib/api";
import { kcal, g } from "../lib/format";
import { funEquivalent, shuffledOrder } from "../lib/equivalents";

/**
 * One macro as a compact column: label, a thin measured bar to the target,
 * then the reading — three of these sit side by side under the big number.
 */
function MacroCol({
  label,
  eaten,
  target,
  color,
}: {
  label: string;
  eaten: number;
  target: number | null;
  color: string;
}) {
  const pct = target ? Math.min(100, (eaten / target) * 100) : 0;
  return (
    <div className="min-w-0">
      <div className="plaque">{label}</div>
      <div className="my-1.5 h-[3px]" style={{ background: "var(--line)" }}>
        <div className="h-full" style={{ width: `${pct}%`, background: color }} />
      </div>
      <div className="whitespace-nowrap font-mono text-[12px]">
        {g(eaten)}
        <span className="text-muted">{target ? `/${g(target)}` : ""} g</span>
      </div>
    </div>
  );
}

function NutrientCell({ label, value, unit }: { label: string; value: number; unit: string }) {
  return (
    <div className="min-w-0">
      <div className="plaque">{label}</div>
      <div className="font-mono text-sm">
        {label === "Sodium" ? Math.round(value).toLocaleString() : g(value)}
        <span className="text-[11px] text-muted"> {unit}</span>
      </div>
    </div>
  );
}

function FunUnits({ remaining, over }: { remaining: number; over: boolean }) {
  const [line, setLine] = useState<string | null>(null);
  const order = useRef<number[]>([]);
  const step = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const next = () => {
    if (step.current >= order.current.length) {
      order.current = shuffledOrder();
      step.current = 0;
    }
    setLine(funEquivalent(remaining, order.current[step.current]!));
    step.current++;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setLine(null), 6000);
  };

  return (
    <>
      <button
        type="button"
        onClick={next}
        aria-label="Show remaining calories as fun units"
        className="block text-left font-display text-[76px] font-bold leading-[0.9] tracking-[-0.04em] md:text-[84px]"
        style={{ color: over ? "var(--danger)" : "var(--text)" }}
      >
        {kcal(Math.abs(remaining))}
      </button>
      {line && (
        <div role="status" className="fun-units mt-2 inline-block bg-raised px-3 py-2">
          <div className="plaque">{over ? "Over by" : "That's"}</div>
          <div className="font-mono text-sm">{line}</div>
        </div>
      )}
    </>
  );
}

/**
 * The calorie dimension line: |— eaten —|— left —| drawn to scale against the
 * target. The eaten span is heavy; what's left is a thin measurement line.
 */
function EnergyDim({ eaten, target }: { eaten: number; target: number }) {
  const over = eaten > target;
  const pct = over ? 100 : Math.max(0, Math.min(100, (eaten / target) * 100));
  const fill = over ? "var(--danger)" : "var(--chart-energy)";
  // Labels only fit over a span with some width; the scale below still reads.
  const label = (span: number, text: string) => (span >= 26 ? text : "");
  return (
    <div className="mt-5">
      <div className="flex">
        {pct > 0 && (
          <div
            className="relative h-6 border-b-[3px] text-center font-mono text-[11px] text-ink"
            style={{ flex: pct, borderColor: fill }}
          >
            <span className="absolute -bottom-[6px] left-0 h-3 w-px" style={{ background: fill }} />
            <span className="absolute -bottom-[6px] right-0 h-3 w-px" style={{ background: fill }} />
            {over && label(pct, `over by ${kcal(eaten - target)}`)}
          </div>
        )}
        {!over && pct < 100 && (
          <div
            className="relative h-6 border-b text-center font-mono text-[11px] text-dim"
            style={{ flex: 100 - pct, borderColor: "var(--dim)" }}
          >
            <span className="absolute -bottom-[5px] right-0 h-[11px] w-px bg-dim" />
            {label(100 - pct, `${kcal(target - eaten)} left`)}
          </div>
        )}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[10.5px] text-muted">
        <span>0</span>
        <span>{kcal(target)}</span>
      </div>
    </div>
  );
}

export default function DayGauge({
  day,
  mode = "macros",
  footer,
}: {
  day: Day;
  mode?: "macros" | "nutrients";
  /** Rides along at the bottom of the panel (the Pepsi tally). */
  footer?: React.ReactNode;
}) {
  const target = day.goals?.energyKcal ?? null;
  const eaten = day.totals.energyKcal;
  const remaining = target !== null ? target - eaten : null;
  const over = remaining !== null && remaining < 0;

  return (
    <section className="panel p-4">
      <div className="plaque">{over ? "Over target · kcal" : remaining !== null ? "Remaining · kcal" : "Eaten · kcal"}</div>
      <div className="mt-1">
        {remaining !== null ? (
          <FunUnits remaining={remaining} over={over} />
        ) : (
          <div className="font-display text-[76px] font-bold leading-[0.9] tracking-[-0.04em]">
            {kcal(eaten)}
          </div>
        )}
      </div>
      {target !== null && (
        <div className="mt-2 font-mono text-[13px] text-muted">
          <span className="text-[15px] font-medium text-ink">{kcal(eaten)}</span> / {kcal(target)} kcal eaten
        </div>
      )}

      {target !== null && <EnergyDim eaten={eaten} target={target} />}

      {mode === "macros" ? (
        <div className="mt-5 grid grid-cols-3 gap-4">
          <MacroCol label="Protein" eaten={day.totals.proteinG} target={day.goals?.proteinG ?? null} color="var(--chart-protein)" />
          <MacroCol label="Carbs" eaten={day.totals.carbsG} target={day.goals?.carbsG ?? null} color="var(--chart-carbs)" />
          <MacroCol label="Fat" eaten={day.totals.fatG} target={day.goals?.fatG ?? null} color="var(--chart-fat)" />
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-4 gap-3">
          <NutrientCell label="Fibre" value={day.totals.fibreG} unit="g" />
          <NutrientCell label="Sugars" value={day.totals.sugarsG} unit="g" />
          <NutrientCell label="Sat fat" value={day.totals.satFatG} unit="g" />
          <NutrientCell label="Sodium" value={day.totals.sodiumMg} unit="mg" />
        </div>
      )}
      {footer && <div className="-mx-4 -mb-4 mt-4 border-t rule">{footer}</div>}
    </section>
  );
}
