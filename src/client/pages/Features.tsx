/**
 * A plain running list of what the app does — a memory aid, not marketing.
 * One line per feature: name + a ≤6-word description. Add a tuple to grow it.
 */
const FEATURES: [name: string, desc: string][] = [
  ["Food diary", "Daily log by meal slot"],
  ["Food search", "AFCD + Open Food Facts"],
  ["Recent foods", "One-tap relog, last portion"],
  ["Log with AI", "Diary key: describe, photo, label"],
  ["AI describe", "Type or say it, get macros"],
  ["AI photo estimation", "Snap a plate, get macros"],
  ["Label scanner", "Read a panel, per serving"],
  ["Voice dictation", "Speak into description boxes"],
  ["Quick macros", "Raw P/C/F, or AI-filled"],
  ["Barcode scanner", "Scan packaged foods in"],
  ["Custom foods", "Your own foods, per serving"],
  ["Saved meals", "Build and reuse combos"],
  ["Meal groups", "Logged-together rows stay one block"],
  ["Scan photos", "The picture behind each AI log"],
  ["Day timeline", "Entries laid out by time"],
  ["Weight tracking", "Log, last 7, trend chart"],
  ["Insights", "Intake trends and macro breakdowns"],
  ["Targets", "Daily calories, macros, goal weight"],
  ["Unit converter", "kJ, kcal, lb, kg, in"],
  ["Pepsi Max counter", "Tally cans per day"],
  ["MCP server", "Claude logs food for you"],
  ["Light / dark theme", "Steel sheet, day and night"],
];

export default function Features() {
  return (
    <div className="max-w-lg">
      <header className="mb-7">
        <div className="plaque">More</div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Features</h1>
      </header>

      <ul className="panel px-4 py-1">
        {FEATURES.map(([name, desc]) => (
          <li
            key={name}
            className="flex items-baseline gap-3 border-b rule py-3 last:border-0"
          >
            <span className="mt-2 h-[2px] w-2.5 shrink-0 self-start bg-accent" />
            <div className="min-w-0">
              <div className="text-sm font-semibold">{name}</div>
              <div className="text-xs text-muted">{desc}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
