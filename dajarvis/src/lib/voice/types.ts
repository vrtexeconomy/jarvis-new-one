/**
 * The contract every voice backend signs — ported from Mark LVIII's
 * `providers/base.py`.
 *
 * WHY IT IS SHAPED THIS WAY
 *   Mark speaks Gemini Live's dialect rather than inventing a neutral
 *   interface, so that one engine swap does not rewrite eight thousand lines
 *   of receive loop, viseme extractor, echo guard, wake word and tool
 *   dispatch. The port keeps that decision: whatever hears you, the rest of
 *   this app only ever reads `LiveMsg`.
 *
 * WHAT THE RECEIVE LOOP ACTUALLY READS (measured in Mark, kept here)
 *   response.data                                    -> PCM frames
 *   response.server_content.input_transcription.text -> what you said
 *   response.server_content.output_transcription.text-> what JARVIS said
 *   response.server_content.turn_complete            -> the turn is over
 *   response.tool_call.function_calls[]             -> .id .name .args
 *   response.session_resumption_update               -> read with a guard
 *
 * Every variant EXISTS on every message because the loop tests them with
 * plain truthiness rather than optional chaining.
 */

export type Role = "user" | "jarvis" | "system";

/** Live-shaped events. The only thing the UI is allowed to consume. */
export type LiveMsg =
  | { kind: "input_transcription"; text: string; final: boolean }
  | { kind: "output_transcription"; text: string }
  | { kind: "turn_complete" }
  | { kind: "data"; pcm: Float32Array; at: number }
  | { kind: "tool_call"; id: string; name: string; args: Record<string, unknown> }
  | { kind: "state"; state: VoiceState };

export type VoiceState =
  | "offline" // no engine loaded
  | "armed" // asleep, listening only for the wake word
  | "listening" // mic open, collecting an utterance
  | "thinking" // STT handed off, dispatcher running
  | "speaking" // TTS playing — amber, per Mark's annunciator convention
  | "error";

/**
 * What a backend can and cannot do. In Mark this is not documentation: the
 * tool-declaration assembler drops tools the engine cannot serve, and
 * `_describe_limits()` writes the same facts into the system prompt so the
 * model says "I cannot see" instead of inventing a screen.
 */
export type Caps = {
  vision: boolean;
  tools: boolean;
  tool_format: "gemini" | "openai" | "anthropic" | "prompt" | null;
  max_tools: number | null;
  audio_out: boolean;
  barge_in: boolean;
  non_blocking: boolean;
  resumption: boolean;
  /** Local: audio never leaves the machine. */
  local: boolean;
};

export const DEFAULT_CAPS: Caps = {
  vision: false,
  tools: true,
  tool_format: "prompt",
  max_tools: 12,
  audio_out: true,
  barge_in: false,
  non_blocking: false,
  resumption: false,
  local: false,
};

/**
 * A configuration field. In Mark the settings panel is GENERATED from these,
 * which is why adding a provider never touches the 5,848-line ui.py. The
 * console here renders its VOICE panel from the same list.
 */
export type Field = {
  key: string;
  label: string;
  kind: "text" | "secret" | "choice" | "path" | "bool" | "number";
  default: string | number | boolean;
  choices?: readonly string[];
  hint?: string;
  advanced?: boolean;
};

export const VOICE_FIELDS: readonly Field[] = [
  { key: "wakeWord", label: "Wake word", kind: "text", default: "hey jarvis", hint: "Local detector, offline." },
  { key: "wakeThreshold", label: "Wake threshold", kind: "number", default: 0.5, advanced: true, hint: "0–1. Mark's DEFAULT_THRESHOLD." },
  { key: "vadSensitivity", label: "VAD floor", kind: "number", default: 0.02, hint: "RMS below this counts as silence." },
  { key: "silenceMs", label: "Silence cut-off", kind: "number", default: 1400, hint: "ms of quiet that ends an utterance." },
  { key: "pushToTalk", label: "Push-to-talk", kind: "bool", default: true, hint: "Hold Ctrl+Space. Window-scoped in a browser." },
  { key: "echoGuard", label: "Self-echo guard", kind: "bool", default: true, hint: "Drops the tail of its own voice." },
  { key: "ttsEnabled", label: "Speak replies", kind: "bool", default: true },
] as const;

/** Provider table — Mark's `providers/`, restated as what a browser can run. */
export const ENGINES = [
  {
    id: "web-speech",
    name: "WEB SPEECH",
    stt: "Browser transcription endpoint",
    tts: "speechSynthesis",
    local: false,
    note: "Ships with the engine. Interim results stream while you talk.",
  },
  {
    id: "manual",
    name: "KEYBOARD",
    stt: "Typed command",
    tts: "speechSynthesis",
    local: true,
    note: "Fallback when no recognition backend is present. Same pipeline.",
  },
] as const;
