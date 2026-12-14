import { useSearchParams } from "react-router";
import Insights from "./Insights";
import Weight from "./Weight";

/** Weight and intake trends: both answer "how am I tracking?". Weight leads —
 *  it's the daily job (log today's weigh-in), intake is the deeper look. */
export default function Progress() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "intake" ? "intake" : "weight";

  return (
    <div>
      <header className="mb-5">
        <div className="plaque">Progress</div>
        <h1 className="font-display text-3xl font-bold tracking-tight">
          {tab === "weight" ? "Weight" : "Intake"}
        </h1>
      </header>

      <div className="mb-6 inline-flex font-mono text-[11px] uppercase tracking-[0.08em]" role="tablist">
        {(
          [
            ["weight", "Weight"],
            ["intake", "Intake"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setParams(key === "intake" ? { tab: "intake" } : {}, { replace: true })}
            className={`min-h-[40px] px-4 ${
              tab === key ? "panel text-ink shadow-[inset_0_-2px_0_var(--accent)]" : "text-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "weight" ? <Weight /> : <Insights />}
    </div>
  );
}
