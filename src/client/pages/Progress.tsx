import { useSearchParams } from "react-router";
import Insights from "./Insights";
import Weight from "./Weight";

/** Intake trends and weight, one tab: both answer "how am I tracking?" */
export default function Progress() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "weight" ? "weight" : "intake";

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
            ["intake", "Intake"],
            ["weight", "Weight"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setParams(key === "weight" ? { tab: "weight" } : {}, { replace: true })}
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
