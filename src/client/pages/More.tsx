import { Link } from "react-router";
import Icon, { type IconName } from "../components/Icon";
import { toggleTheme } from "../lib/theme";

/**
 * Phone-only hub for everything that doesn't earn a tab. Desktop reaches the
 * same pages from the rail's secondary links.
 */
const LINKS: { to: string; label: string; desc: string; icon: IconName }[] = [
  { to: "/goals", label: "Targets", desc: "Daily calories, macros and goal weight", icon: "target" },
  { to: "/settings", label: "Settings", desc: "AI photo estimation, provider and key", icon: "gear" },
  { to: "/convert", label: "Convert", desc: "kJ ⇄ kcal · lb ⇄ kg · in ⇄ mm", icon: "swap" },
  { to: "/features", label: "Features", desc: "Everything MacroLoft does", icon: "list" },
];

export default function More() {
  return (
    <div className="max-w-lg">
      <header className="mb-6">
        <div className="plaque">More</div>
        <h1 className="font-display text-3xl font-bold tracking-tight">Tools & settings</h1>
      </header>

      <div className="panel flex flex-col px-1 py-1">
        {LINKS.map((l) => (
          <Link
            key={l.to}
            to={l.to}
            className="flex min-h-[56px] items-center gap-3.5 px-3 py-2.5 active:bg-raised"
          >
            <span className="text-muted"><Icon name={l.icon} className="h-[18px] w-[18px]" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium">{l.label}</span>
              <span className="block truncate text-xs text-muted">{l.desc}</span>
            </span>
            <span className="text-muted"><Icon name="right" /></span>
          </Link>
        ))}
        <button
          onClick={toggleTheme}
          className="flex min-h-[56px] items-center gap-3.5 px-3 py-2.5 text-left active:bg-raised"
        >
          <span className="text-muted"><Icon name="moon" className="h-[18px] w-[18px]" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium">Light / dark</span>
            <span className="block text-xs text-muted">Switch the theme on this device</span>
          </span>
        </button>
      </div>
    </div>
  );
}
