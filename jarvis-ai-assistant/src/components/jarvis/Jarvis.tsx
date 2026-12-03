"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientAction, JarvisResponse } from "@/lib/jarvis/types";
import { Reactor, type ReactorState } from "./Reactor";
import { chime, useSpeech } from "./useSpeech";
import { useHandTracking, type Gesture } from "./useHandTracking";

type Msg = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  ts?: string;
  links?: { url: string; label: string }[];
  project?: { id: number; title: string };
};
type Task = { id: number; title: string; done: boolean };
type Note = { id: number; content: string };
type Project = { id: number; title: string };
type Timer = { id: string; label: string; endsAt: number };
type StateResp = {
  mode: "llm" | "local";
  messages: { id: number; role: "user" | "assistant"; content: string }[];
  tasks: Task[];
  notes: Note[];
  projects: Project[];
  memory: Record<string, string>;
};

const QUICK_CMDS = [
  { label: "TIME", cmd: "What's the time?" },
  { label: "WEATHER", cmd: "What's the weather?" },
  { label: "DIRECTIVES", cmd: "Show my tasks" },
  { label: "DIAGNOSTICS", cmd: "Run diagnostics" },
  { label: "PROTOTYPE", cmd: "Build a website for an aerospace lab" },
];

const GESTURES: { g: Gesture; code: string; name: string; desc: string }[] = [
  { g: "POINT", code: "01", name: "Index Point", desc: "Steer reticle" },
  { g: "PINCH", code: "02", name: "Pinch", desc: "Engage target" },
  { g: "PEACE", code: "03", name: "Dual Digit", desc: "Vertical scroll" },
  { g: "OPEN_PALM", code: "04", name: "Open Palm", desc: "Wake channel" },
  { g: "FIST", code: "05", name: "Closed Fist", desc: "Mute output" },
];

const INTERRUPT_QUIPS = [
  "Standing down, sir.",
  "As you wish, sir.",
  "Yielding the floor.",
  "Stopping mid-thought. Do carry on.",
];

const LANG_OPTIONS = [
  { value: "en-US", label: "EN-US (Standard)" },
  { value: "en-GB", label: "EN-GB (British)" },
  { value: "en-AU", label: "EN-AU (Australian)" },
  { value: "en-IN", label: "EN-IN (Indian)" },
];

const uid = () => Math.random().toString(36).slice(2);
const fmtSecs = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const fmtStamp = () =>
  new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

export default function Jarvis() {
  const [booted, setBooted] = useState(false);
  const [mode, setMode] = useState<"llm" | "local">("local");
  const [log, setLog] = useState<Msg[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [memory, setMemory] = useState<Record<string, string>>({});
  const [timers, setTimers] = useState<Timer[]>([]);
  const [now, setNow] = useState<Date | null>(null);
  const [thinking, setThinking] = useState(false);
  const [input, setInput] = useState("");
  const [taskInput, setTaskInput] = useState("");
  const [wakeWord, setWakeWord] = useState(true);
  const [lang, setLang] = useState("en-US");
  const [voiceURI, setVoiceURI] = useState("");
  const [rate, setRate] = useState(1.03);
  const [pitch, setPitch] = useState(0.96);
  const [preferApiTts, setPreferApiTts] = useState(false);
  const [viewer, setViewer] = useState<{ id: number; title: string } | null>(null);

  const logRef = useRef<HTMLDivElement | null>(null);
  const micBarRef = useRef<HTMLDivElement | null>(null);
  const sendRef = useRef<(text: string) => void>(() => {});
  const fetchAbortRef = useRef<AbortController | null>(null);
  const live = useRef({ mode, micOn: false, handOn: false });

  /* ------------------------------ data ------------------------------ */
  const refresh = useCallback(async (initial = false) => {
    try {
      const s: StateResp = await fetch("/api/state", { cache: "no-store" }).then((r) => r.json());
      setMode(s.mode);
      setTasks(s.tasks);
      setNotes(s.notes);
      setProjects(s.projects);
      setMemory(s.memory);
      if (initial) {
        setLog(s.messages.slice(-14).map((m) => ({ id: `db-${m.id}`, role: m.role, content: m.content })));
      }
    } catch {}
  }, []);

  useEffect(() => {
    refresh(true);
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [log, thinking]);

  const item = useCallback(
    async (body: Record<string, unknown>) => {
      await fetch("/api/items", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      refresh();
    },
    [refresh],
  );

  /* ----------------------------- speech ----------------------------- */
  const handleInterrupt = useCallback(() => {
    fetchAbortRef.current?.abort();
    fetchAbortRef.current = null;
    setThinking(false);
    const quip = INTERRUPT_QUIPS[Math.floor(Math.random() * INTERRUPT_QUIPS.length)];
    setLog((l) => [...l, { id: uid(), role: "system", content: quip, ts: fmtStamp() }]);
  }, []);

  const speech = useSpeech({
    onCommand: (t) => sendRef.current(t),
    onInterrupt: handleInterrupt,
    wakeWord,
    lang,
    voiceURI: voiceURI || undefined,
    rate,
    pitch,
    preferApiTts: preferApiTts && mode === "llm",
  });

  const hand = useHandTracking({
    onOpenPalm: () => speech.wake(),
    onFist: () => speech.cancelSpeech(),
  });

  useEffect(() => {
    live.current = { mode, micOn: speech.micOn, handOn: hand.active };
  }, [mode, speech.micOn, hand.active]);

  // Animate mic amplitude bar at 60fps without React state churn
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (micBarRef.current) {
        const lvl = speech.micOn ? Math.min(1, speech.micLevelRef.current) : 0;
        micBarRef.current.style.transform = `scaleX(${Math.max(0.02, lvl)})`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [speech.micOn, speech.micLevelRef]);

  // Push-to-Talk via Spacebar (when not typing in a field)
  useEffect(() => {
    if (!booted) return;
    let holding = false;
    const isEditable = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
    };
    const onDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat && !isEditable(e.target)) {
        e.preventDefault();
        holding = true;
        speech.beginPushToTalk();
      } else if (e.code === "Escape") {
        speech.cancelSpeech();
        fetchAbortRef.current?.abort();
        setThinking(false);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && holding) {
        e.preventDefault();
        holding = false;
        speech.endPushToTalk();
      }
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [booted, speech]);

  /* ----------------------------- timers ----------------------------- */
  useEffect(() => {
    if (!timers.length || !now) return;
    const done = timers.filter((t) => t.endsAt <= now.getTime());
    if (!done.length) return;
    setTimers((cur) => cur.filter((t) => t.endsAt > now.getTime()));
    chime([523, 659, 784, 1047]);
    const label = done.map((d) => d.label).join(" and ");
    setLog((l) => [...l, { id: uid(), role: "assistant", content: `Chrono alert: your ${label} timer has elapsed, sir.`, ts: fmtStamp() }]);
    speech.speak(`Your ${label} timer has elapsed, sir.`);
  }, [now, timers, speech]);

  /* ----------------------------- command ---------------------------- */
  const runActions = useCallback(
    async (actions: ClientAction[]) => {
      const links: { url: string; label: string }[] = [];
      let project: { id: number; title: string } | undefined;
      let extra = "";
      for (const a of actions) {
        if (a.type === "open_url") {
          links.push({ url: a.url, label: a.label });
          try {
            window.open(a.url, "_blank", "noopener,noreferrer");
          } catch {}
        } else if (a.type === "timer") {
          setTimers((t) => [...t, { id: uid(), label: a.label, endsAt: Date.now() + a.seconds * 1000 }]);
        } else if (a.type === "show_project") {
          project = { id: a.id, title: a.title };
          setViewer({ id: a.id, title: a.title });
        } else if (a.type === "diagnostics") {
          const nav = navigator as Navigator & {
            deviceMemory?: number;
            getBattery?: () => Promise<{ level: number; charging: boolean }>;
          };
          let battery = "";
          try {
            const b = await nav.getBattery?.();
            if (b) battery = ` Power reserve at ${Math.round(b.level * 100)} percent${b.charging ? ", charging" : ""}.`;
          } catch {}
          const l = live.current;
          extra =
            ` Network ${navigator.onLine ? "online" : "offline"}. ${nav.hardwareConcurrency ?? "Unknown"} logical cores` +
            `${nav.deviceMemory ? `, ${nav.deviceMemory} gigabytes RAM` : ""}. Acoustic input ${l.micOn ? "live" : "standby"}. ` +
            `Optical tracking ${l.handOn ? "engaged" : "offline"}. Core engine: ${l.mode === "llm" ? "neural uplink active" : "local rule matrix"}.${battery}`;
        } else if (a.type === "refresh") {
          refresh();
        }
      }
      return { links, project, extra };
    },
    [refresh],
  );

  const send = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) {
        const hello = `At your service, ${memory.name ?? "sir"}.`;
        setLog((l) => [...l, { id: uid(), role: "assistant", content: hello, ts: fmtStamp() }]);
        speech.speak(hello);
        return;
      }

      speech.cancelSpeech();
      fetchAbortRef.current?.abort();
      const ac = new AbortController();
      fetchAbortRef.current = ac;

      setLog((l) => [...l, { id: uid(), role: "user", content: clean, ts: fmtStamp() }]);
      setThinking(true);
      try {
        const res = await fetch("/api/jarvis", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: clean, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }),
          signal: ac.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        const data: JarvisResponse = await res.json();
        if (ac.signal.aborted) return;

        setMode(data.mode);
        const { links, project, extra } = await runActions(data.actions);
        const reply = data.reply + extra;
        setThinking(false);
        setLog((l) => [...l, { id: uid(), role: "assistant", content: reply, ts: fmtStamp(), links, project }]);
        refresh();
        await speech.speak(reply);
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        setThinking(false);
        const msg = "Core telemetry encountered a brief hiccup, sir. Try that once more.";
        setLog((l) => [...l, { id: uid(), role: "assistant", content: msg, ts: fmtStamp() }]);
        speech.speak(msg);
      }
    },
    [memory.name, runActions, speech, refresh],
  );

  useEffect(() => {
    sendRef.current = send;
  }, [send]);

  /* ------------------------------ boot ------------------------------ */
  const boot = () => {
    setBooted(true);
    chime([440, 554, 659, 880], 0.06);
    if (speech.supported) speech.startMic();
    const hour = new Date().getHours();
    const g = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    const who = memory.name ?? "sir";
    const lateRemark =
      hour >= 0 && hour < 5
        ? " Burning the midnight oil again, I see."
        : " All workshop systems are calibrated.";
    const greet = `${g}, ${who}.${lateRemark} Speak whenever you're ready — or hold Space to transmit directly.`;
    setLog((l) => [...l, { id: uid(), role: "assistant", content: greet, ts: fmtStamp() }]);
    speech.speak(greet);
  };

  const reactorState: ReactorState = speech.speaking
    ? "speaking"
    : thinking
      ? "thinking"
      : speech.pushTalking || speech.awake || Boolean(speech.interim)
        ? "listening"
        : "idle";

  const statusText = speech.speaking
    ? "TRANSMITTING // SPEAK OR CLICK CORE TO INTERRUPT"
    : thinking
      ? "COMPUTING TELEMETRY"
      : speech.pushTalking
        ? "PUSH-TO-TALK ACTIVE"
        : speech.awake
          ? "CHANNEL OPEN // LISTENING"
          : speech.micOn
            ? wakeWord
              ? 'STANDBY // SAY "JARVIS" OR HOLD [SPACE]'
              : "OPEN MIC // LISTENING"
            : "ACOUSTIC INPUT MUTED";

  const timeStr = now?.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) ?? "--:--:--";
  const dateStr = now?.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }).toUpperCase() ?? "";

  return (
    <div className="stark-bg stark-scan relative min-h-screen overflow-x-hidden text-sky-100">
      {/* Optical Hand Cursor */}
      <div ref={hand.cursorRef} className="hand-cursor">
        <div className="ring" />
        <div className="dot" />
      </div>

      {/* Boot Initialization Overlay */}
      {!booted && (
        <div className="fixed inset-0 z-[90] grid place-items-center bg-[#02060c]/95 p-6 backdrop-blur-md">
          <div className="hud-frame w-full max-w-lg p-8 text-center">
            <div className="font-mono-hud mb-3 text-[10px] tracking-[0.35em] text-amber-400/80">
              STARK INDUSTRIES // MARK VII WORKSHOP HUD
            </div>
            <div className="mx-auto mb-4 w-48">
              <Reactor state="idle" />
            </div>
            <h1 className="mb-2 text-3xl font-semibold tracking-[0.45em] text-sky-200">J.A.R.V.I.S</h1>
            <p className="font-mono-hud mx-auto mb-6 max-w-sm text-[11px] leading-relaxed text-sky-200/60">
              ACOUSTIC BARGE-IN // OPTICAL GESTURES // DIRECTIVE LEDGER // PROTOTYPE FABRICATION
            </p>
            <button
              onClick={boot}
              data-hand
              className="hud-control px-10 py-3 text-sm font-semibold tracking-[0.32em]"
            >
              ENGAGE INTERFACE
            </button>
            {!speech.supported && (
              <p className="font-mono-hud mt-4 text-[11px] text-amber-300">
                Browser speech API unavailable. Use Chromium/Edge for voice; text console remains active.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Top Telemetry Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/10 bg-[#030912]/70 px-5 py-3 backdrop-blur-sm">
        <div className="flex items-center gap-3">
          <span className="h-2 w-2 rotate-45 bg-amber-400 shadow-[0_0_10px_#f59e0b]" />
          <h1 className="text-base font-semibold tracking-[0.4em] text-sky-100">J.A.R.V.I.S</h1>
          <span className="font-mono-hud hidden text-[10px] tracking-[0.25em] text-sky-300/45 sm:inline">
            // MK-VII TELEMETRY
          </span>
        </div>
        <div className="font-mono-hud flex flex-wrap items-center gap-2 text-[10px] tracking-[0.2em]">
          <StatusPill on={mode === "llm"} label={mode === "llm" ? "NEURAL UPLINK" : "LOCAL MATRIX"} />
          <StatusPill on={speech.micOn} label={speech.micOn ? "AUDIO LIVE" : "AUDIO STANDBY"} />
          <StatusPill on={hand.active} label={hand.active ? "OPTICS LIVE" : "OPTICS OFF"} />
        </div>
      </header>

      <main className="mx-auto grid max-w-[1600px] gap-4 px-4 py-4 lg:grid-cols-[290px_minmax(0,1fr)_330px]">
        {/* LEFT RAIL */}
        <section className="flex flex-col gap-4">
          {/* Chrono & Operator */}
          <div className="hud-frame p-4">
            <div className="hud-label mb-2 flex items-center justify-between">
              <span>Chrono // Telemetry</span>
              <span className="text-amber-400/80">SYNC</span>
            </div>
            <div className="font-mono-hud text-3xl font-medium tracking-wider text-sky-100">{timeStr}</div>
            <div className="font-mono-hud mt-1 text-[10px] tracking-[0.2em] text-sky-300/55">{dateStr}</div>
            <div className="font-mono-hud mt-3 grid grid-cols-2 gap-2 border-t border-sky-400/15 pt-2.5 text-[10px] tracking-wider text-sky-200/60">
              <div>
                <div className="text-sky-400/45">OPERATOR</div>
                <div className="truncate text-sky-100">{(memory.name ?? "UNASSIGNED").toUpperCase()}</div>
              </div>
              <div>
                <div className="text-sky-400/45">SECTOR</div>
                <div className="truncate text-sky-100">{(memory.city ?? "UNSET").toUpperCase()}</div>
              </div>
            </div>
          </div>

          {/* Directives (Tasks) */}
          <div className="hud-frame flex min-h-[220px] flex-col p-4">
            <div className="hud-label mb-3 flex items-center justify-between">
              <span>Directives</span>
              <span className="text-amber-300/90">{tasks.filter((t) => !t.done).length} ACTIVE</span>
            </div>
            <form
              className="mb-3 flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (taskInput.trim()) item({ type: "task", op: "add", title: taskInput });
                setTaskInput("");
              }}
            >
              <input
                value={taskInput}
                onChange={(e) => setTaskInput(e.target.value)}
                placeholder="Log directive…"
                className="min-w-0 flex-1 border border-sky-400/20 bg-black/40 px-2.5 py-1.5 text-sm text-sky-100 outline-none placeholder:text-sky-300/30 focus:border-sky-400/70"
              />
              <button className="hud-control px-3 text-xs font-semibold tracking-widest">ADD</button>
            </form>
            <ul className="hud-scroll max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {tasks.length === 0 && (
                <li className="font-mono-hud text-[11px] text-sky-300/35">Queue clear.</li>
              )}
              {tasks.map((t) => (
                <li key={t.id} className="group flex items-center gap-2 text-sm">
                  <button
                    onClick={() => item({ type: "task", op: "toggle", id: t.id })}
                    className={`grid h-4 w-4 shrink-0 place-items-center border ${
                      t.done ? "border-emerald-400/70 bg-emerald-400/20 text-emerald-300" : "border-sky-400/40"
                    }`}
                    aria-label="Toggle directive"
                  >
                    {t.done && <CheckIcon />}
                  </button>
                  <span className={`flex-1 break-words leading-snug ${t.done ? "text-sky-200/30 line-through" : "text-sky-100"}`}>
                    {t.title}
                  </span>
                  <button
                    onClick={() => item({ type: "task", op: "delete", id: t.id })}
                    className="p-1 text-sky-300/30 hover:text-amber-400"
                    aria-label="Delete directive"
                  >
                    <CloseIcon />
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Field Log (Notes) */}
          <div className="hud-frame p-4">
            <div className="hud-label mb-3">Field Log</div>
            <ul className="hud-scroll max-h-48 space-y-2 overflow-y-auto pr-1">
              {notes.length === 0 && (
                <li className="font-mono-hud text-[11px] text-sky-300/35">No archived notes.</li>
              )}
              {notes.map((n) => (
                <li key={n.id} className="flex items-start gap-2 border-l border-amber-400/50 pl-2.5 text-sm text-sky-100/90">
                  <span className="flex-1 break-words">{n.content}</span>
                  <button
                    onClick={() => item({ type: "note", op: "delete", id: n.id })}
                    className="p-0.5 text-sky-300/30 hover:text-amber-400"
                    aria-label="Delete note"
                  >
                    <CloseIcon />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* CENTER STAGE */}
        <section className="flex min-w-0 flex-col gap-3">
          {/* Holographic Core */}
          <div className="relative px-2 pt-1">
            <Reactor
              state={reactorState}
              micLevelRef={speech.micLevelRef}
              speakLevelRef={speech.speakLevelRef}
              onClick={() => (speech.speaking ? speech.cancelSpeech() : speech.wake())}
            />
            <div className="mt-1 text-center">
              <div
                className={`font-mono-hud text-[11px] tracking-[0.26em] ${
                  speech.speaking
                    ? "text-sky-200"
                    : thinking
                      ? "text-amber-300"
                      : speech.awake || speech.pushTalking
                        ? "text-emerald-300"
                        : "text-sky-300/60"
                }`}
              >
                {statusText}
              </div>
              <div className="font-mono-hud mt-1 h-5 truncate text-xs text-sky-200/80">
                {speech.interim && `> ${speech.interim}`}
              </div>
              {speech.micError && <div className="font-mono-hud text-[11px] text-amber-300">{speech.micError}</div>}
            </div>
          </div>

          {/* Comms Transcript & Command Console */}
          <div className="hud-frame flex flex-col p-3.5">
            <div className="hud-label mb-2 flex items-center justify-between border-b border-sky-400/15 pb-2">
              <span>Comms Telemetry</span>
              <div className="flex items-center gap-2">
                {speech.speaking && (
                  <button
                    onClick={() => {
                      speech.cancelSpeech();
                      handleInterrupt();
                    }}
                    className="hud-control-amber px-2.5 py-0.5 text-[10px] tracking-[0.2em]"
                  >
                    INTERRUPT
                  </button>
                )}
                <button
                  onClick={async () => {
                    await fetch("/api/items", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ type: "message", op: "clear" }),
                    });
                    setLog([]);
                  }}
                  className="text-[10px] tracking-[0.2em] text-sky-300/45 hover:text-sky-100"
                >
                  PURGE LOG
                </button>
              </div>
            </div>

            <div ref={logRef} className="hud-scroll h-64 space-y-2.5 overflow-y-auto px-1 py-1 sm:h-72">
              {log.length === 0 && (
                <div className="font-mono-hud py-10 text-center text-[11px] tracking-[0.2em] text-sky-300/35">
                  CHANNEL IDLE // AWAITING DIRECTIVE
                </div>
              )}
              {log.map((m) => (
                <div
                  key={m.id}
                  className={`fade-in border-l-2 pl-3 py-1 ${
                    m.role === "user"
                      ? "border-amber-400/70 bg-amber-400/[0.04]"
                      : m.role === "system"
                        ? "border-slate-400/40 bg-white/[0.02]"
                        : "border-sky-400/70 bg-sky-400/[0.04]"
                  }`}
                >
                  <div className="font-mono-hud mb-0.5 flex items-center gap-2 text-[10px] tracking-[0.22em]">
                    <span className={m.role === "user" ? "text-amber-300/85" : m.role === "system" ? "text-slate-400" : "text-sky-300/85"}>
                      {m.role === "user" ? "OPERATOR" : m.role === "system" ? "SYSTEM" : "J.A.R.V.I.S"}
                    </span>
                    {m.ts && <span className="text-sky-300/35">{m.ts}</span>}
                  </div>
                  <div className={`text-[15px] leading-snug ${m.role === "system" ? "italic text-sky-200/65" : "text-sky-50"}`}>
                    {m.content}
                  </div>
                  {(m.links?.length || m.project) && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {m.links?.map((l) => (
                        <a
                          key={l.url}
                          href={l.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-hand
                          className="hud-control inline-flex items-center gap-1.5 px-2.5 py-1 text-xs tracking-wider"
                        >
                          <LinkIcon />
                          {l.label}
                        </a>
                      ))}
                      {m.project && (
                        <button
                          onClick={() => setViewer(m.project!)}
                          className="hud-control inline-flex items-center gap-1.5 px-2.5 py-1 text-xs tracking-wider"
                        >
                          <FrameIcon />
                          INSPECT: {m.project.title}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {thinking && (
                <div className="border-l-2 border-amber-400/80 bg-amber-400/[0.05] pl-3 py-1.5">
                  <div className="font-mono-hud text-[11px] tracking-[0.22em] text-amber-300">
                    J.A.R.V.I.S // COMPUTING…
                  </div>
                </div>
              )}
            </div>

            {/* Subtle Tactical Shortcuts */}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-sky-400/10 pt-2.5">
              {QUICK_CMDS.map((q) => (
                <button
                  key={q.label}
                  onClick={() => send(q.cmd)}
                  className="font-mono-hud border border-sky-400/20 bg-sky-400/[0.05] px-2.5 py-1 text-[10px] tracking-[0.18em] text-sky-200/75 transition hover:border-sky-300/60 hover:text-white"
                >
                  {q.label}
                </button>
              ))}
            </div>

            {/* Command Input */}
            <form
              className="mt-2.5 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (input.trim()) send(input);
                setInput("");
              }}
            >
              <button
                type="button"
                onClick={() => (speech.micOn ? speech.stopMic() : speech.startMic())}
                className={`hud-control grid w-11 shrink-0 place-items-center ${
                  speech.micOn ? "!border-emerald-400/80 !bg-emerald-500/15 !text-emerald-300" : ""
                }`}
                aria-label="Toggle microphone"
                title={speech.micOn ? "Mute microphone" : "Engage microphone"}
              >
                <MicIcon active={speech.micOn} />
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Transmit directive or hold [SPACE] to speak…"
                className="min-w-0 flex-1 border border-sky-400/25 bg-black/50 px-3 py-2 text-sm text-sky-50 outline-none placeholder:text-sky-300/30 focus:border-sky-300/75"
              />
              <button className="hud-control px-5 text-xs font-semibold tracking-[0.24em]">TRANSMIT</button>
            </form>
          </div>
        </section>

        {/* RIGHT RAIL */}
        <section className="flex flex-col gap-4">
          {/* Acoustic & Voice Calibration */}
          <div className="hud-frame p-4">
            <div className="hud-label mb-3 flex items-center justify-between">
              <span>Acoustic Matrix</span>
              <span className={speech.micOn ? "text-emerald-300" : "text-sky-300/40"}>
                {speech.micOn ? "ARMED" : "MUTED"}
              </span>
            </div>

            {/* Live Input Gain Meter */}
            <div className="mb-3">
              <div className="font-mono-hud mb-1 flex justify-between text-[10px] tracking-wider text-sky-300/55">
                <span>MIC GAIN</span>
                <span>{speech.pushTalking ? "PTT OVERRIDE" : "ECHO FILTER ON"}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden bg-sky-950/70">
                <div
                  ref={micBarRef}
                  className="h-full w-full origin-left bg-gradient-to-r from-sky-400 via-emerald-400 to-amber-400 transition-transform duration-75"
                  style={{ transform: "scaleX(0.02)" }}
                />
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              <label className="flex cursor-pointer items-center justify-between" data-hand>
                <span className="text-sky-100/85">Require “Jarvis” wake word</span>
                <input
                  type="checkbox"
                  checked={wakeWord}
                  onChange={(e) => setWakeWord(e.target.checked)}
                  className="h-4 w-4 accent-sky-400"
                />
              </label>

              <div className="grid grid-cols-[72px_1fr] items-center gap-2">
                <span className="font-mono-hud text-[10px] tracking-wider text-sky-300/60">ACCENT</span>
                <select
                  value={lang}
                  onChange={(e) => setLang(e.target.value)}
                  className="border border-sky-400/25 bg-[#030b14] px-2 py-1 text-xs text-sky-100 outline-none focus:border-sky-300"
                >
                  {LANG_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-[72px_1fr] items-center gap-2">
                <span className="font-mono-hud text-[10px] tracking-wider text-sky-300/60">VOICE</span>
                <select
                  value={voiceURI}
                  onChange={(e) => setVoiceURI(e.target.value)}
                  className="min-w-0 truncate border border-sky-400/25 bg-[#030b14] px-2 py-1 text-xs text-sky-100 outline-none focus:border-sky-300"
                  title={speech.activeVoiceName}
                >
                  <option value="">Auto ({speech.activeVoiceName || "Best British Male"})</option>
                  {speech.voices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <label className="block">
                  <div className="font-mono-hud mb-1 flex justify-between text-[10px] text-sky-300/60">
                    <span>CADENCE</span>
                    <span>{rate.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.85"
                    max="1.25"
                    step="0.02"
                    value={rate}
                    onChange={(e) => setRate(Number(e.target.value))}
                    className="w-full accent-sky-400"
                  />
                </label>
                <label className="block">
                  <div className="font-mono-hud mb-1 flex justify-between text-[10px] text-sky-300/60">
                    <span>PITCH</span>
                    <span>{pitch.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min="0.78"
                    max="1.12"
                    step="0.02"
                    value={pitch}
                    onChange={(e) => setPitch(Number(e.target.value))}
                    className="w-full accent-sky-400"
                  />
                </label>
              </div>

              {mode === "llm" && (
                <label className="flex cursor-pointer items-center justify-between pt-1">
                  <span className="text-sky-100/85">Neural TTS Uplink</span>
                  <input
                    type="checkbox"
                    checked={preferApiTts}
                    onChange={(e) => setPreferApiTts(e.target.checked)}
                    className="h-4 w-4 accent-amber-400"
                  />
                </label>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => speech.speak("At your service, sir. Acoustic telemetry calibrated.")}
                  className="hud-control flex-1 py-1.5 text-[11px] font-semibold tracking-[0.2em]"
                >
                  TEST VOICE
                </button>
                <button
                  onClick={() => speech.cancelSpeech()}
                  className="hud-control-amber flex-1 py-1.5 text-[11px] font-semibold tracking-[0.2em]"
                >
                  SILENCE
                </button>
              </div>
            </div>
          </div>

          {/* Optical Hand Tracking */}
          <div className="hud-frame p-4">
            <div className="hud-label mb-3 flex items-center justify-between">
              <span>Optical Tracking</span>
              <span className="text-amber-300/80">{hand.gesture}</span>
            </div>
            <div className="relative aspect-[4/3] overflow-hidden border border-sky-400/20 bg-black/65">
              <video
                ref={hand.videoRef}
                playsInline
                muted
                className="absolute inset-0 h-full w-full -scale-x-100 object-cover opacity-65"
              />
              <canvas ref={hand.canvasRef} className="absolute inset-0 h-full w-full -scale-x-100 object-cover" />
              {!hand.active && (
                <div className="font-mono-hud absolute inset-0 grid place-items-center p-4 text-center text-[11px] leading-relaxed text-sky-300/45">
                  {hand.loading ? "INITIALIZING VISION MODEL…" : "OPTICAL SENSOR STANDBY"}
                </div>
              )}
            </div>
            {hand.error && <div className="font-mono-hud mt-2 text-[11px] text-amber-300">{hand.error}</div>}
            <button
              onClick={() => (hand.active ? hand.stop() : hand.start())}
              disabled={hand.loading}
              className="hud-control mt-3 w-full py-2 text-[11px] font-semibold tracking-[0.24em] disabled:opacity-50"
            >
              {hand.loading ? "CALIBRATING…" : hand.active ? "DISENGAGE OPTICS" : "ENGAGE OPTICS"}
            </button>
            <ul className="mt-3 space-y-1">
              {GESTURES.map((g) => (
                <li
                  key={g.g}
                  className={`flex items-center gap-2 px-2 py-1 text-xs ${
                    hand.gesture === g.g ? "bg-sky-400/15 text-white" : "text-sky-200/55"
                  }`}
                >
                  <span className="font-mono-hud text-[10px] text-amber-400/80">{g.code}</span>
                  <span className="font-medium">{g.name}</span>
                  <span className="font-mono-hud ml-auto text-[10px] opacity-65">{g.desc}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Active Timers */}
          {timers.length > 0 && (
            <div className="hud-frame p-4">
              <div className="hud-label mb-3">Chrono Timers</div>
              <ul className="space-y-1.5">
                {timers.map((t) => (
                  <li key={t.id} className="font-mono-hud flex justify-between text-xs">
                    <span className="truncate text-sky-200/75">{t.label}</span>
                    <span className="text-amber-300">
                      {fmtSecs(Math.max(0, Math.ceil((t.endsAt - (now?.getTime() ?? 0)) / 1000)))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Fabricated Schematics (Websites) */}
          <div className="hud-frame p-4">
            <div className="hud-label mb-3">Schematics</div>
            <ul className="hud-scroll max-h-40 space-y-1.5 overflow-y-auto">
              {projects.length === 0 && (
                <li className="font-mono-hud text-[11px] text-sky-300/35">No fabricated mockups.</li>
              )}
              {projects.map((p) => (
                <li key={p.id} className="flex items-center gap-2 text-sm">
                  <button
                    onClick={() => setViewer(p)}
                    className="hud-control flex flex-1 items-center gap-2 truncate px-2.5 py-1 text-left text-xs"
                  >
                    <FrameIcon />
                    <span className="truncate">{p.title}</span>
                  </button>
                  <button
                    onClick={() => item({ type: "project", op: "delete", id: p.id })}
                    className="p-1 text-sky-300/30 hover:text-amber-400"
                    aria-label="Delete project"
                  >
                    <CloseIcon />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      {/* Schematic Viewport Modal */}
      {viewer && (
        <div className="fixed inset-0 z-[80] flex flex-col bg-black/85 p-3 backdrop-blur-sm sm:p-6">
          <div className="hud-frame mx-auto flex h-full w-full max-w-6xl flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-sky-400/20 px-4 py-2.5">
              <div className="hud-label truncate">SCHEMATIC // {viewer.title}</div>
              <div className="flex gap-2">
                <a
                  href={`/api/projects/${viewer.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-hand
                  className="hud-control px-3 py-1 text-[11px] tracking-widest"
                >
                  POP OUT
                </a>
                <button onClick={() => setViewer(null)} className="hud-control-amber px-3 py-1 text-[11px] tracking-widest">
                  CLOSE
                </button>
              </div>
            </div>
            <iframe
              title={viewer.title}
              src={`/api/projects/${viewer.id}`}
              sandbox="allow-scripts allow-popups"
              className="h-full w-full flex-1 bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function StatusPill({ on, label }: { on: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 border px-2 py-0.5 ${
        on ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300" : "border-sky-400/15 text-sky-300/45"
      }`}
    >
      <span className={`h-1.5 w-1.5 rotate-45 ${on ? "bg-emerald-400" : "bg-sky-300/30"}`} />
      {label}
    </span>
  );
}

function MicIcon({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="9" y="3" width="6" height="11" rx="3" fill={active ? "currentColor" : "none"} fillOpacity={active ? 0.25 : 0} />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" strokeLinecap="round" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3.5 8.5l3 3 6-6.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FrameIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="2" y="2.5" width="12" height="11" />
      <path d="M2 6h12" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M6 10l6-6M7 4h5v5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
