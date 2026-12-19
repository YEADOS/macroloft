import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "./Icon";
import { apiLogDay, apiParseDay, type DayCommitItem, type DayItem, type Per100 } from "../lib/api";
import { g, kcal } from "../lib/format";

/**
 * "Log my day" review: the AI bar's message read into diary items, grouped by
 * section, each tagged with where its numbers come from. Nothing is written
 * until Log. Tap a row to fix its amount, move it, swap the match or skip it.
 */

type Row = DayItem & { skip: boolean };

const TAG: Record<DayItem["source"], string> = {
  history: "your food",
  meal: "saved meal",
  database: "database",
  ai: "AI guess",
};

const energyOf = (r: Row): Per100 => {
  if (r.mealTotals) return r.mealTotals;
  const p = r.per100;
  const f = r.quantityG / 100;
  return p
    ? { energyKcal: p.energyKcal * f, proteinG: p.proteinG * f, carbsG: p.carbsG * f, fatG: p.fatG * f }
    : { energyKcal: 0, proteinG: 0, carbsG: 0, fatG: 0 };
};

function Tag({ source, extra }: { source: DayItem["source"]; extra?: string }) {
  const ai = source === "ai";
  return (
    <span
      className={`shrink-0 px-1.5 py-[1px] font-mono text-[10.5px] ${ai ? "text-ai" : "bg-raised text-muted"}`}
      style={ai ? { background: "color-mix(in oklab, var(--ai) 18%, var(--surface))" } : undefined}
    >
      {TAG[source]}
      {extra ? ` · ${extra}` : ""}
    </span>
  );
}

export default function DayReview({
  text,
  date,
  slot,
  slots,
  onClose,
  onDone,
}: {
  text: string;
  date: string;
  /** Section for items the message never places. */
  slot: string;
  slots: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [dropped, setDropped] = useState<string[]>([]);
  // A weigh-in read from the message: logged with the food unless skipped.
  const [weigh, setWeigh] = useState<{ kg: string; existingKg: number | null; skip: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setError(null);
    setRows(null);
    apiParseDay(text, date, slot, ctrl.signal)
      .then((p) => {
        setRows(p.items.map((i) => ({ ...i, skip: i.duplicate })));
        setDropped(p.dropped);
        setWeigh(p.weighIn ? { kg: String(p.weighIn.weightKg), existingKg: p.weighIn.existingKg, skip: false } : null);
      })
      .catch((e: Error) => e.name !== "AbortError" && setError(e.message));
    return () => ctrl.abort();
  }, [text, date, slot, attempt]);

  const update = (key: string, patch: Partial<Row>) =>
    setRows((rs) => rs && rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  // Sections in diary order, then any the model used that isn't listed.
  const groups = useMemo(() => {
    if (!rows) return [];
    const order = [...slots, ...rows.map((r) => r.slot).filter((s) => !slots.includes(s))];
    return [...new Set(order)]
      .map((s) => ({ slot: s, rows: rows.filter((r) => r.slot === s) }))
      .filter((grp) => grp.rows.length > 0);
  }, [rows, slots]);

  const kept = rows?.filter((r) => !r.skip) ?? [];
  const keptKcal = kept.reduce((n, r) => n + energyOf(r).energyKcal, 0);
  const fromYours = rows?.filter((r) => r.source === "history" || r.source === "meal").length ?? 0;
  const skipped = rows?.filter((r) => r.skip).length ?? 0;

  const weighKg = weigh && !weigh.skip && Number(weigh.kg) >= 25 ? Number(weigh.kg) : undefined;
  const nothing = kept.length === 0 && !weighKg;

  const log = async () => {
    const items: DayCommitItem[] = kept.flatMap((r): DayCommitItem[] => {
      if (r.mealId != null) return [{ kind: "meal", mealId: r.mealId, slot: r.slot }];
      if (r.foodId != null) return [{ kind: "food", foodId: r.foodId, quantityG: r.quantityG, slot: r.slot }];
      if (r.estimate) return [{ kind: "ai", food: r.estimate, quantityG: r.quantityG, slot: r.slot }];
      return [];
    });
    if (!items.length && !weighKg) return;
    setBusy(true);
    setError(null);
    try {
      await apiLogDay(date, items, weighKg);
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-bg">
      <div className="mx-auto max-w-2xl px-4 pb-28 pt-4">
        <div className="sticky top-0 z-10 -mx-4 flex items-center gap-2 bg-bg px-4 py-1.5">
          <div className="min-w-0 flex-1">
            <div className="plaque !text-ai">Log with AI</div>
            <h2 className="font-display text-2xl font-bold tracking-tight">Check your day</h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close without logging"
            className="grid h-11 w-11 shrink-0 place-items-center bg-surface text-muted active:bg-raised"
          >
            <Icon name="x" className="h-[18px] w-[18px]" />
          </button>
        </div>

        <div className="ai-box mt-2 px-3.5 py-3 text-[14px] leading-relaxed text-muted">“{text}”</div>

        {!rows && !error && (
          <div className="mt-6 flex items-center gap-2.5 font-mono text-xs text-ai">
            <span className="dictate-spin h-[13px] w-[13px] border-2 border-ai border-r-transparent" aria-hidden />
            Reading your day and matching your foods…
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-center gap-2 bg-surface p-3 font-mono text-xs text-danger">
            <span className="flex-1">{error}</span>
            {!rows && (
              <button onClick={() => setAttempt((n) => n + 1)} className="min-h-[44px] bg-raised px-3 text-ink">
                Try again
              </button>
            )}
          </div>
        )}

        {rows && (
          <>
            <div className="mt-3 font-mono text-xs text-muted">
              {rows.length ? (
                <>
                  {rows.length} items · {groups.length} {groups.length === 1 ? "section" : "sections"} · {fromYours} from your history
                  {skipped ? ` · ${skipped} skipped` : ""}
                </>
              ) : (
                "No food in that message"
              )}
            </div>

            {weigh && (
              <section className="panel mt-3 px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <span aria-hidden className="h-[2px] w-2.5 bg-accent" />
                  <h3 className="flex-1 font-mono text-[12.5px] font-medium uppercase tracking-[0.1em]">Weigh-in</h3>
                  <span className="bg-raised px-1.5 py-[1px] font-mono text-[10.5px] text-muted">progress</span>
                </div>
                <div className={`mt-2 flex items-center gap-2 ${weigh.skip ? "opacity-50" : ""}`}>
                  <label className="flex items-center gap-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      value={weigh.kg}
                      disabled={weigh.skip}
                      onChange={(ev) => setWeigh({ ...weigh, kg: ev.target.value })}
                      aria-label="Weight in kg"
                      className="w-24 font-mono"
                    />
                    <span className="font-mono text-sm text-muted">kg</span>
                  </label>
                  <span className="min-w-0 flex-1 text-[12px] text-muted">
                    {weigh.existingKg != null ? `Replaces today's ${weigh.existingKg} kg` : ""}
                  </span>
                  <button
                    onClick={() => setWeigh({ ...weigh, skip: !weigh.skip })}
                    className="min-h-[44px] shrink-0 bg-raised px-3 font-mono text-xs"
                  >
                    {weigh.skip ? "Include" : "Skip"}
                  </button>
                </div>
              </section>
            )}

            {rows.length === 0 && !weigh && (
              <div className="mt-6 text-sm text-muted">No food found in that — try naming what you ate.</div>
            )}

            <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2.5">
              {groups.map((grp) => (
                <section key={grp.slot} className="panel px-3.5 pb-1.5 pt-2.5">
                  <div className="flex items-center gap-2">
                    <span aria-hidden className="h-[2px] w-2.5 bg-accent" />
                    <h3 className="flex-1 truncate font-mono text-[12.5px] font-medium uppercase tracking-[0.1em]">{grp.slot}</h3>
                    <span className="font-mono text-[13px]">
                      {kcal(grp.rows.filter((r) => !r.skip).reduce((n, r) => n + energyOf(r).energyKcal, 0))}
                    </span>
                  </div>
                  {grp.rows.map((r) => {
                    const e = energyOf(r);
                    const isOpen = open === r.key;
                    return (
                      <div key={r.key} className={`-mx-2 my-1 px-2 ${r.slotInferred && !r.skip ? "bg-raised" : ""}`}>
                        <button
                          onClick={() => setOpen(isOpen ? null : r.key)}
                          aria-expanded={isOpen}
                          className={`flex min-h-[52px] w-full items-center gap-3 py-1.5 text-left ${r.skip ? "opacity-50" : ""}`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className={`truncate text-[15px] ${r.skip ? "line-through" : ""}`}>{r.name}</div>
                            {r.duplicate && r.skip ? (
                              <div className="mt-0.5 text-[12px] text-muted">Already in {r.slot} today · skipped</div>
                            ) : (
                              <div className="mt-1 flex min-w-0 items-center gap-1.5">
                                <span className="shrink-0 font-mono text-[11px] text-muted">
                                  {r.mealId != null ? r.amountNote : `${g(r.quantityG)} g`}
                                  {r.mealId == null && r.amountNote && r.amountNote !== "last amount" ? ` · ${r.amountNote}` : ""}
                                </span>
                                <Tag source={r.source} extra={r.lastAmount ? "last amount" : undefined} />
                              </div>
                            )}
                          </div>
                          <span className="font-mono text-sm">{kcal(e.energyKcal)}</span>
                        </button>

                        {r.slotInferred && !r.skip && !isOpen && (
                          <div className="flex items-center gap-2 pb-2">
                            <span className="flex-1 text-[12px] text-muted">No section said — put in {r.slot}</span>
                            <select
                              value={r.slot}
                              onChange={(ev) => update(r.key, { slot: ev.target.value, slotInferred: false })}
                              aria-label={`Section for ${r.name}`}
                              className="min-h-[44px] max-w-[48%] font-mono text-xs capitalize"
                            >
                              {slots.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {isOpen && (
                          <div className="grid grid-cols-[minmax(0,1fr)] gap-2 pb-3">
                            <div
                              className={`grid items-end gap-2 ${
                                r.mealId == null ? "grid-cols-[6rem_minmax(0,1fr)_auto]" : "grid-cols-[minmax(0,1fr)_auto]"
                              }`}
                            >
                              {r.mealId == null && (
                                <label className="flex min-w-0 flex-col gap-1">
                                  <span className="plaque">Amount (g)</span>
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    value={r.quantityG}
                                    onChange={(ev) => {
                                      const v = Number(ev.target.value);
                                      if (v > 0) update(r.key, { quantityG: v, amountNote: null, lastAmount: false });
                                    }}
                                    className="w-full font-mono"
                                  />
                                </label>
                              )}
                              <label className="flex min-w-0 flex-1 flex-col gap-1">
                                <span className="plaque">Section</span>
                                <select
                                  value={r.slot}
                                  onChange={(ev) => update(r.key, { slot: ev.target.value, slotInferred: false })}
                                  className="w-full min-w-0 capitalize"
                                >
                                  {slots.map((s) => (
                                    <option key={s} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <button
                                onClick={() => update(r.key, { skip: !r.skip })}
                                className="min-h-[44px] bg-raised px-3 font-mono text-xs"
                              >
                                {r.skip ? (r.duplicate ? "Add anyway" : "Include") : "Skip"}
                              </button>
                            </div>
                            {r.mealId == null && (
                              <div className="font-mono text-[11px] text-muted">
                                P {g(e.proteinG)} · C {g(e.carbsG)} · F {g(e.fatG)}
                              </div>
                            )}
                            {r.alternatives.length > 0 && (
                              <div>
                                <div className="plaque mb-1">Other matches</div>
                                <div className="grid grid-cols-[minmax(0,1fr)] gap-1">
                                  {r.alternatives.map((a) => (
                                    <button
                                      key={a.foodId}
                                      onClick={() =>
                                        update(r.key, {
                                          source: "database",
                                          foodId: a.foodId,
                                          estimate: undefined,
                                          name: a.name,
                                          brand: a.brand,
                                          per100: a.per100,
                                          lastAmount: false,
                                          alternatives: r.alternatives.filter((x) => x.foodId !== a.foodId),
                                        })
                                      }
                                      className="flex min-h-[44px] items-center gap-2 bg-raised px-2.5 text-left active:bg-line"
                                    >
                                      <span className="min-w-0 flex-1 truncate text-[13px]">
                                        {a.name}
                                        {a.brand ? <span className="text-muted"> · {a.brand}</span> : null}
                                      </span>
                                      <span className="shrink-0 font-mono text-[11px] text-muted">
                                        {kcal((a.per100.energyKcal * r.quantityG) / 100)} kcal
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {r.duplicate && r.skip && !isOpen && (
                          <div className="pb-2">
                            <button
                              onClick={() => update(r.key, { skip: false })}
                              className="min-h-[44px] bg-raised px-3 font-mono text-xs"
                            >
                              Add anyway
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </section>
              ))}
            </div>

            {dropped.length > 0 && (
              <div className="mt-3 text-[12px] text-muted">Couldn't work out: {dropped.join(", ")}</div>
            )}
            {rows.length > 0 && (
              <div className="mt-3 text-center text-[12px] text-muted">Tap a row to change the amount, section or match</div>
            )}
          </>
        )}
      </div>

      {rows && (rows.length > 0 || weigh) && (
        <div
          className="fixed inset-x-0 bottom-0 z-20 border-t rule bg-bg px-4 pt-2.5"
          style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 10px)" }}
        >
          <button
            onClick={log}
            disabled={busy || nothing}
            className="btn-primary mx-auto flex min-h-[52px] w-full max-w-2xl items-center justify-center gap-2 text-[16px] font-semibold disabled:opacity-40"
          >
            {busy
              ? "Logging…"
              : kept.length
                ? `Log ${kept.length} ${kept.length === 1 ? "item" : "items"}${weighKg ? " + weight" : ""}`
                : "Log weight"}
            {!busy && kept.length > 0 && <span className="font-mono text-[13px] font-medium">· {kcal(keptKcal)} kcal</span>}
          </button>
        </div>
      )}
    </div>
  );
}
