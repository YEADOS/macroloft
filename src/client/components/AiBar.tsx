import { useId, useState } from "react";
import { Link } from "react-router";
import Icon from "./Icon";
import Composer from "./Composer";
import { useAiConfig } from "../lib/api";
import type { AddStart } from "./AddSheet";

/**
 * The diary's AI front door: one line pinned above the phone's tab bar (inline
 * on wider screens). Type or say what you ate and send it; the photo and label
 * keys open the camera straight away, so the shot is taken before the add
 * sheet appears. The keys step aside once there's text, chat-app style.
 */
export default function AiBar({
  onDescribe,
  onPick,
}: {
  onDescribe: (text: string) => void;
  onPick: (start: AddStart, files: File[]) => void;
}) {
  const ai = useAiConfig();
  const [text, setText] = useState("");
  // The diary mounts one bar per layout (phone pin, tablet, side panel): unique ids.
  const id = useId();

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

  const filePick = (start: AddStart, multiple: boolean) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length) onPick(start, multiple ? files : files.slice(0, 1));
  };
  // <label> around a hidden file input: a tap opens the camera/picker directly.
  const key = "flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center text-ai active:bg-raised";

  return (
    <Composer
      id={id}
      variant="bar"
      value={text}
      onChange={setText}
      onSubmit={() => {
        const t = text.trim();
        if (!t) return;
        onDescribe(t);
        setText("");
      }}
      canSubmit={text.trim().length > 0}
      submitLabel="Log it"
      placeholder="Tell me what you ate…"
      maxLength={2000}
      extraKeys={
        <>
          <label className={key} aria-label="Photo of a meal">
            <Icon name="camera" className="h-[21px] w-[21px]" />
            <input type="file" accept="image/*" multiple className="hidden" onChange={filePick("photo", true)} />
          </label>
          <label className={key} aria-label="Scan a nutrition label">
            <Icon name="label" className="h-[21px] w-[21px]" />
            <input type="file" accept="image/*" className="hidden" onChange={filePick("label", false)} />
          </label>
        </>
      }
    />
  );
}
