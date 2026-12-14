import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";

/**
 * Mic key for a description box: speak "a flat white and a banana" and the
 * words land in the field. Uses the browser's own speech recognition (needs
 * HTTPS — the tailnet URL is), and renders nothing where the browser has none,
 * so the keyboard's dictation key is the fallback there.
 */
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

const SpeechCtor: (new () => Recognition) | undefined =
  typeof window === "undefined"
    ? undefined
    : (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

export default function Dictate({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  // Text already in the box when listening began; speech is appended after it.
  const base = useRef("");

  useEffect(() => () => rec.current?.stop(), []);

  if (!SpeechCtor) return null;

  const toggle = () => {
    if (listening) {
      rec.current?.stop();
      return;
    }
    setError(null);
    const r = new SpeechCtor();
    r.lang = navigator.language || "en-AU";
    r.interimResults = true;
    r.continuous = false;
    base.current = value.trim();
    r.onresult = (e) => {
      const said = Array.from(e.results)
        .map((res) => res[0]?.transcript ?? "")
        .join("")
        .trim();
      onChange(base.current ? `${base.current} ${said}` : said);
    };
    r.onerror = (e) => {
      if (e.error !== "no-speech" && e.error !== "aborted")
        setError(e.error === "not-allowed" ? "Microphone blocked" : "Didn't catch that");
    };
    r.onend = () => setListening(false);
    rec.current = r;
    r.start();
    setListening(true);
  };

  return (
    <span className="inline-flex items-center gap-2">
      {error && <span className="font-mono text-[11px] text-danger">{error}</span>}
      <button
        type="button"
        onClick={toggle}
        disabled={disabled}
        aria-label={listening ? "Stop dictating" : "Dictate"}
        aria-pressed={listening}
        className={`flex h-11 min-w-11 items-center justify-center gap-1.5 border px-2.5 font-mono text-[11px] disabled:opacity-40 ${
          listening ? "border-ai bg-ai text-on-ai" : "rule text-muted active:bg-raised md:hover:text-ink"
        }`}
      >
        <Icon name="mic" className="h-[18px] w-[18px]" />
        {listening ? "Listening…" : "Speak"}
      </button>
    </span>
  );
}
