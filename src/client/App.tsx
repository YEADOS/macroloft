import { Link, Navigate, NavLink, Route, Routes } from "react-router";
import Diary from "./pages/Diary";
import Foods from "./pages/Foods";
import Progress from "./pages/Progress";
import Goals from "./pages/Goals";
import Settings from "./pages/Settings";
import Convert from "./pages/Convert";
import Features from "./pages/Features";
import More from "./pages/More";
import { PepsiRail } from "./components/PepsiCounter";
import Icon, { type IconName } from "./components/Icon";
import { toggleTheme } from "./lib/theme";

// Primary nav is labels only — the active one gets an accent bar, no icons.
const tabs = [
  { to: "/", label: "Diary", rail: "Diary" },
  { to: "/foods", label: "Foods", rail: "Foods & meals" },
  { to: "/progress", label: "Progress", rail: "Progress" },
];

const secondary: { to: string; label: string; icon: IconName }[] = [
  { to: "/goals", label: "Targets", icon: "target" },
  { to: "/settings", label: "Settings", icon: "gear" },
  { to: "/convert", label: "Convert", icon: "swap" },
  { to: "/features", label: "Features", icon: "list" },
];

/** Pages that live behind More on the phone — the More tab lights up for them. */
const MORE_PATHS = ["/more", "/goals", "/settings", "/convert", "/features"];

function MobileTab({ to, label, also = [] }: { to: string; label: string; also?: string[] }) {
  return (
    <NavLink
      to={to}
      end={to === "/"}
      className={({ isActive }) => {
        const on = isActive || also.some((p) => location.pathname.startsWith(p));
        return `relative flex h-full flex-1 items-center justify-center font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] ${
          on
            ? "text-ink before:absolute before:inset-x-[26%] before:top-0 before:h-[2px] before:bg-accent"
            : "text-muted"
        }`;
      }}
    >
      {label}
    </NavLink>
  );
}

export default function App() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-[1280px] md:gap-8 md:px-6">
      {/* desktop rail */}
      <nav className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col border-r rule bg-bg py-8 pr-4 md:flex">
        <Link to="/" className="mb-9 flex items-center gap-2.5 px-2.5 font-mono text-sm font-medium uppercase tracking-[0.12em]">
          <span className="grid h-[18px] w-[18px] place-items-center border-[1.5px] border-ink">
            <span className="h-1.5 w-1.5 bg-accent" />
          </span>
          MacroLoft
        </Link>
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.to === "/"}
            className={({ isActive }) =>
              `px-2.5 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.08em] transition-colors ${
                isActive || (t.to === "/progress" && /^\/(insights|weight)/.test(location.pathname))
                  ? "text-ink shadow-[inset_2px_0_0_var(--accent)]"
                  : "text-muted hover:text-ink"
              }`
            }
          >
            {t.rail}
          </NavLink>
        ))}
        <PepsiRail />
        <div className="mt-auto flex flex-col">
          {secondary.map((s) => (
            <NavLink
              key={s.to}
              to={s.to}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-2.5 py-1.5 text-[13px] ${isActive ? "text-ink" : "text-muted hover:text-ink"}`
              }
            >
              <Icon name={s.icon} />
              {s.label}
            </NavLink>
          ))}
          <button
            onClick={toggleTheme}
            className="flex items-center gap-2.5 px-2.5 py-1.5 text-left text-[13px] text-muted hover:text-ink"
          >
            <Icon name="moon" />
            Light / dark
          </button>
        </div>
      </nav>

      <main className="min-w-0 flex-1 px-4 pb-28 pt-5 md:px-0 md:pb-16 md:pt-8">
        <Routes>
          <Route path="/" element={<Diary />} />
          <Route path="/foods" element={<Foods />} />
          <Route path="/progress" element={<Progress />} />
          <Route path="/insights" element={<Navigate to="/progress" replace />} />
          <Route path="/weight" element={<Navigate to="/progress?tab=weight" replace />} />
          <Route path="/goals" element={<Goals />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/convert" element={<Convert />} />
          <Route path="/features" element={<Features />} />
          <Route path="/more" element={<More />} />
        </Routes>
      </main>

      {/* mobile bottom bar: four labels around a centre Log key */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-strong bg-bg md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="flex h-[60px] items-stretch">
          <MobileTab to="/" label="Diary" />
          <MobileTab to="/foods" label="Foods" />
          <div className="flex w-16 shrink-0 items-start justify-center">
            {/* Opens the add sheet on the diary, aimed at the section for this time of day. */}
            <Link
              to="/?log=1"
              aria-label="Log food"
              className="btn-primary -mt-4 grid h-[52px] w-[52px] place-items-center active:scale-95"
            >
              <Icon name="plus" className="h-6 w-6" strokeWidth={2} />
            </Link>
          </div>
          <MobileTab to="/progress" label="Progress" also={["/insights", "/weight"]} />
          <MobileTab to="/more" label="More" also={MORE_PATHS} />
        </div>
      </nav>
    </div>
  );
}
