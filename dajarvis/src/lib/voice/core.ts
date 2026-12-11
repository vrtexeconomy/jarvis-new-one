/**
 * The offline half of the voice system — ports of Mark LVIII's
 * `core/wake_word.py`, `core/echo.py`, the VAD cut-off and the push-to-talk
 * chord. Nothing here touches the network.
 *
 * DESIGN GOALS CARRIED OVER FROM MARK, VERBATIM:
 *   • ZERO cost when the feature is off — the detector's thread is not even
 *     spawned until it is enabled.
 *   • ZERO latency on the audio path — `feed()` is a cheap non-blocking queue
 *     push; inference runs on the detector's own timer so the real-time audio
 *     callback is never slowed.
 *   • Fully local — audio fed here never leaves the machine.
 *
 * THE ONE HONEST DIFFERENCE
 *   Mark runs an openwakeword ONNX model over int16 frames at 16 kHz. A
 *   browser has no ONNX runtime by default, so this port scores the wake
 *   phrase against the *interim* transcription stream instead — still local,
 *   still its own thread, still threshold-gated, still reset on sleep. The
 *   interface (`feed` / `on_detect` / `reset` / `ready`) is unchanged so the
 *   model can be dropped back in without touching the console.
 */

export const DEFAULT_THRESHOLD = 0.5;

/* ────────────────────────────────────────────────────────────────────────────
 *  Voice activity detection — energy in, an utterance boundary out.
 *
 *  Mark trims the silence a push-to-talk release leaves at both ends of an
 *  utterance, because Whisper otherwise fills it with an invented sentence.
 *  This is the same trim, done live instead of after the fact.
 * ──────────────────────────────────────────────────────────────────────── */
export type VadEvent = "silence" | "start" | "speech" | "end";

export class VoiceActivityDetector {
  private speaking = false;
  private lastLoudAt = 0;
  private firstLoudAt = 0;

  private opts: { threshold: number; silenceMs: number; minSpeechMs: number };

  constructor(
    opts: Partial<{ threshold: number; silenceMs: number; minSpeechMs: number }> = {},
  ) {
    this.opts = { threshold: 0.02, silenceMs: 1400, minSpeechMs: 220, ...opts };
  }

  configure(p: Partial<{ threshold: number; silenceMs: number; minSpeechMs: number }>) {
    this.opts = { ...this.opts, ...p };
  }

  reset() {
    this.speaking = false;
    this.lastLoudAt = 0;
    this.firstLoudAt = 0;
  }

  /** Feed one frame's RMS. Returns what changed, or null. */
  push(rms: number, now: number): VadEvent | null {
    if (rms >= this.opts.threshold) {
      if (!this.speaking) {
        if (!this.firstLoudAt) this.firstLoudAt = now;
        if (now - this.firstLoudAt >= this.opts.minSpeechMs) {
          this.speaking = true;
          this.lastLoudAt = now;
          return "start";
        }
        return null;
      }
      this.lastLoudAt = now;
      return "speech";
    }
    this.firstLoudAt = 0;
    if (this.speaking && now - this.lastLoudAt >= this.opts.silenceMs) {
      this.speaking = false;
      return "end";
    }
    return this.speaking ? null : "silence";
  }

  get active() {
    return this.speaking;
  }
}

/* ────────────────────────────────────────────────────────────────────────────
 *  Wake word — port of core/wake_word.py's WakeWordDetector.
 * ──────────────────────────────────────────────────────────────────────── */
export class WakeWordDetector {
  private queue: string[] = [];
  private readonly maxsize = 50; // Mark's queue cap, kept
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private readyFlag = false;
  private resetPending = false;
  private buffer = "";
  private lastFire = 0;

  /** Mutable so the settings panel can retarget a live detector. */
  phrase: string;
  threshold: number;
  private readonly onDetect: (score: number) => void;
  private readonly logger: (line: string) => void;

  constructor(
    onDetect: (score: number) => void,
    phrase = "hey jarvis",
    threshold = DEFAULT_THRESHOLD,
    logger: (line: string) => void = () => {},
  ) {
    this.onDetect = onDetect;
    this.phrase = phrase;
    this.threshold = threshold;
    this.logger = logger;
  }

  get ready() {
    return this.readyFlag;
  }
  get runningNow() {
    return this.running;
  }

  /** Load + spawn the inference thread. Idempotent. Never throws. */
  start(): boolean {
    if (this.running) return true;
    this.running = true;
    this.readyFlag = true;
    // Mark's own thread, here a 70 ms timer. feed() never blocks on it.
    this.timer = setInterval(() => this.drain(), 70);
    this.logger(`SYS: wake word listening for "${this.phrase}"`);
    return true;
  }

  stop() {
    this.running = false;
    this.readyFlag = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.queue = [];
    this.buffer = "";
  }

  /**
   * Forget what was heard. Mark found one "Hey Jarvis" firing twelve times in
   * a row and audio from minutes earlier still in the model when it woke
   * again — so sleep always resets.
   */
  reset() {
    this.resetPending = true;
  }

  /** Called from the audio path. Must stay cheap and never block. */
  feed(text: string) {
    if (!this.running || !text) return;
    if (this.queue.length >= this.maxsize) {
      this.queue.shift(); // drop oldest — copy and drop, per Mark
    }
    this.queue.push(text);
  }

  private drain() {
    if (!this.running) return;
    if (this.resetPending) {
      this.resetPending = false;
      this.buffer = "";
      return;
    }
    let changed = false;
    while (this.queue.length) {
      this.buffer = `${this.buffer} ${this.queue.shift()}`.trim().slice(-160);
      changed = true;
    }
    if (!changed) return;

    const score = this.score(this.buffer);
    if (score >= this.threshold) {
      const now = Date.now();
      // refractory period — the 12-detections-in-a-row fix
      if (now - this.lastFire > 2500) {
        this.lastFire = now;
        this.buffer = "";
        this.onDetect(score);
      }
    }
    // trailing phrase consumed → forget it so a re-wake needs a new utterance
    if (this.buffer.includes(this.phrase)) this.buffer = "";
  }

  /** Local score in [0,1]: how much of the wake phrase has been heard. */
  private score(buf: string): number {
    const want = this.phrase.split(/\s+/).filter(Boolean);
    if (!want.length) return 0;
    const got = buf.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/);
    let hit = 0;
    let j = 0;
    for (const w of got) {
      if (j < want.length && w === want[j]) {
        hit++;
        j++;
      }
    }
    return hit / want.length;
  }
}

/* ────────────────────────────────────────────────────────────────────────────
 *  Self-echo guard — port of core/echo.py.
 *
 *  Never answer your own last sentence: the tail of the assistant's voice is
 *  recognised and dropped without muting you. Mark calibrates it; here the
 *  reference is simply the text that TTS is currently playing, which is exact
 *  rather than estimated, so the guard is stricter and cannot drift.
 * ──────────────────────────────────────────────────────────────────────── */
export class EchoGuard {
  private spoken: string[] = [];
  private until = 0;
  enabled = true;

  /** Register what is about to be said aloud. */
  arm(text: string, durationMs: number) {
    this.spoken = normalize(text);
    this.until = Date.now() + Math.max(1200, durationMs);
  }

  disarm() {
    this.spoken = [];
    this.until = 0;
  }

  /** True when `heard` is (part of) the assistant's own voice. */
  isEcho(heard: string): boolean {
    if (!this.enabled || this.spoken.length === 0) return false;
    if (Date.now() > this.until) return false;
    return jaccard(normalize(heard), this.spoken) >= 0.55;
  }
}

function normalize(s: string) {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

function jaccard(a: string[], b: string[]) {
  if (!a.length || !b.length) return 0;
  const setB = new Set(b);
  let hit = 0;
  for (const w of a) if (setB.has(w)) hit++;
  return hit / (a.length + b.length - hit);
}

/* ────────────────────────────────────────────────────────────────────────────
 *  Push-to-talk — port of core/hotkey.py.
 *
 *  Mark is truly global on Windows and window-scoped elsewhere. A browser
 *  cannot be global at all, so this is window-scoped on every platform and
 *  says so rather than pretending.
 * ──────────────────────────────────────────────────────────────────────── */
export const PTT_CHORD = { ctrl: true, code: "Space" } as const;

export function isPttChord(e: KeyboardEvent) {
  return (e.ctrlKey || e.metaKey) && e.code === PTT_CHORD.code;
}
