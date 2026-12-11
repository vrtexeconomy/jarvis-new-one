"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Mic, Square, Trash2, CornerDownLeft } from "lucide-react";
import Scope from "./Scope";
import { VoiceSystem, type Line } from "@/lib/voice/engine";
import { VOICE_FIELDS, ENGINES, type VoiceState } from "@/lib/voice/types";

type Seed = {
  id: string;
  role: string;
  text: string;
  intent?: string | null;
  language?: string | null;
  confidence?: number | null;
  durationMs?: number | null;
  at: number;
};

const ROLE_TAG: Record<string, string> = { user: "USR", jarvis: "JVS", system: "SYS" };

const STATE_META: Record<VoiceState, { label: string; color: string; ring: string }> = {
  offline: { label: "OFFLINE", color: "#64737f", ring: "rgba(100,115,127,.5)" },
  armed: { label: "ARMED", color: "#7c8b99", ring: "rgba(124,139,153,.45)" },
  listening: { label: "LISTENING", color: "#35f0c8", ring: "rgba(53,240,200,.35)" },
  thinking: { label: "PROCESSING", color: "#35f0c8", ring: "rgba(53,240,200,.3)" },
  speaking: { label: "SPEAKING", color: "#ff7a2f", ring: "rgba(255,122,47,.35)" },
  error: { label: "FAULT", color: "#ff7a2f", ring: "rgba(255,122,47,.4)" },
};

function pad(n: number, w = 2) {
  return String(n).padStart(w, "0");
}
function stamp(t: number) {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/* ── the fixed instrument rail ────────────────────────────────────────────── */

function Rail({
  state,
  level,
  wake,
  engine,
}: {
  state: VoiceState;
  level: number;
  wake: number;
  engine: string;
}) {
  const leds: [string, boolean, string][] = [
    ["PWR", true, "#35f0c8"],
    ["MIC", state === "listening" || state === "speaking", state === "speaking" ? "#ff7a2f" : "#35f0c8"],
    ["WAK", wake > 0, wake > 0 ? "#ff7a2f" : "#46525e"],
    ["STT", state === "thinking" || state === "listening", "#35f0c8"],
    ["TTS", state === "speaking", "#ff7a2f"],
  ];
  const segs = 14;
  const lit = Math.round(level * segs);

  return (
    <aside className="fixed left-0 top-0 z-40 hidden h-full w-[72px] flex-col items-center justify-between border-r border-hair bg-panel py-4 lg:flex">
      <div className="flex flex-col items-center gap-4">
        {/* reactor glyph — drawn, not imported */}
        <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
          <circle cx="16" cy="16" r="14" fill="none" stroke="#232c35" strokeWidth="1" />
          <circle cx="16" cy="16" r="9.5" fill="none" stroke="#35f0c8" strokeWidth="1" opacity=".7" />
          <path d="M16 2.5 L27.7 9.25 L27.7 22.75 L16 29.5 L4.3 22.75 L4.3 9.25 Z" fill="none" stroke="#35f0c8" strokeWidth="1" opacity=".35" />
          <circle cx="16" cy="16" r="3.4" fill="#35f0c8" opacity=".9" />
          <circle cx="16" cy="16" r="6.4" fill="none" stroke="#07090c" strokeWidth="2" />
        </svg>
        <div className="h-px w-6 bg-hair" />
        <div className="flex flex-col items-center gap-2.5">
          {leds.map(([k, on, c]) => (
            <div key={k} className="flex flex-col items-center gap-1">
              <span
                className={`block h-2 w-2 rounded-full ${on ? "blink" : ""}`}
                style={{
                  background: on ? c : "#1b232b",
                  boxShadow: on ? `0 0 7px ${c}` : "inset 0 0 3px #000",
                }}
              />
              <span className="num text-[8px] tracking-[0.14em] text-steel-dim">{k}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col items-center gap-2">
        <span className="lbl text-[9px]">IN</span>
        <div className="flex h-28 w-3 flex-col-reverse gap-[2px] border border-hair bg-void p-[2px]">
          {Array.from({ length: segs }).map((_, i) => {
            const on = i < lit;
            const hot = i > segs - 4;
            return (
              <span
                key={i}
                className="block flex-1"
                style={{
                  background: on ? (hot ? "#ff7a2f" : "#35f0c8") : "#131a21",
                  boxShadow: on ? `0 0 5px ${hot ? "#ff7a2f55" : "#35f0c855"}` : "none",
                }}
              />
            );
          })}
        </div>
        <span className="num text-[9px] text-steel-dim">{Math.round(level * 100)}</span>
      </div>

      <div className="flex flex-col items-center gap-3">
        <span
          className="lbl text-[9px]"
          style={{ writingMode: "vertical-rl", letterSpacing: "0.3em" }}
        >
          VOICE PIPELINE · MARK LVIII PORT
        </span>
        <span className="num text-[8px] tracking-widest text-steel-dim">{engine}</span>
        <span
          className="block h-2.5 w-2.5"
          style={{
            background: STATE_META[state].color,
            boxShadow: `0 0 8px ${STATE_META[state].color}`,
          }}
        />
      </div>
    </aside>
  );
}

/* ── the console ──────────────────────────────────────────────────────────── */

export default function Console({ initialLines }: { initialLines: Seed[] }) {
  const [sys] = useState(() => new VoiceSystem());
  const [state, setState] = useState<VoiceState>("offline");
  const [lines, setLines] = useState<Line[]>(() =>
    initialLines.map((l) => ({
      id: l.id,
      role: l.role as Line["role"],
      text: l.text,
      intent: l.intent ?? null,
      language: l.language ?? null,
      confidence: l.confidence ?? null,
      durationMs: l.durationMs ?? undefined,
      at: l.at,
    })),
  );
  const [interim, setInterim] = useState("");
  const [level, setLevel] = useState(0);
  const [peak, setPeak] = useState(0);
  const [wake, setWake] = useState(0);
  const [draft, setDraft] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [wakeOn, setWakeOn] = useState(true);
  const [ttsOn, setTtsOn] = useState(true);
  const [pttOn, setPttOn] = useState(true);
  const [echoOn, setEchoOn] = useState(true);
  const [persistOk, setPersistOk] = useState(true);

  const feedRef = useRef<HTMLDivElement | null>(null);

  const persist = useCallback((line: Line) => {
    // The activity channel is runtime console output — it belongs to the live
    // session, not to the stored transcript. Only what was said is persisted.
    if (line.role === "system") return;
    fetch("/api/transcripts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lines: [{ ...line, at: undefined }] }),
    })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        setPersistOk(true);
      })
      .catch(() => setPersistOk(false));
  }, []);

  useEffect(() => {
    sys.on({
      line: (l) => {
        setLines((prev) => {
          const next = [...prev, l];
          return next.length > 400 ? next.slice(next.length - 400) : next;
        });
        persist(l);
      },
      state: (s) => setState(s),
      wake: (s) => {
        setWake(s);
        setTimeout(() => setWake(0), 1400);
      },
    });

    sys.clearRequested = () => {
      setLines([]);
      void fetch("/api/transcripts", { method: "DELETE" });
    };

    sys.boot();
    const offHot = sys.attachHotkeys(window);
    const bye = () => sys.dispose();
    window.addEventListener("pagehide", bye);
    return () => {
      offHot();
      window.removeEventListener("pagehide", bye);
      // Deliberately not disposed here: React re-runs effects in development,
      // and tearing the microphone down would leave a dead console behind it.
    };
  }, [sys, persist]);

  // meters + interim, sampled rather than driven by render
  useEffect(() => {
    const t = setInterval(() => {
      setLevel(sys.getLevel());
      setPeak(sys.getPeak());
      setInterim(sys.getInterim());
    }, 90);
    return () => clearInterval(t);
  }, [sys]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const el = feedRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines.length, interim]);

  const engine = useMemo(
    () => ENGINES.find((e) => e.id === sys.engineId) ?? ENGINES[1],
    [sys, state],
  );

  const meta = STATE_META[state];
  const live = state === "listening" || state === "speaking";
  // The activity channel is kept: this is a transcript-style log, not a chat.
  const visible = lines;

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!draft.trim()) return;
    sys.submit(draft);
    setDraft("");
  };

  const [, setTick] = useState(0);
  const applyField = (key: string, v: string | number | boolean) => {
    const s = sys.settings as unknown as Record<string, unknown>;
    s[key] = v;
    if (key === "wakeWord") {
      sys.wake.phrase = String(v || "hey jarvis").trim().toLowerCase();
      sys.wake.reset();
    }
    if (key === "wakeThreshold") sys.wake.threshold = Number(v) || 0.5;
    if (key === "vadSensitivity" || key === "silenceMs") {
      sys.vad.configure({
        threshold: Number(sys.settings.vadSensitivity),
        silenceMs: Number(sys.settings.silenceMs),
      });
    }
    setTick((t) => t + 1);
  };

  const d = new Date(now);

  return (
    <>
      <Rail state={state} level={level} wake={wake} engine={engine.id.toUpperCase()} />

      <div>
        {/* ── header ─────────────────────────────────────────────────────── */}
        <header className="sticky top-0 z-30 flex h-11 items-center justify-between gap-4 border-b border-hair bg-void/90 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-3 overflow-hidden">
            <span className="text-phos" aria-hidden="true">
              ◆
            </span>
            <span className="lbl truncate text-[10px] text-steel">
              STARK INDUSTRIES <span className="text-steel-dim">v1.0.5</span>
            </span>
          </div>
          <span className="lbl hidden text-[10px] tracking-[0.4em] text-steel-dim md:block">
            J . A . R . V . I . S
          </span>
          <div className="flex items-center gap-3">
            <span
              className="hidden text-[10px] tracking-[0.16em] text-steel sm:inline num"
              style={{ color: d.getSeconds() % 2 ? "#7c8b99" : "#46525e" }}
            >
              {pad(d.getHours())}:{pad(d.getMinutes())}:{pad(d.getSeconds())}
            </span>
            <span className="lbl hidden text-[9px] lg:inline">
              {d.toLocaleDateString("en-US", {
                weekday: "short",
                month: "short",
                day: "2-digit",
              })}
            </span>
            <span
              className="h-2 w-2 shrink-0"
              style={{ background: meta.color, boxShadow: `0 0 8px ${meta.color}` }}
              title={meta.label}
            />
          </div>
        </header>

        {/* ── hero ───────────────────────────────────────────────────────── */}
        <section className="relative overflow-hidden border-b border-hair">
          <img
            src="images/ops-room.jpg"
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover object-[62%_58%] opacity-60"
          />
          <div className="absolute inset-0 bg-[linear-gradient(100deg,#07090c_0%,rgba(7,9,12,.93)_40%,rgba(7,9,12,.30)_100%)]" />
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-void to-transparent" />

          <div className="relative mx-auto max-w-[1400px] px-4 pb-10 pt-12 sm:px-6 sm:pb-14 sm:pt-16">
            <p className="lbl mb-5 flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="border border-phos/40 px-2 py-1 text-phos">VOICE</span>
              <span className="text-steel">SPEECH-TO-TEXT PIPELINE · PORTED FROM MARK LVIII</span>
            </p>

            <h1
              className="font-display text-[clamp(3.2rem,13vw,9.5rem)] font-bold leading-[0.84] tracking-[0.04em] text-white"
              style={{ textShadow: "0 0 46px rgba(53,240,200,.22)" }}
            >
              J.A.R.V.I.S
            </h1>

            <p className="mt-4 max-w-xl font-sans text-[15px] leading-relaxed text-steel">
              Just A Rather Very Intelligent System — now hearing you. Wake word, voice
              activity detection, self-echo guard and push-to-talk, carried over from
              <span className="text-phos"> Mark LVIII</span> and rewritten for the browser.
            </p>

            <dl className="mt-8 grid max-w-3xl grid-cols-2 gap-px border border-hair bg-hair sm:grid-cols-4">
              {[
                ["ENGINE", engine.id === "web-speech" ? "WEB SPEECH" : "KEYBOARD"],
                ["WAKE PHRASE", sys.settings.wakeWord.toUpperCase()],
                ["VAD FLOOR", sys.settings.vadSensitivity.toFixed(3)],
                ["ECHO GUARD", echoOn ? "ON" : "OFF"],
              ].map(([k, v]) => (
                <div key={k} className="bg-panel px-3 py-3">
                  <dt className="lbl text-[9px]">{k}</dt>
                  <dd className="num mt-1.5 truncate text-[13px] tracking-wide text-phos">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* ── console core: 7 / 5 split, hairline-joined ─────────────────── */}
        <section className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="lbl text-steel">
              A · VOICE CONSOLE <span className="text-steel-dim">// LIVE</span>
            </h2>
            <p className="lbl text-[9px] text-steel-dim">
              {persistOk ? "FEED PERSISTED TO POSTGRES" : "PERSISTENCE FAULT — RUNNING VOLATILE"}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-px border border-hair bg-hair lg:grid-cols-12">
            {/* left: the scope */}
            <div className="bg-panel p-4 lg:col-span-7">
              <div className="mb-3 flex items-center justify-between gap-3">
                <span className="lbl">A1 · OSCILLOSCOPE</span>
                <span
                  className="lbl px-2 py-1"
                  style={{
                    color: meta.color,
                    border: `1px solid ${meta.ring}`,
                    background: "rgba(0,0,0,.35)",
                    boxShadow: live ? `0 0 14px ${meta.ring}` : "none",
                  }}
                >
                  {state === "listening" ? "● REC " : ""}
                  {meta.label}
                </span>
              </div>

              <Scope sys={sys} state={state} />

              {/* meters */}
              <div className="mt-3 grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-2">
                <span className="lbl text-[9px]">IN</span>
                <div className="h-2.5 overflow-hidden border border-hair bg-void">
                  <div
                    className="h-full transition-[width] duration-100"
                    style={{
                      width: `${Math.round(level * 100)}%`,
                      background: "linear-gradient(90deg,#0a2a2e,#35f0c8)",
                    }}
                  />
                </div>
                <span className="num w-9 text-right text-[10px] text-steel">
                  {level.toFixed(2)}
                </span>

                <span className="lbl text-[9px]">PK</span>
                <div className="h-2.5 overflow-hidden border border-hair bg-void">
                  <div
                    className="h-full transition-[width] duration-300"
                    style={{
                      width: `${Math.round(peak * 100)}%`,
                      background: "linear-gradient(90deg,#3d1e08,#ff7a2f)",
                    }}
                  />
                </div>
                <span className="num w-9 text-right text-[10px] text-steel">
                  {peak.toFixed(2)}
                </span>
              </div>

              {/* controls */}
              <div className="mt-4 flex flex-wrap items-stretch gap-2">
                <button
                  onClick={() => sys.toggleListen()}
                  className="group flex min-w-[190px] flex-1 items-center justify-center gap-2.5 border px-4 py-3 transition-colors duration-150"
                  style={{
                    borderColor: live ? "#ff7a2f" : "#35f0c866",
                    background: live ? "rgba(255,122,47,.10)" : "rgba(53,240,200,.07)",
                    color: live ? "#ff7a2f" : "#35f0c8",
                    boxShadow: live ? "0 0 22px rgba(255,122,47,.18)" : "none",
                  }}
                >
                  {live ? <Square size={14} fill="currentColor" /> : <Mic size={15} />}
                  <span className="lbl" style={{ color: "inherit", letterSpacing: "0.2em" }}>
                    {live ? "CLOSE CHANNEL" : "OPEN CHANNEL"}
                  </span>
                </button>

                {(
                  [
                    ["WAKE", wakeOn, () => { const v = !wakeOn; setWakeOn(v); sys.setWake(v); }],
                    ["PTT", pttOn, () => { const v = !pttOn; setPttOn(v); sys.settings.pushToTalk = v; }],
                    ["ECHO", echoOn, () => { const v = !echoOn; setEchoOn(v); sys.echo.enabled = v; }],
                    ["TTS", ttsOn, () => { const v = !ttsOn; setTtsOn(v); sys.settings.ttsEnabled = v; }],
                  ] as const
                ).map(([k, on, fn]) => (
                  <button
                    key={k}
                    onClick={fn}
                    aria-pressed={on}
                    className="flex min-w-[74px] flex-col items-center justify-center gap-1.5 border px-3 py-2.5 transition-colors duration-150 hover:border-phos/60"
                    style={{
                      borderColor: on ? "#35f0c866" : "#232c35",
                      background: on ? "rgba(53,240,200,.06)" : "#0b1015",
                      color: on ? "#35f0c8" : "#46525e",
                    }}
                  >
                    <span
                      className="block h-1.5 w-1.5 rounded-full"
                      style={{ background: on ? "#35f0c8" : "#232c35" }}
                    />
                    <span className="lbl" style={{ color: "inherit" }}>
                      {k}
                    </span>
                  </button>
                ))}
              </div>

              <p className="mt-3 font-mono text-[11px] leading-relaxed text-steel-dim">
                {sys.settings.pushToTalk ? (
                  <>
                    HOLD <span className="text-phos">CTRL + SPACE</span> to talk — window-scoped,
                    as Mark’s hotkey is outside Windows.
                  </>
                ) : (
                  <>Push-to-talk off — the channel stays open until you close it.</>
                )}{" "}
                <span className="text-hair2">|</span> MIC:{" "}
                <span className="text-steel">{sys.micStatus}</span>
              </p>
            </div>

            {/* right: the transcript feed */}
            <div className="flex min-h-[440px] flex-col bg-panel lg:col-span-5">
              <div className="flex items-center justify-between gap-3 border-b border-hair px-4 py-3">
                <span className="lbl">A2 · TRANSCRIPT</span>
                <div className="flex items-center gap-3">
                  <span className="num text-[10px] text-steel-dim">
                    {pad(visible.length, 3)}
                  </span>
                  <button
                    onClick={() => {
                      setLines([]);
                      void fetch("/api/transcripts", { method: "DELETE" });
                    }}
                    className="flex items-center gap-1.5 border border-hair px-2 py-1 text-steel-dim transition-colors hover:border-amber/60 hover:text-amber"
                  >
                    <Trash2 size={11} />
                    <span className="lbl text-[9px]" style={{ color: "inherit" }}>
                      CLEAR
                    </span>
                  </button>
                </div>
              </div>

              <div ref={feedRef} className="feed flex-1 overflow-y-auto px-4 py-3">
                {visible.length === 0 && !interim && (
                  <div className="grid h-full place-items-center px-4 text-center">
                    <p className="lbl leading-[2] text-steel-dim">
                      transcript empty
                      <br />
                      <span className="text-[9px] tracking-[0.16em]">
                        say “hey jarvis” or type below
                      </span>
                    </p>
                  </div>
                )}

                <ul className="space-y-2.5">
                  <AnimatePresence initial={false}>
                    {visible.map((l) => (
                      <motion.li
                        key={l.id}
                        initial={{ opacity: 0, clipPath: "inset(0 0 100% 0)" }}
                        animate={{ opacity: 1, clipPath: "inset(0 0 0% 0)" }}
                        exit={{ opacity: 0, height: 0, marginTop: 0 }}
                        transition={{ duration: 0.26, ease: [0.2, 0, 0, 1] }}
                        className="grid grid-cols-[auto_1fr] gap-x-3 border-l-2 pl-2.5"
                        style={{
                          borderColor:
                            l.role === "jarvis" ? "#35f0c8" : l.role === "user" ? "#46525e" : "#232c35",
                        }}
                      >
                        <span className="num pt-[3px] text-[10px] leading-none text-steel-dim">
                          {stamp(l.at)}
                        </span>
                        <div className="min-w-0">
                          <div className="mb-1 flex flex-wrap items-center gap-2">
                            <span
                              className="num text-[9px] tracking-[0.18em]"
                              style={{
                                color:
                                  l.role === "jarvis"
                                    ? "#35f0c8"
                                    : l.role === "user"
                                      ? "#c9d6e0"
                                      : "#46525e",
                              }}
                            >
                              {ROLE_TAG[l.role] ?? "SYS"}
                            </span>
                            {l.intent && l.intent !== "none" && (
                              <span className="num border border-hair px-1.5 py-[1px] text-[9px] tracking-wider text-steel-dim">
                                {l.intent}
                              </span>
                            )}
                            {typeof l.durationMs === "number" && l.durationMs > 0 && (
                              <span className="num text-[9px] text-steel-dim">{l.durationMs}ms</span>
                            )}
                          </div>
                          <p
                            className={
                              l.role === "system"
                                ? "font-mono text-[11px] leading-[1.7] text-steel-dim"
                                : l.role === "jarvis"
                                  ? "font-sans text-[14px] leading-[1.65] text-[#dff8f2]"
                                  : "font-sans text-[14px] leading-[1.65] text-[#c9d6e0]"
                            }
                          >
                            {l.text}
                          </p>
                        </div>
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>

                {interim && (
                  <div className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-3 border-l-2 border-phos/50 pl-2.5">
                    <span className="num pt-[3px] text-[10px] leading-none text-steel-dim">
                      ···
                    </span>
                    <p className="font-mono text-[12px] leading-[1.7] text-phos/80">
                      {interim}
                      <span className="caret ml-0.5 inline-block h-3 w-1.5 translate-y-0.5 bg-phos" />
                    </p>
                  </div>
                )}
              </div>

              {/* composer */}
              <form
                onSubmit={submit}
                className="flex items-center gap-2 border-t border-hair bg-void px-3 py-3"
              >
                <span className="lbl shrink-0 text-[9px] text-steel-dim">ASK</span>
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Ask Jarvis anything…"
                  aria-label="Type a command for JARVIS"
                  className="min-w-0 flex-1 bg-transparent font-mono text-[13px] text-[#c9d6e0] placeholder:text-[#5c6873] focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Send command"
                  className="grid h-8 w-8 shrink-0 place-items-center border border-phos/40 text-phos transition-colors hover:bg-phos hover:text-void"
                >
                  <CornerDownLeft size={13} />
                </button>
              </form>
            </div>
          </div>

          {/* ── generated settings panel (Mark builds its form from Field[]) ── */}
          <div className="mt-6 border border-hair bg-panel">
            <div className="flex items-center justify-between border-b border-hair px-4 py-3">
              <span className="lbl">B · VOICE SETTINGS</span>
              <span className="lbl text-[9px] text-steel-dim">GENERATED FROM Field[]</span>
            </div>
            <div className="grid grid-cols-1 gap-px bg-hair md:grid-cols-2 xl:grid-cols-3">
              {VOICE_FIELDS.map((f) => {
                const cur = (sys.settings as unknown as Record<string, unknown>)[f.key];
                return (
                  <div key={f.key} className="bg-panel px-4 py-3">
                    <label className="lbl block text-[9px]" htmlFor={`f-${f.key}`}>
                      {f.label}
                      {f.advanced && <span className="ml-2 text-steel-dim">ADV</span>}
                    </label>
                    <div className="mt-2">
                      {f.kind === "bool" ? (
                        <button
                          id={`f-${f.key}`}
                          onClick={() => applyField(f.key, !cur)}
                          aria-pressed={Boolean(cur)}
                          className="num border px-3 py-1.5 text-[11px] tracking-widest transition-colors"
                          style={{
                            borderColor: cur ? "#35f0c866" : "#232c35",
                            color: cur ? "#35f0c8" : "#46525e",
                            background: cur ? "rgba(53,240,200,.06)" : "#0b1015",
                          }}
                        >
                          {cur ? "ON" : "OFF"}
                        </button>
                      ) : (
                        <input
                          id={`f-${f.key}`}
                          type={f.kind === "number" ? "number" : "text"}
                          step={f.kind === "number" ? "any" : undefined}
                          value={String(cur ?? "")}
                          onChange={(e) =>
                            applyField(
                              f.key,
                              f.kind === "number" ? Number(e.target.value) : e.target.value,
                            )
                          }
                          className="num w-full border border-hair bg-void px-3 py-1.5 text-[12px] text-phos focus:border-phos/60 focus:outline-none"
                        />
                      )}
                    </div>
                    {f.hint && (
                      <p className="mt-1.5 font-mono text-[10px] leading-snug text-steel-dim">
                        {f.hint}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
