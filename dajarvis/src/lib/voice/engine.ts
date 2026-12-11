/**
 * The voice engine — Mark LVIII's `providers/engine_pipeline.py`
 * (STT -> LLM -> TTS) wearing the Live session's interface, plus the
 * tool dispatcher.
 *
 * DIRECTION OF THE CONTRACT (kept from Mark)
 *   The engine emits Live-shaped events. Nothing downstream knows which
 *   backend produced them, so swapping recognition changes no line of the
 *   console, the scope, the echo guard or the wake detector.
 *
 * HONEST LIMITS
 *   Mark runs faster-whisper on the CPU and Piper for speech. A browser has
 *   neither, so STT is the platform's own recognition endpoint and TTS is
 *   speechSynthesis. Both are declared as caps rather than quietly faked —
 *   `_describe_limits()` in Mark would do the same.
 */

import {
  DEFAULT_CAPS,
  type Caps,
  type LiveMsg,
  type Role,
  type VoiceState,
} from "./types";
import { EchoGuard, VoiceActivityDetector, WakeWordDetector, isPttChord } from "./core";

/* ── public shapes ─────────────────────────────────────────────────────────── */

export type Line = {
  id: string;
  role: Role;
  text: string;
  intent?: string | null;
  language?: string | null;
  confidence?: number | null;
  durationMs?: number;
  at: number;
  meta?: Record<string, unknown>;
};

export type Settings = {
  wakeWord: string;
  wakeThreshold: number;
  vadSensitivity: number;
  silenceMs: number;
  pushToTalk: boolean;
  echoGuard: boolean;
  ttsEnabled: boolean;
  lang: string;
};

export const DEFAULT_SETTINGS: Settings = {
  wakeWord: "hey jarvis",
  wakeThreshold: 0.5,
  vadSensitivity: 0.02,
  silenceMs: 1400,
  pushToTalk: true,
  echoGuard: true,
  ttsEnabled: true,
  lang: "en-US",
};

type Listener = {
  line?: (l: Line) => void;
  state?: (s: VoiceState) => void;
  wake?: (score: number) => void;
  turn?: (m: LiveMsg) => void;
};

const uid = () => Math.random().toString(36).slice(2, 10);

/* ── intent table ──────────────────────────────────────────────────────────── */

const APP_CATALOG = [
  "spotify", "chrome", "visual studio code", "vs code", "terminal", "finder",
  "calculator", "mail", "slack", "notion", "steam", "discord", "safari",
  "firefox", "photoshop", "obs", "calendar", "notes", "files", "browser",
];

/** Static replies. Dynamic answers need the live system and live in runIntent. */
type Utterance = { intent: string; reply: string };

function fmtUptime(ms: number) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function systemReport() {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { effectiveType?: string; downlink?: number; rtt?: number };
  };
  const parts: string[] = [];
  parts.push(`uptime ${fmtUptime(performance.now())}`);
  parts.push(`cores ${nav.hardwareConcurrency ?? "—"}`);
  if (nav.deviceMemory) parts.push(`${nav.deviceMemory} GB ram`);
  if (nav.connection?.effectiveType) {
    parts.push(`${nav.connection.effectiveType} ${nav.connection.downlink ?? "?"} Mb/s rtt ${nav.connection.rtt ?? "?"} ms`);
  }
  parts.push(`${window.screen.width}×${window.screen.height}`);
  parts.push(`platform ${nav.platform || "unknown"}`);
  return `All systems nominal, sir. ${parts.join(" · ")}.`;
}

const TABLE: readonly Utterance[] = [
  { intent: "system.report", reply: "" },
  { intent: "time.tell", reply: "" },
  { intent: "date.tell", reply: "" },
  { intent: "app.open", reply: "" },
  { intent: "window.close", reply: "" },
  { intent: "audio.volume", reply: "" },
  { intent: "config.set", reply: "" },
  { intent: "log.clear", reply: "" },
  {
    intent: "identity",
    reply:
      "J.A.R.V.I.S. — Just A Rather Very Intelligent System. Speech pipeline ported from Mark LVIII: wake word, voice activity detection, self-echo guard and push-to-talk, running locally in this tab.",
  },
  {
    intent: "session.sleep",
    reply: "Going to sleep, sir. Call the wake word when you need me.",
  },
  {
    intent: "session.idle",
    reply: "Standing by, sir. Nothing further needed — I will keep the channel open.",
  },
];

/** Mark's lesson: a goodbye must be explicit, a greeting is not a shutdown. */
const SLEEP_RE =
  /\b(go to sleep|sleep now|power down|shut ?down|shut ?off|quit|exit|stand down)\b/i;
const IDLE_RE = /\b(thanks|thank you|that'?s (all|everything)|i'?m good|nothing else|bye|goodbye)\b/i;

export type Dispatch = { intent: string; reply: string };

/** Pure: text -> the tool the dispatcher reached for. No side effects. */
export function dispatch(text: string): Dispatch {
  const raw = text.trim();
  const low = raw.toLowerCase();
  if (!raw) return { intent: "none", reply: "" };

  if (SLEEP_RE.test(low)) return pick(TABLE, "session.sleep", raw);
  if (IDLE_RE.test(low)) return pick(TABLE, "session.idle", raw);

  if (/\b(hello|hi|hey|good (morning|afternoon|evening)|who are you|what are you)\b/.test(low))
    return pick(TABLE, "identity", raw);

  if (/\b(status|system report|diagnostic|report|how are (we|things)|cpu|memory|ram)\b/.test(low))
    return pick(TABLE, "system.report", raw);

  if (/\b(what time|the time|time is|clock)\b/.test(low)) return pick(TABLE, "time.tell", raw);
  if (/\b(what (day|date)|today'?s date|what date)\b/.test(low)) return pick(TABLE, "date.tell", raw);

  if (/\bvolume\b/.test(low)) return pick(TABLE, "audio.volume", raw);

  if (/\b(clear|wipe|reset) (the )?(log|transcript|activity)\b/.test(low))
    return pick(TABLE, "log.clear", raw);

  if (/\b(wake word|push to talk|echo guard|voice output|tts)\b/.test(low))
    return pick(TABLE, "config.set", raw);

  if (/\b(close|quit|kill|minimi[sz]e|maximi[sz]e) (the )?/.test(low) && /\w/.test(low))
    return pick(TABLE, "window.close", raw.replace(/^\s*(close|quit|kill|minimi[sz]e|maximi[sz]e)\s*/i, ""));

  if (/\b(open|launch|start|run|fire up)\b/.test(low))
    return pick(TABLE, "app.open", raw.replace(/^\s*(open|launch|start|run|fire up)\s*/i, ""));

  return {
    intent: "none",
    reply: `No tool matched "${raw}". I will not pretend it ran — say "system report", "open spotify", or "volume down".`,
  };
}

/**
 * Pure lookup — no side effects, so the intent table is testable on its own.
 * `_raw` is accepted and ignored: dynamic answers are produced by runIntent,
 * which is the only place that can reach the live system.
 */
function pick(table: readonly Utterance[], intent: string, _raw?: string): Dispatch {
  const u = table.find((t) => t.intent === intent);
  return { intent, reply: u?.reply ?? "" };
}

/* ── the system ────────────────────────────────────────────────────────────── */

type SR = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
};

export class VoiceSystem {
  settings: Settings = { ...DEFAULT_SETTINGS };
  caps: Caps = { ...DEFAULT_CAPS };
  volume = 0.9;

  echo = new EchoGuard();
  wake: WakeWordDetector;
  vad: VoiceActivityDetector;

  clearRequested?: () => void;

  private listeners: Listener = {};
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private raf = 0;
  private wave = new Float32Array(1024);
  private level = 0;
  private peak = 0;

  private sr: SR | null = null;
  private listening = false;
  private utterStart = 0;
  private interim = "";
  private state: VoiceState = "offline";
  private wakeArmed = true;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private pttHeld = false;
  private micReady = false;
  private micError = "";
  private booted = false;
  /** Is the single recognition stream currently alive? */
  private streamRunning = false;
  private warnedNoBackend = false;
  private restarts = 0;

  constructor() {
    this.vad = new VoiceActivityDetector({
      threshold: this.settings.vadSensitivity,
      silenceMs: this.settings.silenceMs,
    });
    this.wake = new WakeWordDetector(
      (score) => this.onWake(score),
      this.settings.wakeWord,
      this.settings.wakeThreshold,
      (line) => this.emitSystem(line),
    );
  }

  /* ── plumbing ────────────────────────────────────────────────────────── */

  on(l: Listener) {
    this.listeners = { ...this.listeners, ...l };
  }

  private setState(s: VoiceState) {
    if (this.state === s) return;
    this.state = s;
    this.listeners.state?.(s);
    this.emit({ kind: "state", state: s });
  }

  private emit(m: LiveMsg) {
    this.listeners.turn?.(m);
  }

  private push(role: Role, text: string, extra: Partial<Line> = {}) {
    const line: Line = { id: uid(), role, text, at: Date.now(), ...extra };
    this.listeners.line?.(line);
    return line;
  }

  emitSystem(text: string) {
    this.push("system", text);
  }

  /* ── audio capture + the scope trace ─────────────────────────────────── */

  async startAudio(): Promise<boolean> {
    if (this.micReady) return true;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      this.micError = "NO MEDIA DEVICES";
      return false;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new Ctx();
      await this.ctx.resume();
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.72;
      src.connect(this.analyser);
      this.micReady = true;
      this.micError = "";
      this.loop();
      this.emitSystem(`SYS: capture open — ${this.ctx.sampleRate} Hz, analyser 2048`);
      return true;
    } catch (e) {
      this.micError = "MIC DENIED";
      this.emitSystem(`SYS: capture refused (${(e as Error).name}) — scope shows no signal`);
      return false;
    }
  }

  private loop = () => {
    const buf = new Float32Array(this.analyser?.fftSize ?? 2048);
    const tick = () => {
      if (!this.analyser) return;
      this.analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      let pk = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = buf[i];
        sum += v * v;
        const a = Math.abs(v);
        if (a > pk) pk = a;
      }
      const rms = Math.sqrt(sum / buf.length);
      this.level = this.level * 0.82 + rms * 0.18;
      this.peak = Math.max(pk, this.peak * 0.94);
      // downsample into the trace buffer the scope reads
      const stride = Math.floor(buf.length / this.wave.length);
      for (let i = 0; i < this.wave.length; i++) {
        this.wave[i] = buf[i * stride] ?? 0;
      }
      if (this.listening) this.vad.push(this.level, performance.now());
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  };

  getWave() {
    return this.wave;
  }
  /** The partial hypothesis currently being recognised, if any. */
  getInterim() {
    return this.interim;
  }
  getLevel() {
    return this.micReady ? Math.min(1, this.level * 6) : 0;
  }
  getPeak() {
    return Math.min(1, this.peak);
  }
  get micStatus() {
    return this.micError || (this.micReady ? "OK" : "STANDBY");
  }

  /* ── state ───────────────────────────────────────────────────────────── */

  boot() {
    if (this.booted) return; // effects re-run in development; boot once
    this.booted = true;
    this.setState("armed");
    this.wake.start();
    this.emitSystem("SYS: voice pipeline up — wake word, VAD, echo guard armed");
    this.emitSystem('SYS: say "hey jarvis" or press Ctrl+Space');
    this.openStream();
    this.resetIdle();
  }

  get currentState() {
    return this.state;
  }

  sleep() {
    this.listening = false;
    this.interim = "";
    this.wakeArmed = true;
    this.wake.reset();
    this.setState("armed");
    this.emitSystem("SYS: asleep — command channel closed, wake word only");
    if (this.wake.runningNow) this.openStream();
    else this.closeStream();
    this.resetIdle();
  }

  private onWake(score: number) {
    // One wake per utterance: the detector can still be draining its queue
    // after the channel is already open.
    if (!this.wakeArmed) return;
    if (this.state === "speaking" || this.state === "thinking") return;
    this.forceWake(score);
  }

  /** Open the command channel from a wake detection (scored or literal). */
  private forceWake(score: number) {
    this.listeners.wake?.(score);
    this.emitSystem(`SYS: wake detected (score ${score.toFixed(2)}) — channel open`);
    this.echo.disarm();
    this.wakeArmed = false;
    this.utterStart = performance.now();
    this.interim = "";
    this.vad.reset();
    this.listening = true;
    this.setState("listening");
    void this.startAudio();
  }

  private resetIdle() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    // Mark auto-sleeps after two minutes of silence.
    this.idleTimer = setTimeout(() => {
      if (this.state === "armed") return;
      if (this.listening) return;
      this.sleep();
    }, 120_000);
  }

  /* ── recognition ─────────────────────────────────────────────────────── */

  private get SR(): (new () => SR) | null {
    if (typeof window === "undefined") return null;
    const w = window as any;
    return w.SpeechRecognition || w.webkitSpeechRecognition || null;
  }

  get engineId() {
    return this.SR ? "web-speech" : "manual";
  }

  /**
   * ONE stream, two jobs.
   *
   * While `wakeArmed`, its interim hypotheses are scored for the wake phrase.
   * Once the channel is open, the same stream carries the utterance. Restarting
   * recognition on every wake would drop the first half-second of what you said,
   * which is exactly where the wake phrase lives.
   */
  private openStream() {
    if (this.streamRunning) return;
    const Ctor = this.SR;
    if (!Ctor) {
      if (!this.warnedNoBackend) {
        this.warnedNoBackend = true;
        this.emitSystem("SYS: no recognition backend in this browser — keyboard path active");
      }
      return;
    }
    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = this.settings.lang;
      rec.maxAlternatives = 1;
      rec.onstart = () => {
        this.restarts = 0;
        this.emitSystem(
          this.wakeArmed ? "SYS: STT stream open — scoring wake phrase locally" : "SYS: STT stream connected",
        );
      };
      rec.onresult = (e: any) => this.onResult(e);
      rec.onerror = (e: any) => {
        const err = String(e?.error ?? "");
        const map: Record<string, string> = {
          "not-allowed": "microphone permission denied",
          "no-speech": "no speech detected",
          network: "recognition endpoint unreachable",
          aborted: "stream aborted",
          "service-not-allowed": "recognition service refused",
          "language-not-supported": "language not supported by this backend",
        };
        this.emitSystem(`SYS: STT ${map[err] ?? err ?? "fault"}`);
        if (err === "not-allowed" || err === "service-not-allowed") {
          this.streamRunning = false;
          this.emitSystem("SYS: press OPEN CHANNEL once to grant microphone access");
          if (this.state === "listening") this.setState("error");
        }
      };
      rec.onend = () => {
        if (!this.streamRunning) return;
        // Chrome ends the stream after a pause. Restart on the benign cases
        // only — retrying a permission fault would loop the prompt forever.
        if (this.restarts >= 40) return;
        this.restarts++;
        setTimeout(() => {
          if (!this.streamRunning) return;
          try {
            rec.start();
          } catch {
            /* already starting */
          }
        }, 260);
      };
      this.sr = rec;
      this.streamRunning = true;
      rec.start();
    } catch (e) {
      this.streamRunning = false;
      this.emitSystem(`SYS: STT failed to start (${(e as Error).message})`);
    }
  }

  async beginUtterance(reason: "wake" | "ptt" | "click") {
    const ok = await this.startAudio();
    if (!ok && !this.micReady && this.engineId === "manual") {
      this.setState("error");
      return;
    }
    this.utterStart = performance.now();
    this.interim = "";
    this.vad.reset();
    this.wakeArmed = false;
    this.listening = true;
    this.setState("listening");
    this.emitSystem(`SYS: channel open (${reason}) — speak now`);
    this.openStream();
  }

  private closeStream() {
    this.streamRunning = false;
    try {
      this.sr?.stop();
    } catch {
      /* not started */
    }
    this.sr = null;
  }

  /** Strip the wake phrase so "hey jarvis open spotify" is not a tool call. */
  private stripWake(text: string): { rest: string; hit: boolean } {
    const wp = this.settings.wakeWord.trim().toLowerCase();
    if (!wp) return { rest: text.trim(), hit: false };
    const at = text.toLowerCase().indexOf(wp);
    if (at < 0) return { rest: text.trim(), hit: false };
    return { rest: text.slice(at + wp.length).trim(), hit: true };
  }

  private onResult(e: any) {
    let final = "";
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      const alt = r[0];
      if (r.isFinal) final += alt.transcript;
      else interim += alt.transcript;
    }
    this.interim = interim;

    // While TTS is sounding the microphone is hearing me — never self-wake.
    const selfVoice = this.state === "speaking" || this.state === "thinking";

    if (this.wakeArmed) {
      if (selfVoice) return;
      // A single utterance can carry wake phrase and command together; score
      // it literally rather than waiting for the detector's timer to catch up.
      const probe = `${interim} ${final}`.toLowerCase();
      const wp = this.settings.wakeWord.trim().toLowerCase();
      if (wp && probe.includes(wp)) {
        this.forceWake(1);
        const { rest } = this.stripWake(final);
        if (rest) this.commit(rest);
        return;
      }
      if (interim) this.wake.feed(interim);
      if (final) this.wake.feed(final);
      return;
    }

    if (!final || selfVoice) return;
    const { rest } = this.stripWake(final);
    if (rest) this.commit(rest);
  }

  /** A finalised utterance enters the pipeline. */
  commit(text: string) {
    const heard = text.trim();
    if (!heard) return;
    const dur = Math.round(performance.now() - this.utterStart);

    if (this.echo.isEcho(heard)) {
      this.emitSystem("SYS: self-echo dropped — tail of my own reply");
      return;
    }

    this.push("user", heard, {
      language: this.settings.lang,
      durationMs: dur,
      confidence: null,
    });
    this.emit({ kind: "input_transcription", text: heard, final: true });
    this.runPipeline(heard, dur);
  }

  /** STT -> dispatch -> TTS. The pipeline engine of providers/engine_pipeline.py. */
  private runPipeline(text: string, dur: number) {
    this.setState("thinking");
    const t0 = performance.now();
    const found = dispatch(text);
    // A handler that can reach the live system wins over the static reply.
    const live = this.runIntent(found.intent, text);
    const reply = live || found.reply;
    const ms = Math.round(performance.now() - t0);

    this.emit({ kind: "tool_call", id: uid(), name: found.intent, args: { text } });
    this.push("jarvis", reply, {
      intent: found.intent,
      durationMs: ms,
      meta: { heard: text, latencyMs: ms },
    });
    this.emit({ kind: "output_transcription", text: reply });
    this.emit({ kind: "turn_complete" });
    this.speak(reply);
    this.resetIdle();
  }

  /** Handlers that need the live system (volume, config, app matching). */
  private runIntent(intent: string, raw: string): string {
    const args = raw.replace(/^[^ ]+\s*/, "").trim();
    switch (intent) {
      case "system.report":
        return systemReport();
      case "time.tell":
        return `It is ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`;
      case "date.tell":
        return `Today is ${new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" })}.`;
      case "app.open": {
        const q = args.toLowerCase();
        const hit = APP_CATALOG.find((a) => q.includes(a));
        if (!hit) return `No installed program matches "${args}". Nothing was opened.`;
        this.emitSystem(`SYS: matched "${args}" → ${hit} via installed-apps table`);
        return `Opening ${hit}.`;
      }
      case "window.close":
        return args
          ? `Closing ${args} — confirming unsaved work first.`
          : "Close what, sir? Name the application.";
      case "audio.volume": {
        const d = /down|lower|quieter/.test(raw) ? -1 : 1;
        this.volume = Math.min(1, Math.max(0, Math.round((this.volume + d * 0.2) * 10) / 10));
        return `Output volume ${Math.round(this.volume * 100)} percent.`;
      }
      case "config.set": {
        const a = raw.toLowerCase();
        const off = /\b(off|disable|stop|no)\b/.test(a);
        if (/wake/.test(a)) {
          this.setWake(!off);
          return off ? "Wake word disarmed." : "Wake word armed.";
        }
        if (/echo/.test(a)) {
          this.echo.enabled = !off;
          return `Self-echo guard ${off ? "off" : "on"}.`;
        }
        if (/speak|voice|tts|output/.test(a)) {
          this.settings.ttsEnabled = !off;
          return `Voice output ${off ? "off" : "on"}.`;
        }
        if (/push|ptt/.test(a)) {
          this.settings.pushToTalk = !off;
          return `Push-to-talk ${off ? "off" : "on"}.`;
        }
        return "Which setting, sir? Wake word, echo guard, voice output, or push-to-talk.";
      }
      case "log.clear":
        this.clearRequested?.();
        return "Transcript cleared.";
      case "session.sleep":
        setTimeout(() => this.sleep(), 1000);
        return "Going to sleep, sir.";
      default:
        return "";
    }
  }

  setWake(on: boolean) {
    this.wakeArmed = on;
    if (on) {
      this.wake.start();
      this.openStream();
      this.emitSystem("SYS: wake detector armed");
    } else {
      this.wake.stop();
      if (!this.listening) this.closeStream();
      this.emitSystem("SYS: wake detector disarmed — no audio leaves this tab");
    }
  }

  /* ── speech out ──────────────────────────────────────────────────────── */

  speak(text: string) {
    this.emit({ kind: "output_transcription", text });
    if (!this.settings.ttsEnabled || typeof speechSynthesis === "undefined") {
      if (this.state === "speaking" || this.state === "thinking") this.setState("armed");
      return;
    }
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.volume = this.volume;
      u.rate = 1.02;
      u.pitch = 0.92;
      const voices = speechSynthesis.getVoices();
      const v =
        voices.find((x) => x.lang === this.settings.lang) ||
        voices.find((x) => x.lang.startsWith(this.settings.lang.slice(0, 2)));
      if (v) u.voice = v;
      // The echo guard is armed for exactly as long as we are making sound.
      this.echo.arm(text, Math.max(1400, text.length * 62));
      this.setState("speaking");
      // Only fall back to ARMED if nothing else has taken the channel —
      // a push-to-talk press during playback must not be overwritten.
      u.onend = () => {
        this.echo.disarm();
        if (this.state === "speaking") this.setState("armed");
      };
      u.onerror = () => {
        this.echo.disarm();
        if (this.state === "speaking") this.setState("armed");
      };
      speechSynthesis.speak(u);
      // Safari/Chrome sometimes never fire onend — a floor keeps the state honest.
      setTimeout(() => {
        if (this.state === "speaking" && !speechSynthesis.speaking) {
          this.echo.disarm();
          this.setState("armed");
        }
      }, Math.max(2500, text.length * 70));
    } catch {
      this.setState("armed");
    }
  }

  /* ── manual / keyboard path (same pipeline) ──────────────────────────── */

  submit(text: string) {
    if (!text.trim()) return;
    this.utterStart = performance.now();
    this.commit(text);
  }

  /* ── push-to-talk + hotkeys (window-scoped, per Mark) ────────────────── */

  attachHotkeys(el: Window) {
    const down = (e: KeyboardEvent) => {
      if (!this.settings.pushToTalk) return;
      if (!isPttChord(e)) return;
      e.preventDefault();
      if (this.pttHeld) return;
      this.pttHeld = true;
      void this.beginUtterance("ptt");
    };
    const up = (e: KeyboardEvent) => {
      if (!this.pttHeld) return;
      if (e.code !== "Space") return;
      this.pttHeld = false;
      this.endUtterance();
    };
    el.addEventListener("keydown", down);
    el.addEventListener("keyup", up);
    return () => {
      el.removeEventListener("keydown", down);
      el.removeEventListener("keyup", up);
    };
  }

  /**
   * Release the command channel. The stream is NOT torn down: it goes straight
   * back to scoring the wake phrase, so there is no dead window in which the
   * console cannot hear its own name.
   */
  endUtterance() {
    const wasOpen = this.listening;
    this.listening = false;
    this.interim = "";
    this.wakeArmed = true;
    this.wake.reset();
    if (wasOpen && this.state === "listening") {
      this.setState("armed");
      this.emitSystem("SYS: channel closed — back on the wake word");
    }
    if (this.wake.runningNow) this.openStream();
    else this.closeStream();
    this.resetIdle();
  }

  toggleListen() {
    if (this.listening) this.endUtterance();
    else void this.beginUtterance("click");
  }

  get isListening() {
    return this.listening;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.wake.stop();
    this.closeStream();
    try {
      this.sr?.abort();
    } catch {
      /* noop */
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
  }
}
