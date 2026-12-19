import { useQueryClient } from "@tanstack/react-query";
import { apiAddPepsi, usePepsi, type PepsiStats } from "@client/lib/api";
import { todayStr } from "@client/lib/format";

// Cut out from the Open Food Facts front photo of product 7044610876290
// (Pepsi Max 330 ml), CC BY-SA — same data source the food importers use.
const CAN = "/pepsi_max.png";

/**
 * One tally, two faces: the desktop rail keeps today's count under the nav, the
 * diary strip lines the viewed day's cans up beside a − / + stepper. Both talk
 * to the same `/api/pepsi` day counter — Pepsi Max is zero-energy, so nothing
 * here touches the diary's nutrient math.
 */
function usePepsiTally(date?: string) {
  const qc = useQueryClient();
  const q = usePepsi(date);
  const bump = async (delta: number) => {
    const stats = await apiAddPepsi(delta, date);
    qc.setQueryData(["pepsi", date ?? "today"], stats);
    // The rail (today) and the diary strip (viewed day) can be on screen together.
    qc.invalidateQueries({ queryKey: ["pepsi"] });
  };
  return { stats: q.data, bump };
}

/** "128 all-time · 4-day run" — the flavour line both variants share. */
function tallyLine(s: PepsiStats): string {
  const bits = [`${s.total} all-time`];
  if (s.streak >= 2) bits.push(`${s.streak}-day run`);
  else if (s.best && s.best.count > 1) bits.push(`best ${s.best.count}`);
  return bits.join(" · ");
}

function Cans({ count, max, className }: { count: number; max: number; className: string }) {
  const shown = Math.min(count, max);
  return (
    <span className="flex shrink-0 items-end gap-0.5">
      {count === 0 ? (
        <img src={CAN} alt="" aria-hidden className={`${className} opacity-25 grayscale`} />
      ) : (
        Array.from({ length: shown }, (_, i) => (
          <img
            key={i}
            src={CAN}
            alt=""
            aria-hidden
            className={`can-drop ${className}`}
            style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}
          />
        ))
      )}
      {count > shown && <span className="pl-1 font-mono text-[11px] text-muted">+{count - shown}</span>}
    </span>
  );
}

function Stepper({ count, bump, size }: { count: number; bump: (d: number) => void; size: "sm" | "lg" }) {
  const cls = size === "lg" ? "h-11 w-11 text-lg" : "h-7 w-7 text-sm";
  return (
    <span className="flex shrink-0">
      <button
        onClick={() => bump(-1)}
        disabled={count === 0}
        aria-label="Remove a Pepsi Max"
        className={`${cls} grid place-items-center bg-raised text-muted disabled:opacity-30 active:bg-strong`}
      >
        −
      </button>
      <button
        onClick={() => bump(1)}
        aria-label="Add a Pepsi Max"
        className={`${cls} ml-px grid place-items-center bg-raised text-ink active:bg-strong`}
      >
        +
      </button>
    </span>
  );
}

/** Desktop: today's cans, small, under the rail's nav links. */
export function PepsiRail() {
  // The same local date the diary logs against, so rail and strip never disagree.
  const { stats, bump } = usePepsiTally(todayStr());
  if (!stats) return null;
  return (
    <div className="mx-2.5 mt-5 border-t rule pt-4">
      <div className="flex items-center gap-2">
        <button
          onClick={() => bump(1)}
          title="Crack one open"
          aria-label="Add a Pepsi Max"
          className="shrink-0 transition-transform active:scale-90"
        >
          <Cans count={stats.count} max={4} className="h-7 w-auto" />
        </button>
        <span className="min-w-0 flex-1 truncate text-[13px] text-muted">
          {stats.count === 0 ? "none today" : `${stats.count} today`}
        </span>
        <Stepper count={stats.count} bump={bump} size="sm" />
      </div>
      <div className="mt-1.5 truncate font-mono text-[10px] uppercase tracking-[0.04em] text-muted">{tallyLine(stats)}</div>
    </div>
  );
}

/**
 * The diary's strip: the viewed day's cans, one image per can, so a glance says
 * "three in" without reading a number. Explicit − / + buttons do the counting.
 */
export function PepsiStrip({ date, bare }: { date: string; bare?: boolean }) {
  const { stats, bump } = usePepsiTally(date);
  if (!stats) return null;
  return (
    <div className={`${bare ? "" : "panel "}flex items-center gap-3 py-1.5 pl-3 pr-1.5`}>
      <Cans count={stats.count} max={8} className="h-9 w-auto" />
      <div className="min-w-0 flex-1">
        <div className="text-sm">
          Pepsi Max
          <span className="text-muted">
            {" · "}
            {stats.count === 0 ? "none" : `${stats.count} ${stats.count === 1 ? "can" : "cans"}`}
          </span>
        </div>
        <div className="truncate font-mono text-[10.5px] uppercase tracking-[0.04em] text-muted">
          {tallyLine(stats)}
        </div>
      </div>
      <Stepper count={stats.count} bump={bump} size="lg" />
    </div>
  );
}
