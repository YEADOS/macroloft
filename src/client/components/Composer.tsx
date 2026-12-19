import { useLayoutEffect, useRef, type ReactNode } from "react";
import Icon from "./Icon";
import { clock, MAX_MS, useDictate, WARN_MS } from "./Dictate";

/**
 * The AI description box: one field with its keys inside it, chat-composer
 * style — the text gets the full width, and the mic and send keys sit on a row
 * along the bottom where the thumb is. Recording and transcribing show on that
 * same row, so the box never changes shape while you talk; the field grows
 * with the text up to a few lines and then scrolls inside itself, so a long
 * transcript can't push the sheet around under your finger.
 */

/** Tallest the field grows before it scrolls internally (~5 lines at 16px). */
const MAX_FIELD_PX = 136;

export default function Composer({
  id,
  value,
  onChange,
  onSubmit,
  canSubmit,
  busy,
  busyLabel = "Working…",
  submitLabel,
  placeholder,
  autoFocus,
  maxLength = 500,
  variant = "box",
  extraKeys,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  /** Whether the send key is live (besides recording/busy, which always lock it). */
  canSubmit: boolean;
  busy?: boolean;
  busyLabel?: string;
  /** What the send key does, for screen readers: "Estimate", "Fill". */
  submitLabel: string;
  placeholder?: string;
  autoFocus?: boolean;
  maxLength?: number;
  /**
   * "box" (default): a roomy field with its keys on a row underneath.
   * "bar": one line with the keys beside it, for pinning above the tab bar;
   * the mic becomes the send key once there's text, chat-app style.
   */
  variant?: "box" | "bar";
  /** Extra keys before the mic in the bar (photo, label scan); hidden while there's text. */
  extraKeys?: ReactNode;
}) {
  const d = useDictate({ value, onChange });
  const field = useRef<HTMLTextAreaElement>(null);
  const lastLen = useRef(value.length);

  // Grow with the text, then scroll inside. When a transcript lands (a jump in
  // length, not a keystroke), show its end — that's the bit you just said.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, MAX_FIELD_PX)}px`;
    if (value.length - lastLen.current > 1 && document.activeElement !== el) el.scrollTop = el.scrollHeight;
    lastLen.current = value.length;
  }, [value]);

  const talking = d.phase !== "idle";
  const sendLive = canSubmit && !busy && !talking;
  const remaining = MAX_MS - d.elapsed;

  const status =
    d.phase === "starting" ? (
      <span className="text-muted">Allow the mic…</span>
    ) : d.phase === "recording" ? (
      <span className="flex items-center gap-2 text-ai">
        <span className="flex h-[16px] items-center gap-[2px]" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} ref={d.barRef(i)} className="rec-bar h-full w-[3px] bg-ai" />
          ))}
        </span>
        <span className="tabular-nums">
          {remaining <= WARN_MS ? `${clock(remaining)} left` : clock(d.elapsed)}
        </span>
        <span className="truncate text-muted">tap ■ when done</span>
      </span>
    ) : d.phase === "transcribing" ? (
      <span className="flex items-center gap-2 text-ai">
        <span className="dictate-spin h-[12px] w-[12px] border-2 border-ai border-r-transparent" aria-hidden />
        Transcribing…
      </span>
    ) : busy ? (
      <span className="flex items-center gap-2 text-ai">
        <span className="dictate-spin h-[12px] w-[12px] border-2 border-ai border-r-transparent" aria-hidden />
        {busyLabel}
      </span>
    ) : null;

  const key = "flex h-11 w-11 shrink-0 items-center justify-center disabled:opacity-35";

  const discardKey = d.phase === "recording" && (
    <button type="button" onClick={d.cancel} aria-label="Discard recording" className={`${key} text-muted active:text-ink`}>
      <Icon name="x" className="h-5 w-5" />
    </button>
  );
  const micKey = d.supported && (
    <button
      type="button"
      onClick={d.onTap}
      disabled={busy && !talking}
      aria-label={
        d.phase === "recording"
          ? "Stop recording"
          : d.phase === "idle"
            ? "Dictate"
            : d.phase === "starting"
              ? "Cancel"
              : "Cancel transcription"
      }
      aria-pressed={d.phase === "recording"}
      className={`${key} ${d.phase === "recording" ? "bg-ai text-on-ai" : "text-ai active:bg-raised"}`}
    >
      {d.phase === "recording" ? (
        <span className="h-3.5 w-3.5 bg-on-ai" aria-hidden />
      ) : d.phase === "idle" ? (
        <Icon name="mic" className="h-[22px] w-[22px]" />
      ) : (
        <Icon name="x" className="h-5 w-5" />
      )}
    </button>
  );
  const sendKey = (
    <button type="button" onClick={onSubmit} disabled={!sendLive} aria-label={submitLabel} className={`${key} bg-ai text-on-ai`}>
      <Icon name="right" className="h-5 w-5" strokeWidth={2.2} />
    </button>
  );
  const errorBox = d.error && (
    <button
      type="button"
      role="alert"
      onClick={d.onErrorTap}
      className="mt-1.5 flex min-h-[44px] w-full items-center border border-danger bg-raised px-3 py-2 text-left font-mono text-[11px] leading-snug text-danger"
    >
      {d.error}
    </button>
  );
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends on a keyboard-and-mouse device; on a phone it's a newline.
    if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) {
      e.preventDefault();
      if (sendLive) onSubmit();
    }
  };

  if (variant === "bar") {
    const typed = value.trim().length > 0;
    return (
      <div>
        {errorBox && <div className="mb-1.5">{errorBox}</div>}
        <div className="composer composer-bar" data-active={talking || undefined}>
          {status && (
            <div className="px-3 pt-2 font-mono text-[11px]" aria-live="polite">
              {status}
            </div>
          )}
          <div className="flex items-end gap-0.5 p-1">
            <textarea
              ref={field}
              id={id}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={onKeyDown}
              disabled={busy}
              rows={1}
              maxLength={maxLength}
              placeholder={placeholder}
              className="composer-field composer-field-bar min-w-0 flex-1"
            />
            {!typed && !talking && !busy && extraKeys}
            {discardKey}
            {(!typed || talking) && micKey}
            {typed && !talking && sendKey}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div
        className="composer"
        data-active={talking || undefined}
        onClick={(e) => {
          // A tap on the box's padding or status row lands in the field.
          if (e.target === e.currentTarget) field.current?.focus();
        }}
      >
        <textarea
          ref={field}
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={busy}
          autoFocus={autoFocus}
          rows={2}
          maxLength={maxLength}
          placeholder={placeholder}
          className="composer-field"
        />
        <div className="flex items-center gap-1.5 pb-1.5 pl-3 pr-1.5">
          <div className="min-w-0 flex-1 font-mono text-[11px]" aria-live="polite">
            {status}
          </div>

          {discardKey}
          {micKey}
          {sendKey}
        </div>
      </div>

      {errorBox}
    </div>
  );
}
