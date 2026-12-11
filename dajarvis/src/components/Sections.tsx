"use client";

import { useState } from "react";

/* ── 01 · signal path ─────────────────────────────────────────────────────── */

const STAGES = [
  {
    n: "01",
    k: "CAPTURE",
    f: "getUserMedia → AnalyserNode",
    d: "2048-point FFT, echo cancellation and noise suppression on. The trace on the scope is this node’s output, downsampled to 1024 points.",
  },
  {
    n: "02",
    k: "VAD",
    f: "VoiceActivityDetector",
    d: "RMS below the floor counts as silence; 1400 ms of it ends the utterance. Trims the dead air a push-to-talk release leaves, which Whisper would otherwise fill with an invented sentence.",
  },
  {
    n: "03",
    k: "WAKE",
    f: "WakeWordDetector",
    d: "Own timer, queue capped at 50, feed() never blocks the audio path. Score ≥ 0.5 opens the channel; a 2.5 s refractory period stops one phrase firing a dozen times.",
  },
  {
    n: "04",
    k: "STT",
    f: "recognition backend",
    d: "Interim hypotheses stream into the feed while you talk; the final one is committed. Language comes from settings rather than being pinned mid-conversation.",
  },
  {
    n: "05",
    k: "ECHO",
    f: "EchoGuard",
    d: "While TTS is sounding, anything heard that overlaps its text by ≥ 0.55 Jaccard is dropped — the tail of its own voice, without muting you.",
  },
  {
    n: "06",
    k: "INTENT",
    f: "dispatch() table",
    d: "Text reaches the tool that owns the object, not the nearest one. An unmatched utterance says so instead of pretending it ran.",
  },
  {
    n: "07",
    k: "TTS",
    f: "speechSynthesis",
    d: "Amber annunciator while speaking, and the echo guard is armed for exactly as long as sound is being made.",
  },
];

export function SignalPath() {
  return (
    <section className="relative overflow-hidden border-y border-hair">
      <img
        src="images/rack-unit.jpg"
        alt=""
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover opacity-25"
      />
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#07090cf2,#07090cdd_55%,#07090cf7)]" />

      <div className="relative mx-auto max-w-[1400px] px-4 py-12 sm:px-6 sm:py-16">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="lbl mb-3">C · SIGNAL PATH</p>
            <h2 className="font-display text-[clamp(1.7rem,4.4vw,3rem)] font-semibold leading-[1.05] tracking-wide text-white">
              SEVEN STAGES, <span className="text-phos">ONE DIRECTION</span>
            </h2>
          </div>
          <p className="max-w-md font-sans text-[13px] leading-relaxed text-steel">
            Audio travels left to right and never backwards. Every stage is a
            separate module in <span className="font-mono text-phos">src/lib/voice/</span>,
            so any one of them can be swapped without touching the others.
          </p>
        </div>

        <ol className="grid grid-cols-1 gap-px border border-hair bg-hair sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          {STAGES.map((s) => (
            <li key={s.n} className="group relative bg-panel px-4 py-5 transition-colors hover:bg-[#111820]">
              <div className="mb-3 flex items-center gap-2">
                <span className="num text-[11px] tracking-widest text-phos">{s.n}</span>
                <span className="h-px flex-1 bg-hair transition-colors group-hover:bg-phos/40" />
              </div>
              <h3 className="font-display text-[17px] font-semibold tracking-[0.1em] text-white">
                {s.k}
              </h3>
              <p className="mt-1 font-mono text-[10px] leading-snug tracking-wide text-phos/70">
                {s.f}
              </p>
              <p className="mt-3 font-sans text-[12px] leading-[1.65] text-steel">{s.d}</p>
              <span
                className="absolute bottom-0 left-0 h-px w-0 bg-phos transition-all duration-300 group-hover:w-full"
                aria-hidden="true"
              />
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ── 02 · the port itself ─────────────────────────────────────────────────── */

const PORT: [string, string, string][] = [
  [
    "providers/base.py",
    "voice/types.ts",
    "Live-shaped events, DEFAULT_CAPS and the Field dataclass the settings form is generated from.",
  ],
  [
    "providers/engine_pipeline.py",
    "voice/engine.ts",
    "STT → LLM → TTS wearing the Live session’s interface, so the console never learns which backend ran.",
  ],
  [
    "providers/stt_whisper.py",
    "voice/engine.ts :: beginUtterance",
    "Language detected rather than configured; recognition held off the audio path; VAD trim before transcription.",
  ],
  [
    "core/wake_word.py",
    "voice/core.ts :: WakeWordDetector",
    "Own thread, queue of 50, non-blocking feed(), threshold 0.5, reset() on sleep so old audio cannot re-wake it.",
  ],
  ["core/echo.py", "voice/core.ts :: EchoGuard", "Never answers its own last sentence."],
  [
    "core/hotkey.py",
    "voice/core.ts :: isPttChord",
    "Ctrl+Space push-to-talk. Global on Windows, window-scoped everywhere else — a browser is always the latter.",
  ],
  [
    "actions/*.py",
    "voice/engine.ts :: dispatch",
    "Self-describing skills become a table of intents; an unmatched line reports `none` rather than guessing.",
  ],
  [
    "main.py :: receive loop",
    "voice/engine.ts :: emit",
    "Five fields, plain truthiness, no optional chaining — the shape the whole UI reads.",
  ],
];

export function SpecSheet() {
  return (
    <section className="mx-auto max-w-[1400px] px-4 py-12 sm:px-6 sm:py-16">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="lbl mb-3">D · THE PORT</p>
          <h2 className="font-display text-[clamp(1.7rem,4.4vw,3rem)] font-semibold leading-[1.05] tracking-wide text-white">
            MARK LVIII → <span className="text-phos">JARVIS</span>
          </h2>
        </div>
        <p className="max-w-lg font-sans text-[13px] leading-relaxed text-steel">
          Python desktop assistant to browser console. Same contracts, same
          defaults, same refusals — the parts that could not be carried across
          are declared as capability limits instead of being faked.
        </p>
      </div>

      <div className="overflow-x-auto border border-hair">
        <table className="w-full min-w-[720px] border-collapse bg-panel text-left">
          <thead>
            <tr className="border-b border-hair bg-[#0b1015]">
              <th className="lbl px-4 py-3 font-normal">MARK LVIII</th>
              <th className="lbl px-4 py-3 font-normal">JARVIS · THIS REPO</th>
              <th className="lbl px-4 py-3 font-normal">WHAT SURVIVED</th>
            </tr>
          </thead>
          <tbody>
            {PORT.map(([a, b, c], i) => (
              <tr
                key={a}
                className={`border-b border-hair/70 transition-colors last:border-0 hover:bg-[#111820] ${
                  i % 2 ? "bg-[#0c1116]" : ""
                }`}
              >
                <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-[12px] text-steel-dim">
                  {a}
                </td>
                <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-[12px] text-phos">
                  {b}
                </td>
                <td className="px-4 py-3 align-top font-sans text-[13px] leading-[1.6] text-[#c9d6e0]">
                  {c}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-px grid grid-cols-1 gap-px border border-t-0 border-hair bg-hair sm:grid-cols-3">
        {[
          ["CARRIED", "8", "modules with their original defaults intact"],
          ["DECLARED", "4", "capabilities marked false rather than simulated"],
          ["DROPPED", "0", "contracts — the receive loop is unchanged"],
        ].map(([k, n, d]) => (
          <div key={k} className="bg-panel px-4 py-5">
            <p className="lbl text-[9px]">{k}</p>
            <p className="num mt-2 text-[34px] leading-none text-phos">{n}</p>
            <p className="mt-2 font-sans text-[12px] leading-snug text-steel">{d}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ── 03 · how to run (carried over from jarvis-new-one) ───────────────────── */

const STEPS = [
  "Open VS Code → File → Open Folder → pick the jarvis folder.",
  "Click setup.py and press Run ▶. Wait for “Setup complete, now run main.py”.",
  "Click main.py and press Run ▶. The Jarvis window opens.",
  "Paste your Gemini API key in Settings (opens automatically) and press Save.",
  "Next time: double-click run_jarvis.bat (Windows) or run_jarvis.command (Mac).",
  "For this console: allow microphone access, then hold Ctrl+Space — or say “hey jarvis”.",
];

const FILES: [string, string][] = [
  ["src/lib/voice/core.ts", "Wake word, VAD, echo guard, push-to-talk — the offline half."],
  ["src/lib/voice/engine.ts", "Recognition, intent dispatch, TTS, and the Live-shaped event bus."],
  ["src/lib/voice/types.ts", "Caps, Field and the event contract every backend signs."],
  ["src/components/Scope.tsx", "The oscilloscope well — real AnalyserNode data on a graticule."],
  ["src/app/api/transcripts/route.ts", "Transcript persistence: GET, POST, DELETE."],
  ["src/db/schema.ts", "voice_sessions · transcripts · voice_settings."],
  ["jarvis/main.py", "The real desktop assistant — Python, unchanged."],
  ["jarvis/setup.py", "OS-aware installer for the desktop app."],
];

export function HowToRun() {
  const [tab, setTab] = useState<"steps" | "files">("steps");

  return (
    <section className="border-t border-hair bg-[#0a0e12]">
      <div className="mx-auto max-w-[1400px] px-4 py-12 sm:px-6 sm:py-16">
        <p className="lbl mb-6">E · RUNNING IT</p>

        <div className="mb-6 flex gap-px border border-hair bg-hair">
          {(["steps", "files"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              aria-pressed={tab === t}
              className="lbl px-6 py-3 transition-colors"
              style={{
                background: tab === t ? "#0e1319" : "#0a0e12",
                color: tab === t ? "#35f0c8" : "#46525e",
                boxShadow: tab === t ? "inset 0 2px 0 #35f0c8" : "none",
              }}
            >
              {t === "steps" ? "SETUP STEPS" : "FILES"}
            </button>
          ))}
        </div>

        {tab === "steps" ? (
          <ol className="grid grid-cols-1 gap-px border border-hair bg-hair md:grid-cols-2">
            {STEPS.map((s, i) => (
              <li key={s} className="flex gap-4 bg-panel px-5 py-5">
                <span className="num shrink-0 text-[22px] leading-none text-phos/50">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <p className="font-sans text-[14px] leading-[1.6] text-[#c9d6e0]">{s}</p>
              </li>
            ))}
          </ol>
        ) : (
          <ul className="grid grid-cols-1 gap-px border border-hair bg-hair md:grid-cols-2">
            {FILES.map(([n, d]) => (
              <li key={n} className="bg-panel px-5 py-4">
                <p className="font-mono text-[13px] text-phos">{n}</p>
                <p className="mt-1.5 font-sans text-[13px] leading-snug text-steel">{d}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/* ── 04 · footer ──────────────────────────────────────────────────────────── */

export function Footer() {
  return (
    <footer className="relative overflow-hidden border-t border-hair bg-void">
      {/* the rack's bottom plate — brushed anodised aluminium, barely there */}
      <img
        src="images/faceplate.jpg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-[0.16]"
      />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,#07090cdd,#07090c99_60%,#07090cf2)]" />
      <div className="relative mx-auto grid max-w-[1400px] grid-cols-1 gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1fr_auto]">
        <div>
          <p className="lbl mb-3">J . A . R . V . I . S</p>
          <p className="max-w-2xl font-sans text-[13px] leading-relaxed text-steel">
            Voice system ported from{" "}
            <a
              href="https://github.com/FatihMakes/Mark-LVIII"
              target="_blank"
              rel="noreferrer"
              className="text-phos underline decoration-phos/40 underline-offset-4 hover:decoration-phos"
            >
              FatihMakes/Mark-LVIII
            </a>{" "}
            into{" "}
            <a
              href="https://github.com/vrtexeconomy/jarvis-new-one"
              target="_blank"
              rel="noreferrer"
              className="text-phos underline decoration-phos/40 underline-offset-4 hover:decoration-phos"
            >
              vrtexeconomy/jarvis-new-one
            </a>
            . Mark LVIII is licensed CC BY-NC 4.0 — personal, non-commercial use.
            Nothing here sends audio anywhere the browser’s own recognition
            endpoint does not already go; the wake word, VAD and echo guard all
            run in this tab.
          </p>
          <p className="mt-4 font-mono text-[11px] leading-relaxed text-steel-dim">
            The desktop assistant is still a Python window in the{" "}
            <span className="text-steel">jarvis/</span> folder. This is its voice console.
          </p>
        </div>

        <div className="flex flex-col gap-2 md:items-end">
          <span className="lbl">BUILD</span>
          <span className="num text-[11px] text-steel-dim">console v1.0.5 · voice port</span>
          <span className="num text-[11px] text-steel-dim">next · drizzle · postgres</span>
          <span className="num text-[11px] text-steel-dim">stark industries</span>
        </div>
      </div>
    </footer>
  );
}
