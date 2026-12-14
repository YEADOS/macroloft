import { useState } from "react";
import { Link } from "react-router";
import Icon from "./Icon";
import { useAiConfig } from "../lib/api";
import type { AddStart } from "./AddSheet";

/**
 * The diary's AI key: one tap opens the three ways in — describe it (typed or
 * spoken), photograph the plate, or scan a nutrition label. Photo and Label
 * open the camera straight from the key, so the shot is already taken when
 * the add sheet appears; Describe lands on the description box.
 */
export default function AiLauncher({
  onPick,
}: {
  onPick: (start: AddStart, files?: File[]) => void;
}) {
  const ai = useAiConfig();
  const [open, setOpen] = useState(false);

  if (!ai.data) return null;
  if (!ai.data.enabled)
    return (
      <Link
        to="/settings"
        className="panel flex min-h-[48px] items-center gap-2.5 px-3.5 font-mono text-xs text-muted active:bg-raised"
      >
        <Icon name="sparkle" className="h-4 w-4" />
        AI logging is off — turn it on in Settings ›
      </Link>
    );

  const key =
    "flex min-h-[64px] cursor-pointer flex-col items-center justify-center gap-1.5 bg-surface text-[12.5px] active:bg-raised md:hover:bg-raised";
  const filePick = (start: AddStart, multiple: boolean) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length) return;
    setOpen(false);
    onPick(start, multiple ? files : files.slice(0, 1));
  };

  return (
    <div className="ai-box">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-[52px] w-full items-center gap-3 px-3.5 text-left"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center bg-ai text-on-ai">
          <Icon name="sparkle" className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">Log with AI</span>
          <span className="block truncate font-mono text-[11px] text-muted">
            Say it, snap it, or scan the label
          </span>
        </span>
        <span className={`text-muted transition-transform ${open ? "rotate-180" : ""}`}>
          <Icon name="down" />
        </span>
      </button>

      {open && (
        <div className="grid grid-cols-3 gap-1.5 px-2 pb-2">
          <button onClick={() => { setOpen(false); onPick("describe"); }} className={key}>
            <Icon name="mic" className="h-5 w-5 text-ai" />
            Describe
          </button>
          <label className={key}>
            <Icon name="camera" className="h-5 w-5 text-ai" />
            Photo
            <input type="file" accept="image/*" multiple className="hidden" onChange={filePick("photo", true)} />
          </label>
          <label className={key}>
            <Icon name="label" className="h-5 w-5 text-ai" />
            Label scan
            <input type="file" accept="image/*" className="hidden" onChange={filePick("label", false)} />
          </label>
        </div>
      )}
    </div>
  );
}
