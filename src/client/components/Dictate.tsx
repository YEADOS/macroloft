import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import { apiTranscribe } from "../lib/api";

/**
 * Mic key for a description box: tap, say "a flat white and a banana", tap
 * again, and the words are appended to the field.
 *
 * It records with MediaRecorder and transcribes on the server through the
 * configured AI provider (`POST /api/ai/transcribe`), rather than the browser's
 * Web Speech API: that API isn't exposed to iOS home-screen web apps at all,
 * and where it does exist it end-points on the first pause and can sit on
 * "listening" with no result and no end event. Recording only stops when you
 * tap again (or at the 3-minute cap, counted down in the key), and every phase
 * — asking for the mic, recording, transcribing — can be left with one tap.
 */

type Phase = "idle" | "starting" | "recording" | "transcribing";

/** Safety cap only — the user is the one who ends a recording. */
const MAX_MS = 180_000;
/** When to start showing the countdown instead of the elapsed time. */
const WARN_MS = 30_000;
/**
 * Loudest RMS (0..1) a clip must reach to be worth sending. Speech into a phone
 * mic sits well above 0.05; noise-suppressed room tone well below 0.01. The
 * gate exists because the model invents speech for a silent clip (tested:
 * Gemini "hears" whole sentences in 3 s of silence), so a pocket tap would
 * otherwise drop a made-up meal into the field.
 */
const SPEECH_RMS = 0.015;
/** A second tap this soon after the last is the same tap delivered twice. */
const TAP_GAP_MS = 400;

// In preference order. Chrome/Android/Firefox record webm+opus; iOS Safari only
// records mp4 (AAC). The server maps whichever we get to the provider's format.
const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

function pickMime(): string | undefined {
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return undefined;
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m));
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const buzz = (pattern: number | number[]) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {}
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(new Error("Couldn't read the recording"));
    r.readAsDataURL(blob);
  });
}

function micError(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Mic blocked — allow it in the browser's site settings";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone found";
  if (name === "NotReadableError") return "Mic is busy in another app";
  return "Couldn't start the mic";
}

export default function Dictate({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Set when the clip was recorded fine but didn't make it through the upload:
  // the error bubble then retries with the same clip instead of losing it.
  const [canRetry, setCanRetry] = useState(false);
  const lastClip = useRef<Blob | null>(null);
  const lastTap = useRef(0);

  // Latest props, so a transcript that lands seconds later appends to what the
  // box holds *then* (the user may have typed meanwhile), not a stale snapshot.
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const phaseRef = useRef<Phase>("idle");
  const setP = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  // Everything a session holds, so cleanup can always reach it.
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const audioCtx = useRef<AudioContext | null>(null);
  const raf = useRef(0);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  const watchdog = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abort = useRef<AbortController | null>(null);
  const startedAt = useRef(0);
  // Bumped on every new session/cancel; async continuations from an older one bail.
  const session = useRef(0);
  const mounted = useRef(true);
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  // Loudest level heard this session, and whether the meter really ran (an
  // AudioContext iOS left suspended reads flat zero — never gate on that).
  const peak = useRef(0);
  const meterLive = useRef(false);

  /** Release the mic (so the OS recording indicator goes away) and all timers. */
  const stopTimers = () => {
    cancelAnimationFrame(raf.current);
    if (tick.current) clearInterval(tick.current);
    if (watchdog.current) clearTimeout(watchdog.current);
    tick.current = watchdog.current = null;
  };
  const releaseMic = () => {
    stopTimers();
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    audioCtx.current?.close().catch(() => {});
    audioCtx.current = null;
  };

  /** Drop the whole session: mic, recorder, pending request. Never throws. */
  const reset = () => {
    session.current++;
    const r = recorder.current;
    recorder.current = null;
    if (r) {
      r.ondataavailable = r.onstop = null;
      try {
        if (r.state !== "inactive") r.stop();
      } catch {}
    }
    releaseMic();
    chunks.current = [];
    abort.current?.abort();
    abort.current = null;
    if (mounted.current) {
      setP("idle");
      setElapsed(0);
    }
  };

  const fail = (msg: string, retry = false) => {
    reset();
    if (!retry) lastClip.current = null;
    if (mounted.current) {
      setError(msg);
      setCanRetry(retry);
    }
    buzz([30, 60, 30]);
  };

  useEffect(() => {
    if (!error) return;
    // A retry offer holds the only copy of what you said: give it longer.
    const t = setTimeout(() => setError(null), canRetry ? 20000 : 6000);
    return () => clearTimeout(t);
  }, [error, canRetry]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      reset(); // sheet closed / tab switched mid-recording: drop it, free the mic
    };
  }, []);

  // Leaving the app mid-recording: iOS cuts the mic anyway, so finish and
  // transcribe what we have rather than coming back to a dead "recording" key.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden" && phaseRef.current === "recording") finish();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);

  const transcribe = async (blob: Blob, id: number) => {
    if (blob.size === 0) return fail("Nothing was recorded — try again");
    if (meterLive.current && peak.current < SPEECH_RMS)
      return fail("Didn't hear anything — speak closer to the mic");
    setP("transcribing");
    lastClip.current = blob;
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const b64 = await blobToBase64(blob);
      if (id !== session.current) return;
      let text: string;
      try {
        ({ text } = await apiTranscribe(b64, blob.type || "audio/webm", ctrl.signal));
      } catch (e) {
        // "Load failed" (WebKit) / "Failed to fetch": the request never got an
        // answer, usually the VPN waking up. Once more, then offer a retry.
        if (!(e instanceof TypeError) || id !== session.current) throw e;
        await new Promise((r) => setTimeout(r, 800));
        if (id !== session.current) return;
        try {
          ({ text } = await apiTranscribe(b64, blob.type || "audio/webm", ctrl.signal));
        } catch (e2) {
          if (id !== session.current || (e2 as Error).name === "AbortError") return;
          if (e2 instanceof TypeError) return fail("Couldn't reach the server — tap to retry", true);
          throw e2;
        }
      }
      if (id !== session.current || !mounted.current) return;
      lastClip.current = null;
      const said = text.trim();
      if (!said) return fail("Didn't catch any words — try again");
      const base = valueRef.current.trim();
      onChangeRef.current(base ? `${base} ${said}` : said);
      buzz(15);
      abort.current = null;
      setP("idle");
    } catch (e) {
      if (id !== session.current || (e as Error).name === "AbortError") return;
      fail((e as Error).message || "Transcription failed");
    }
  };

  /** Stop recording and hand the clip to the server. */
  const finish = () => {
    const r = recorder.current;
    if (!r || phaseRef.current !== "recording") return;
    const id = session.current;
    buzz([10, 40, 10]);
    stopTimers();
    setP("transcribing");
    let flushed = false;
    const done = () => {
      if (flushed || id !== session.current) return;
      flushed = true;
      releaseMic(); // only now: stopping the tracks first can truncate Safari's file
      recorder.current = null;
      const type = r.mimeType || chunks.current[0]?.type || "audio/webm";
      const blob = new Blob(chunks.current, { type });
      chunks.current = [];
      void transcribe(blob, id);
    };
    r.onstop = done;
    // Some engines have been known to skip `stop`; don't wait on it forever.
    // But iOS can take a few seconds to hand over the encoded clip, and
    // flushing before it arrives throws the whole recording away: if nothing
    // has come yet, ask for the data and give it longer.
    watchdog.current = setTimeout(() => {
      if (chunks.current.length) return done();
      try {
        if (r.state === "recording") r.requestData();
      } catch {}
      watchdog.current = setTimeout(done, 6000);
    }, 2500);
    try {
      if (r.state !== "inactive") r.stop();
      else done();
    } catch {
      done();
    }
  };

  /** Live mic-level bars: drawn straight to the DOM, no re-render per frame. */
  const startMeter = (s: MediaStream, ctx: AudioContext | null) => {
    if (!ctx) return;
    try {
      const src = ctx.createMediaStreamSource(s);
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      const draw = () => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i]! - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / buf.length);
        if (ctx.state === "running") {
          meterLive.current = true;
          if (rms > peak.current) peak.current = rms;
        }
        const level = Math.min(1, rms * 4);
        bars.current.forEach((b, i) => {
          if (b) b.style.transform = `scaleY(${Math.max(0.2, Math.min(1, level * [0.7, 1, 0.85][i]!))})`;
        });
        raf.current = requestAnimationFrame(draw);
      };
      draw();
    } catch {
      // the meter is decoration — recording works without it
    }
  };

  const start = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia)
      return fail(window.isSecureContext ? "This browser can't record audio" : "The mic needs the HTTPS address");
    if (typeof MediaRecorder === "undefined") return fail("This browser can't record audio — use the keyboard's mic key");

    const id = ++session.current;
    setP("starting"); // covers the first-time permission prompt; tap again cancels
    // Create the AudioContext inside the tap so iOS lets it run.
    let ctx: AudioContext | null = null;
    try {
      const AC = window.AudioContext ?? (window as any).webkitAudioContext;
      ctx = AC ? new AC() : null;
      ctx?.resume().catch(() => {}); // still inside the gesture
    } catch {}
    peak.current = 0;
    meterLive.current = false;
    audioCtx.current = ctx;

    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (e) {
      if (id !== session.current) return;
      return fail(micError(e));
    }
    if (id !== session.current || !mounted.current) {
      s.getTracks().forEach((t) => t.stop()); // cancelled while the prompt was up
      return;
    }
    stream.current = s;

    let r: MediaRecorder;
    try {
      const mimeType = pickMime();
      r = new MediaRecorder(s, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32_000 });
    } catch {
      try {
        r = new MediaRecorder(s);
      } catch {
        return fail("This browser can't record audio — use the keyboard's mic key");
      }
    }
    chunks.current = [];
    r.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.current.push(e.data);
    };
    r.onerror = () => {
      if (id === session.current) fail("Recording failed — try again");
    };
    // The OS took the mic away (call, Siri, unplugged headset): keep what we got.
    s.getAudioTracks().forEach((t) => (t.onended = () => id === session.current && finish()));
    recorder.current = r;

    try {
      r.start(); // one blob at stop — the most reliable shape on Safari
    } catch {
      return fail("Couldn't start recording — try again");
    }
    ctx?.resume().catch(() => {});
    startMeter(s, ctx);
    startedAt.current = Date.now();
    setElapsed(0);
    tick.current = setInterval(() => {
      const ms = Date.now() - startedAt.current;
      setElapsed(ms);
      if (ms >= MAX_MS) finish();
    }, 250);
    setP("recording");
    buzz(15);
  };

  // One key, four phases; each tap has exactly one meaning, so a double tap
  // can't start two sessions — the second tap simply undoes the first.
  const onTap = () => {
    const now = Date.now();
    if (now - lastTap.current < TAP_GAP_MS) return; // one tap, delivered twice
    lastTap.current = now;
    switch (phaseRef.current) {
      case "idle":
        setCanRetry(false);
        lastClip.current = null;
        void start();
        break;
      case "starting":
        reset(); // gave up on the permission prompt
        break;
      case "recording":
        finish();
        break;
      case "transcribing":
        reset(); // cancel — the field is left untouched
        break;
    }
  };

  const remaining = MAX_MS - elapsed;
  const label =
    phase === "starting"
      ? "Allow mic…"
      : phase === "recording"
        ? remaining <= WARN_MS
          ? `${clock(remaining)} left`
          : clock(elapsed)
        : phase === "transcribing"
          ? "Transcribing…"
          : "Speak";
  const aria =
    phase === "recording"
      ? "Stop recording"
      : phase === "transcribing"
        ? "Cancel transcription"
        : phase === "starting"
          ? "Cancel"
          : "Dictate";
  const active = phase !== "idle";

  return (
    <span className="relative inline-flex shrink-0">
      {/* Errors float under the key rather than beside it, so the row never
          reflows; tap to dismiss, or they clear on the next tap of the key. */}
      {error && (
        <button
          type="button"
          role="alert"
          onClick={() => {
            const clip = lastClip.current;
            setError(null);
            setCanRetry(false);
            if (canRetry && clip && phaseRef.current === "idle") void transcribe(clip, ++session.current);
          }}
          className="absolute right-0 top-full z-10 mt-1 w-max max-w-[16rem] border border-danger bg-raised px-2.5 py-2 text-left font-mono text-[11px] leading-snug text-danger"
        >
          {error}
        </button>
      )}
      <button
        type="button"
        onClick={onTap}
        disabled={disabled && !active}
        aria-label={aria}
        aria-pressed={phase === "recording"}
        className={`flex h-11 w-[10.5rem] shrink-0 items-center justify-center gap-2 border px-2.5 font-mono text-[11px] tabular-nums disabled:opacity-40 ${
          active ? "border-ai bg-ai text-on-ai" : "border-ai text-ai active:bg-raised"
        }`}
      >
        {phase === "recording" ? (
          <span className="flex h-[18px] w-[18px] items-center justify-center gap-[2px]" aria-hidden>
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                ref={(el) => {
                  bars.current[i] = el;
                }}
                className="rec-bar h-full w-[3px] bg-on-ai"
              />
            ))}
          </span>
        ) : phase === "transcribing" || phase === "starting" ? (
          <span className="dictate-spin h-[14px] w-[14px] border-2 border-on-ai border-r-transparent" aria-hidden />
        ) : (
          <Icon name="mic" className="h-[18px] w-[18px]" />
        )}
        <span>{label}</span>
        {phase === "recording" && <span className="opacity-80">· Stop</span>}
      </button>
    </span>
  );
}
