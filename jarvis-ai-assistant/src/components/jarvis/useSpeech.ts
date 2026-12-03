"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

interface RecAlt {
  transcript: string;
  confidence?: number;
}
interface RecResult {
  isFinal: boolean;
  length: number;
  [i: number]: RecAlt;
}
interface RecEvent {
  resultIndex: number;
  results: { length: number; [i: number]: RecResult };
}
interface Rec {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((e: RecEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

const AWAKE_MS = 14000;

// Broad phonetic match for "Jarvis" across Web Speech API misrecognitions
const WAKE_WORD_CORE =
  /(?:\bj[\s.]*a[\s.]*r[\s.]*v[\s.]*i[\s.]*s\b|\b(?:j[aeo]rv[ieuao]s|j[ae]rvis|jarvus|jarves|jarvice|jervis|gervais|gervis|charvis|charves|tarvis|travis|harvis|darvis|darvish|garvis|javis|javas|jarvish|jar\s+was|jar\s+is|jerv|jarv)\b|(?:hey|ok|okay|yo)\s+(?:service|travis|jervis|jarvis|jarvus))/i;

const INTERRUPT_ONLY_RE =
  /^(?:(?:hey|ok|okay)?\s*(?:j[aeo]rv[ieuao]s|jarvus|gervais|travis)\s*[,.:;!-]*\s*)?(?:stop|quiet|silence|shut up|hold on|hold up|wait|wait a sec(?:ond)?|cancel|never\s*mind|enough|hush|pause|stand down|belay that|be quiet|drop it|nevermind)\b[.!?]*$/i;

const INTERRUPT_PREFIX_RE =
  /^(?:stop|quiet|silence|shut up|hold on|wait|cancel|never\s*mind|enough|stand down|belay that)[,.:;!\s]+(.+)$/i;

const FEMALE_VOICE_HINTS =
  /\b(female|woman|girl|hazel|libby|sonia|maisie|kate|serena|martha|susan|zira|aria|jenny|samantha|victoria|karen|fiona|moira|tessa|veena|rishi_f|eva|helena|catherine|claire|emily|sarah|natasha|olivia|charlotte)\b/i;

const UK_MALE_HINTS =
  /\b(ryan|george|arthur|oliver|daniel|alfie|thomas|elliot|malcolm|brian|edward|charles|henry|sebastian|google uk english male)\b/i;

const MALE_HINTS =
  /\b(male|david|guy|andrew|mark|christopher|steffan|alex|james|richard|eric|roger|liam|connor|william|sam)\b/i;

export function scoreVoice(v: SpeechSynthesisVoice): number {
  const name = v.name.toLowerCase();
  const lang = v.lang.toLowerCase();
  if (!lang.startsWith("en")) return -500;

  let score = 0;
  if (FEMALE_VOICE_HINTS.test(name)) score -= 1000;
  if (/en[-_]gb/i.test(lang) || /united kingdom|uk|british/i.test(name)) score += 140;
  else if (/en[-_]au|en[-_]ie|en[-_]nz/i.test(lang)) score += 60;
  else if (/en[-_]us/i.test(lang)) score += 30;

  if (/natural|online|neural|enhanced|premium/i.test(name)) score += 110;
  if (/google/i.test(name)) score += 60;
  if (UK_MALE_HINTS.test(name)) score += 180;
  else if (MALE_HINTS.test(name)) score += 80;

  if (v.localService) score += 5;
  return score;
}

export function rankVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  return [...voices]
    .filter((v) => v.lang.toLowerCase().startsWith("en"))
    .sort((a, b) => scoreVoice(b) - scoreVoice(a));
}

function normalizeWords(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1);
}

/** Detect if recognized text is speaker echo of what JARVIS is speaking / just spoke. */
function isEchoOfSpoken(transcript: string, spoken: string): boolean {
  const normT = transcript.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const normS = spoken.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!normT || !normS) return false;
  if (normT.length >= 6 && normS.includes(normT)) return true;

  const tWords = normalizeWords(normT);
  const sWords = new Set(normalizeWords(normS));
  if (!tWords.length || !sWords.size) return false;

  let matches = 0;
  for (const w of tWords) {
    if (sWords.has(w)) matches++;
  }
  return matches / tWords.length >= 0.65;
}

function extractWakeCommand(alts: string[]): { matched: boolean; command: string; raw: string } {
  for (const raw of alts) {
    const m = WAKE_WORD_CORE.exec(raw);
    if (m) {
      const command = raw.slice(m.index + m[0].length).replace(/^[\s,.:;!-]+/, "").trim();
      return { matched: true, command, raw };
    }
  }
  return { matched: false, command: "", raw: alts[0] ?? "" };
}

let audioCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext | null {
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx ??= new Ctor();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  } catch {
    return null;
  }
}

export function chime(freqs: number[] = [740, 1108], gainPeak = 0.08) {
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    freqs.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      const t0 = ctx.currentTime + i * 0.075;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gainPeak, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
      o.connect(g).connect(ctx.destination);
      o.start(t0);
      o.stop(t0 + 0.18);
    });
  } catch {}
}

export type SpeechOptions = {
  onCommand: (text: string) => void;
  onInterrupt?: () => void;
  wakeWord: boolean;
  lang?: string;
  voiceURI?: string;
  rate?: number;
  pitch?: number;
  preferApiTts?: boolean;
};

export function useSpeech(opts: SpeechOptions) {
  const [supported, setSupported] = useState(true);
  const [micOn, setMicOn] = useState(false);
  const [awake, setAwake] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [interim, setInterim] = useState("");
  const [micError, setMicError] = useState<string | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [pushTalking, setPushTalking] = useState(false);

  // Live audio level refs (0..1) for smooth 60fps canvas animation
  const micLevelRef = useRef(0);
  const speakLevelRef = useRef(0);

  const recRef = useRef<Rec | null>(null);
  const recStateRef = useRef<"idle" | "starting" | "running" | "stopping">("idle");
  const micOnRef = useRef(false);
  const awakeUntil = useRef(0);
  const speakingRef = useRef(false);
  const spokenTextRef = useRef("");
  const lastSpeechEnd = useRef(0);
  const interimWakeChimeRef = useRef(false);
  const interimCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastInterimTextRef = useRef("");
  const autoCommittedRef = useRef<{ text: string; at: number } | null>(null);
  const lastSubmittedRef = useRef<{ text: string; at: number } | null>(null);
  const speakSessionRef = useRef(0);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const keepAliveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pushTalkingRef = useRef(false);
  const processTranscriptRef = useRef<(alts: string[], isFinal: boolean) => void>(() => {});

  // Audio analyser for live mic waveform + WebRTC echo cancellation
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const analyserRafRef = useRef(0);

  const optsRef = useRef(opts);
  const prevLangRef = useRef(opts.lang);
  useEffect(() => {
    optsRef.current = opts;
    if (recRef.current && opts.lang && opts.lang !== prevLangRef.current) {
      prevLangRef.current = opts.lang;
      recRef.current.lang = opts.lang;
      if (micOnRef.current && recStateRef.current === "running") {
        try {
          recStateRef.current = "stopping";
          recRef.current.stop();
        } catch {}
      }
    }
  }, [opts]);

  const resolveVoice = useCallback((): SpeechSynthesisVoice | null => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
    const all = window.speechSynthesis.getVoices();
    if (!all.length) return null;
    const wantedURI = optsRef.current.voiceURI;
    if (wantedURI) {
      const exact = all.find((v) => v.voiceURI === wantedURI);
      if (exact) return exact;
    }
    const ranked = rankVoices(all);
    return ranked[0] ?? all[0];
  }, []);

  const activeVoiceName = useMemo(() => {
    if (!voices.length) return "";
    if (opts.voiceURI) {
      const exact = voices.find((v) => v.voiceURI === opts.voiceURI);
      if (exact) return exact.name;
    }
    return voices[0]?.name ?? "";
  }, [voices, opts.voiceURI]);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    setSupported(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition) && "speechSynthesis" in window);

    const loadVoices = () => {
      if (!("speechSynthesis" in window)) return;
      const ranked = rankVoices(window.speechSynthesis.getVoices());
      setVoices(ranked);
    };

    loadVoices();
    window.speechSynthesis?.addEventListener?.("voiceschanged", loadVoices);

    const awakeTick = setInterval(() => {
      setAwake(Date.now() < awakeUntil.current);
    }, 250);

    // Decay speak envelope smoothly
    let raf = 0;
    const decayLoop = () => {
      if (!speakingRef.current && speakLevelRef.current > 0.005) {
        speakLevelRef.current *= 0.85;
      } else if (speakingRef.current) {
        speakLevelRef.current = Math.max(0.18, speakLevelRef.current * 0.92);
      }
      raf = requestAnimationFrame(decayLoop);
    };
    raf = requestAnimationFrame(decayLoop);

    return () => {
      clearInterval(awakeTick);
      cancelAnimationFrame(raf);
      window.speechSynthesis?.removeEventListener?.("voiceschanged", loadVoices);
    };
  }, []);

  const clearCommitTimer = useCallback(() => {
    if (interimCommitTimerRef.current) {
      clearTimeout(interimCommitTimerRef.current);
      interimCommitTimerRef.current = null;
    }
  }, []);

  const extendAwake = useCallback((ms = AWAKE_MS) => {
    awakeUntil.current = Date.now() + ms;
    setAwake(true);
  }, []);

  const cancelSpeech = useCallback(() => {
    speakSessionRef.current++;
    if (keepAliveTimerRef.current) {
      clearInterval(keepAliveTimerRef.current);
      keepAliveTimerRef.current = null;
    }
    try {
      ttsAbortRef.current?.abort();
    } catch {}
    ttsAbortRef.current = null;
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
        audioElRef.current.src = "";
      } catch {}
      audioElRef.current = null;
    }
    try {
      window.speechSynthesis?.cancel();
    } catch {}
    if (speakingRef.current) {
      speakingRef.current = false;
      lastSpeechEnd.current = Date.now();
      setSpeaking(false);
      speakLevelRef.current = 0;
    }
  }, []);

  const submitCommand = useCallback(
    (rawCommand: string) => {
      const cmd = rawCommand.trim();
      if (!cmd) return;
      const now = Date.now();
      if (
        lastSubmittedRef.current &&
        lastSubmittedRef.current.text.toLowerCase() === cmd.toLowerCase() &&
        now - lastSubmittedRef.current.at < 1800
      ) {
        return;
      }
      lastSubmittedRef.current = { text: cmd, at: now };
      lastInterimTextRef.current = "";
      clearCommitTimer();
      interimWakeChimeRef.current = false;
      setInterim("");
      // Keep conversation window alive briefly unless user is in strict wake mode;
      // speak() will also refresh AWAKE_MS when done.
      awakeUntil.current = 0;
      setAwake(false);
      optsRef.current.onCommand(cmd);
    },
    [clearCommitTimer],
  );

  const processTranscript = useCallback(
    (alts: string[], isFinal: boolean) => {
      const primary = (alts[0] ?? "").trim();
      if (!primary) return;

      const now = Date.now();
      const currentlySpeaking = speakingRef.current;
      const recentlySpoke = now - lastSpeechEnd.current < 1300;

      // Filter out JARVIS's own speaker echo during or right after speech
      if ((currentlySpeaking || recentlySpoke) && !INTERRUPT_ONLY_RE.test(primary)) {
        if (isEchoOfSpoken(primary, spokenTextRef.current)) {
          return;
        }
      }

      // Check for explicit interruption while JARVIS is speaking
      if (currentlySpeaking) {
        if (INTERRUPT_ONLY_RE.test(primary)) {
          cancelSpeech();
          clearCommitTimer();
          setInterim("");
          extendAwake();
          if (isFinal) {
            optsRef.current.onInterrupt?.();
          } else {
            autoCommittedRef.current = { text: primary, at: now };
            optsRef.current.onInterrupt?.();
          }
          return;
        }

        const wordCount = normalizeWords(primary).length;
        const wakeCheck = extractWakeCommand(alts);
        // Real barge-in: wake word OR >= 2 distinct non-echo words spoken over JARVIS
        if (wakeCheck.matched || wordCount >= 2) {
          cancelSpeech();
          chime([620], 0.05);
          extendAwake();
        } else {
          return;
        }
      }

      // If this exact text was just auto-committed from interim, skip duplicate final
      if (
        isFinal &&
        autoCommittedRef.current &&
        now - autoCommittedRef.current.at < 2600 &&
        (autoCommittedRef.current.text.toLowerCase() === primary.toLowerCase() ||
          primary.toLowerCase().includes(autoCommittedRef.current.text.toLowerCase()))
      ) {
        autoCommittedRef.current = null;
        setInterim("");
        return;
      }

      // Strip leading interrupt cue if user said "stop, what's the weather"
      let cleanedAlts = alts;
      const prefixMatch = INTERRUPT_PREFIX_RE.exec(primary);
      if (prefixMatch?.[1]) {
        cleanedAlts = [prefixMatch[1].trim(), ...alts];
      }

      const wakeRequired = optsRef.current.wakeWord && !pushTalkingRef.current;
      const isAwakeNow = now < awakeUntil.current;

      if (!wakeRequired) {
        if (isFinal) {
          submitCommand(cleanedAlts[0]);
        } else {
          setInterim(cleanedAlts[0]);
          if (cleanedAlts[0] !== lastInterimTextRef.current) {
            lastInterimTextRef.current = cleanedAlts[0];
            clearCommitTimer();
            interimCommitTimerRef.current = setTimeout(() => {
              const txt = lastInterimTextRef.current.trim();
              if (txt && !speakingRef.current) {
                autoCommittedRef.current = { text: txt, at: Date.now() };
                submitCommand(txt);
              }
            }, 1350);
          }
        }
        return;
      }

      // Wake-word mode
      const wakeHit = extractWakeCommand(cleanedAlts);
      if (wakeHit.matched) {
        if (!isFinal) {
          // Instant wake feedback on interim!
          if (!interimWakeChimeRef.current) {
            interimWakeChimeRef.current = true;
            chime([784, 1175], 0.06);
          }
          extendAwake();
          setInterim(wakeHit.command || "Listening…");

          if (wakeHit.command.length >= 3 && wakeHit.command !== lastInterimTextRef.current) {
            lastInterimTextRef.current = wakeHit.command;
            clearCommitTimer();
            interimCommitTimerRef.current = setTimeout(() => {
              const txt = lastInterimTextRef.current.trim();
              if (txt && txt !== "Listening…" && !speakingRef.current) {
                autoCommittedRef.current = { text: primary, at: Date.now() };
                submitCommand(txt);
              }
            }, 1350);
          }
          return;
        }

        // Final with wake word
        interimWakeChimeRef.current = false;
        if (!wakeHit.command) {
          chime([784, 1175], 0.07);
          extendAwake();
          setInterim("");
          optsRef.current.onCommand("");
          return;
        }
        chime([988], 0.05);
        submitCommand(wakeHit.command);
        return;
      }

      // No wake word in transcript, check if already awake
      if (isAwakeNow) {
        if (isFinal) {
          submitCommand(cleanedAlts[0]);
        } else {
          setInterim(cleanedAlts[0]);
          if (cleanedAlts[0] !== lastInterimTextRef.current) {
            lastInterimTextRef.current = cleanedAlts[0];
            clearCommitTimer();
            interimCommitTimerRef.current = setTimeout(() => {
              const txt = lastInterimTextRef.current.trim();
              if (txt && !speakingRef.current) {
                autoCommittedRef.current = { text: txt, at: Date.now() };
                submitCommand(txt);
              }
            }, 1250);
          }
        }
      }
    },
    [cancelSpeech, clearCommitTimer, extendAwake, submitCommand],
  );

  useEffect(() => {
    processTranscriptRef.current = processTranscript;
  }, [processTranscript]);

  const startAnalyser = useCallback(async () => {
    if (mediaStreamRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      mediaStreamRef.current = stream;
      const ctx = getAudioCtx();
      if (!ctx) return;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const sample = () => {
        if (!mediaStreamRef.current) {
          micLevelRef.current = 0;
          return;
        }
        analyser.getByteFrequencyData(data);
        let sum = 0;
        const bins = Math.min(32, data.length);
        for (let i = 0; i < bins; i++) sum += data[i];
        const avg = sum / (bins * 255);
        micLevelRef.current = micLevelRef.current * 0.65 + Math.min(1, avg * 2.4) * 0.35;
        analyserRafRef.current = requestAnimationFrame(sample);
      };
      analyserRafRef.current = requestAnimationFrame(sample);
    } catch {
      // Non-fatal: SpeechRecognition can still operate independently
    }
  }, []);

  const stopAnalyser = useCallback(() => {
    cancelAnimationFrame(analyserRafRef.current);
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    micLevelRef.current = 0;
  }, []);

  const ensureRec = useCallback((): Rec | null => {
    if (recRef.current) return recRef.current;
    const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return null;

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.lang = optsRef.current.lang || "en-US";

    rec.onstart = () => {
      recStateRef.current = "running";
    };

    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const alts: string[] = [];
        for (let j = 0; j < r.length; j++) {
          if (r[j]?.transcript) alts.push(r[j].transcript);
        }
        if (!alts.length) continue;
        processTranscriptRef.current(alts, r.isFinal);
      }
    };

    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        micOnRef.current = false;
        recStateRef.current = "idle";
        setMicOn(false);
        stopAnalyser();
        setMicError("Microphone access denied. Grant permission in browser settings and re-engage.");
      } else if (e.error === "audio-capture") {
        setMicError("No active microphone detected.");
      } else if (e.error === "network") {
        setMicError("Speech recognition service unreachable — check network connection.");
      }
    };

    rec.onend = () => {
      recStateRef.current = "idle";
      if (micOnRef.current) {
        setTimeout(() => {
          if (micOnRef.current && recStateRef.current === "idle") {
            try {
              recStateRef.current = "starting";
              rec.start();
            } catch {
              recStateRef.current = "idle";
            }
          }
        }, 120);
      }
    };

    recRef.current = rec;
    return rec;
  }, [processTranscript, stopAnalyser]);

  // Watchdog: ensure mic stays alive if Chrome silently drops recognition
  useEffect(() => {
    const id = setInterval(() => {
      if (micOnRef.current && recStateRef.current === "idle" && recRef.current) {
        try {
          recStateRef.current = "starting";
          recRef.current.start();
        } catch {
          recStateRef.current = "idle";
        }
      }
    }, 2200);
    return () => clearInterval(id);
  }, []);

  const startMic = useCallback(() => {
    const rec = ensureRec();
    if (!rec) return;
    setMicError(null);
    micOnRef.current = true;
    setMicOn(true);
    startAnalyser();
    if (recStateRef.current === "idle") {
      try {
        recStateRef.current = "starting";
        rec.start();
      } catch {
        recStateRef.current = "idle";
      }
    }
  }, [ensureRec, startAnalyser]);

  const stopMic = useCallback(() => {
    micOnRef.current = false;
    setMicOn(false);
    setInterim("");
    clearCommitTimer();
    stopAnalyser();
    if (recRef.current && recStateRef.current !== "idle") {
      try {
        recStateRef.current = "stopping";
        recRef.current.stop();
      } catch {
        recStateRef.current = "idle";
      }
    }
  }, [clearCommitTimer, stopAnalyser]);

  /** Manually wake JARVIS (click, gesture, or hotkey). */
  const wake = useCallback(() => {
    cancelSpeech();
    chime([784, 1175], 0.07);
    extendAwake();
    if (!micOnRef.current) startMic();
  }, [cancelSpeech, extendAwake, startMic]);

  /** Push-to-talk start (interrupts JARVIS + listens immediately without wake word). */
  const beginPushToTalk = useCallback(() => {
    cancelSpeech();
    pushTalkingRef.current = true;
    setPushTalking(true);
    chime([880], 0.05);
    extendAwake();
    if (!micOnRef.current) startMic();
  }, [cancelSpeech, extendAwake, startMic]);

  const endPushToTalk = useCallback(() => {
    pushTalkingRef.current = false;
    setPushTalking(false);
    const pending = lastInterimTextRef.current.trim();
    if (pending && pending !== "Listening…" && !speakingRef.current) {
      autoCommittedRef.current = { text: pending, at: Date.now() };
      submitCommand(pending);
    }
  }, [submitCommand]);

  const speakBrowser = useCallback(
    (text: string, sessionId: number) =>
      new Promise<void>((resolve) => {
        if (!("speechSynthesis" in window)) return resolve();

        try {
          window.speechSynthesis.cancel();
        } catch {}

        // Split by sentence boundaries into natural phrasing chunks
        const sentences = text.replace(/\s+/g, " ").match(/[^.!?]+[.!?]*\s*/g) ?? [text];
        const queue: string[] = [];
        let cur = "";
        for (const s of sentences) {
          if ((cur + s).length > 200 && cur) {
            queue.push(cur.trim());
            cur = s;
          } else {
            cur += s;
          }
        }
        if (cur.trim()) queue.push(cur.trim());

        const finish = () => {
          if (keepAliveTimerRef.current) {
            clearInterval(keepAliveTimerRef.current);
            keepAliveTimerRef.current = null;
          }
          if (sessionId === speakSessionRef.current) {
            speakingRef.current = false;
            lastSpeechEnd.current = Date.now();
            setSpeaking(false);
            speakLevelRef.current = 0;
            if (optsRef.current.wakeWord) extendAwake();
          }
          resolve();
        };

        // Chrome bug workaround: periodic resume prevents synthesis from freezing >15s
        keepAliveTimerRef.current = setInterval(() => {
          if (sessionId !== speakSessionRef.current) return;
          try {
            if (window.speechSynthesis.paused) window.speechSynthesis.resume();
          } catch {}
        }, 4000);

        const next = () => {
          if (sessionId !== speakSessionRef.current) return finish();
          const part = queue.shift();
          if (!part) return finish();

          const u = new SpeechSynthesisUtterance(part);
          const v = resolveVoice();
          if (v) u.voice = v;
          u.rate = optsRef.current.rate ?? 1.03;
          u.pitch = optsRef.current.pitch ?? 0.96;
          u.onboundary = () => {
            if (sessionId === speakSessionRef.current) {
              speakLevelRef.current = 0.55 + Math.random() * 0.45;
            }
          };
          u.onstart = () => {
            if (sessionId === speakSessionRef.current) {
              speakLevelRef.current = 0.7;
            }
          };
          u.onend = next;
          u.onerror = () => finish();
          window.speechSynthesis.speak(u);
        };

        // Tiny yield after cancel() prevents Chrome from clipping the first word
        setTimeout(() => {
          if (sessionId === speakSessionRef.current) next();
          else resolve();
        }, 28);
      }),
    [extendAwake, resolveVoice],
  );

  const speak = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      cancelSpeech();
      const sessionId = ++speakSessionRef.current;

      speakingRef.current = true;
      spokenTextRef.current = clean;
      setSpeaking(true);
      setInterim("");

      if (optsRef.current.preferApiTts) {
        const ac = new AbortController();
        ttsAbortRef.current = ac;
        try {
          const res = await fetch("/api/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: clean }),
            signal: ac.signal,
          });
          if (res.ok && sessionId === speakSessionRef.current) {
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            await new Promise<void>((resolve) => {
              const audio = new Audio(url);
              audioElRef.current = audio;
              // Pulse visualizer smoothly during API audio playback
              const pulse = setInterval(() => {
                if (!audio.paused && sessionId === speakSessionRef.current) {
                  speakLevelRef.current = 0.35 + Math.random() * 0.55;
                }
              }, 90);
              const done = () => {
                clearInterval(pulse);
                URL.revokeObjectURL(url);
                if (audioElRef.current === audio) audioElRef.current = null;
                resolve();
              };
              audio.onended = done;
              audio.onerror = done;
              audio.play().catch(done);
            });
            if (sessionId === speakSessionRef.current) {
              speakingRef.current = false;
              lastSpeechEnd.current = Date.now();
              setSpeaking(false);
              speakLevelRef.current = 0;
              if (optsRef.current.wakeWord) extendAwake();
            }
            return;
          }
        } catch {
          if (sessionId !== speakSessionRef.current) return;
        }
      }

      await speakBrowser(clean, sessionId);
    },
    [cancelSpeech, extendAwake, speakBrowser],
  );

  useEffect(() => {
    return () => {
      micOnRef.current = false;
      clearCommitTimer();
      stopAnalyser();
      try {
        recRef.current?.abort();
      } catch {}
      cancelSpeech();
    };
  }, [cancelSpeech, clearCommitTimer, stopAnalyser]);

  return {
    supported,
    micOn,
    awake,
    speaking,
    interim,
    micError,
    voices,
    activeVoiceName,
    pushTalking,
    micLevelRef,
    speakLevelRef,
    startMic,
    stopMic,
    wake,
    speak,
    cancelSpeech,
    beginPushToTalk,
    endPushToTalk,
  };
}
