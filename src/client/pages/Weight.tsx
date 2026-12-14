import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiLogWeight, useWeight, type WeightHistory } from "../lib/api";
import { chartColors, humanDate, shiftDate, todayStr } from "../lib/format";
import { useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import Plant from "../components/Plant";

const RANGES = [
  { key: "30d", label: "30 days", days: 30 },
  { key: "90d", label: "90 days", days: 90 },
  { key: "1y", label: "1 year", days: 365 },
] as const;

function WeightTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="panel border rule px-3 py-2 font-mono text-xs">
      <div className="plaque">{format(parseISO(label), "EEE d MMM")}</div>
      <div className="mt-1 text-ink">{d.weightKg} kg</div>
      <div className="text-muted">trend {d.trendKg} kg</div>
    </div>
  );
}

export default function Weight() {
  const [range, setRange] = useState<(typeof RANGES)[number]>(RANGES[0]);
  const end = todayStr();
  const start = shiftDate(end, -(range.days - 1));
  const { data } = useWeight(start, end);
  // The recent list ignores the chart's range: always the last 7 weigh-ins,
  // however far back they go (a year covers any realistic gap).
  const { data: year } = useWeight(shiftDate(end, -364), end);
  const recent = useMemo(() => (year?.entries ?? []).slice(-8), [year]);
  const todayKg = year?.entries.find((e) => e.date === end)?.weightKg;
  const qc = useQueryClient();
  const colors = useMemo(chartColors, [document.documentElement.dataset.theme]);

  const [input, setInput] = useState("");
  const [date, setDate] = useState(todayStr());
  const [busy, setBusy] = useState(false);
  const isToday = date === todayStr();

  const domain = useMemo(() => {
    if (!data?.entries.length) return ["auto", "auto"] as const;
    const vals = data.entries.map((e) => e.weightKg);
    if (data.goalWeightKg) vals.push(data.goalWeightKg);
    return [Math.floor(Math.min(...vals) - 1), Math.ceil(Math.max(...vals) + 1)] as const;
  }, [data]);

  return (
    <div>
      {data?.current && (
        <div className="mb-5">
          <div className="plaque">Current · kg</div>
          <div className="font-display text-6xl font-bold leading-none tracking-tight">{data.current}</div>
          {data.deltaToGoalKg !== null && (
            <div className="mt-1 font-mono text-xs text-muted">{Math.abs(data.deltaToGoalKg)} kg to goal</div>
          )}
        </div>
      )}

      {/* log form */}
      <div className="panel mb-6 flex flex-wrap gap-2 p-3">
        <input
          type="number"
          inputMode="decimal"
          step="0.1"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={isToday ? (todayKg ? `Today: ${todayKg} kg` : "Today's weight, kg") : "Weight, kg"}
          className="min-w-0 flex-1 basis-40 font-mono"
        />
        <input
          type="date"
          value={date}
          max={todayStr()}
          onChange={(e) => setDate(e.target.value || todayStr())}
          className="font-mono"
          aria-label="Weigh-in date"
        />
        <button
          disabled={busy || !Number(input) || !date}
          onClick={async () => {
            setBusy(true);
            try {
              await apiLogWeight({ weightKg: Number(input), date });
              setInput("");
              setDate(todayStr());
              qc.invalidateQueries({ queryKey: ["weight"] });
              qc.invalidateQueries({ queryKey: ["summary"] });
            } finally {
              setBusy(false);
            }
          }}
          className="btn-primary min-h-[44px] px-5 text-sm disabled:opacity-40"
        >
          {isToday && todayKg ? "Update" : "Log"}
        </button>
      </div>
      {!isToday && (
        <div className="-mt-4 mb-6 font-mono text-xs text-muted">
          Logging for {humanDate(date)}
        </div>
      )}

      {recent.length > 0 && <RecentWeighIns entries={recent} />}

      <div className="mb-4 flex gap-1">
        {RANGES.map((r) => (
          <button
            key={r.key}
            onClick={() => setRange(r)}
            className={`plaque min-h-[36px] px-3 py-1.5 ${range.key === r.key ? "panel !text-ink glow" : "hover:!text-ink"}`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {data && data.entries.length === 0 && (
        <div className="flex flex-col items-center py-14">
          <Plant className="h-28 w-28" />
          <div className="mt-3 text-sm text-muted">No weigh-ins yet. Log one above.</div>
        </div>
      )}

      {data && data.entries.length > 0 && (
        <>
          <div className="h-64">
            <ResponsiveContainer>
              <LineChart data={data.entries}>
                <CartesianGrid vertical={false} stroke={colors.line} strokeOpacity={0.5} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(d) => format(parseISO(d), "d/M")}
                  tick={{ fontSize: 10, fill: colors.muted, fontFamily: "JetBrains Mono Variable" }}
                  axisLine={{ stroke: colors.line }}
                  tickLine={false}
                  interval="preserveStartEnd"
                />
                <YAxis
                  width={36}
                  domain={domain as unknown as [number, number]}
                  tick={{ fontSize: 10, fill: colors.muted, fontFamily: "JetBrains Mono Variable" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<WeightTooltip />} />
                {data.goalWeightKg && (
                  <ReferenceLine y={data.goalWeightKg} stroke={colors.muted} strokeDasharray="4 4" />
                )}
                <Line
                  type="monotone"
                  dataKey="weightKg"
                  stroke={colors.muted}
                  strokeWidth={0}
                  dot={{ r: 2.5, fill: colors.muted, strokeWidth: 0 }}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="trendKg"
                  stroke={colors.energy}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex gap-6 font-mono text-xs">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-[2px] w-4" style={{ background: colors.energy }} />
              7-day trend
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full" style={{ background: colors.muted }} />
              weigh-ins
            </span>
            {data.goalWeightKg && (
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-0 w-4 border-t-2 border-dashed" style={{ borderColor: colors.muted }} />
                goal {data.goalWeightKg} kg
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(Math.round(n * 10) / 10)}`;

/**
 * The last seven weigh-ins, newest first, each with its change from the one
 * before — and the net change across all seven in the header. `entries` holds
 * up to eight so the oldest shown row still has something to compare with.
 */
function RecentWeighIns({ entries }: { entries: WeightHistory["entries"] }) {
  const shown = entries.slice(-7);
  const rows = shown
    .map((e, i) => {
      const prev = i > 0 ? shown[i - 1] : entries.length > shown.length ? entries[0] : undefined;
      return { ...e, change: prev ? e.weightKg - prev.weightKg : null };
    })
    .reverse();
  const net = shown.length > 1 ? shown[shown.length - 1]!.weightKg - shown[0]!.weightKg : null;
  return (
    <div className="mb-6">
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="plaque">Last {shown.length} weigh-ins</span>
        {net !== null && (
          <span className="font-mono text-xs text-muted">
            net <span className="bg-raised px-1.5 py-0.5 text-ink">{signed(net)} kg</span>
          </span>
        )}
      </div>
      <div className="panel px-3">
        {rows.map((r) => (
          <div key={r.date} className="flex min-h-[44px] items-center gap-3 border-b rule last:border-0">
            <span className="flex-1 text-sm">{format(parseISO(r.date), "EEE d MMM")}</span>
            <span className="w-16 text-right font-mono text-xs text-muted">
              {r.change === null ? "" : signed(r.change)}
            </span>
            <span className="w-20 text-right font-mono text-sm font-semibold">{r.weightKg} kg</span>
          </div>
        ))}
      </div>
    </div>
  );
}
