import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  real,
  boolean,
  jsonb,
} from "drizzle-orm/pg-core";

/**
 * A single voice session — one "wake → listen → answer" lifecycle.
 * Ported from Mark LVIII's session concept: the engine holds the history,
 * the UI only ever reads it.
 */
export const voiceSessions = pgTable("voice_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  engine: text("engine").notNull().default("web-speech"),
  wakeWord: text("wake_word").notNull().default("hey jarvis"),
  language: text("language").notNull().default(""),
  deviceLabel: text("device_label").notNull().default("default"),
  startedAt: timestamp("started_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
});

/**
 * One line of the transcript feed.
 *
 * `role` mirrors Mark's input/output transcription split:
 *   user     -> server_content.input_transcription
 *   jarvis   -> server_content.output_transcription
 *   system   -> the log() channel (model loading, wake-word state, faults)
 */
export const transcripts = pgTable("transcripts", {
  id: uuid("id").defaultRandom().primaryKey(),
  sessionId: uuid("session_id").references(() => voiceSessions.id, {
    onDelete: "set null",
  }),
  role: text("role").notNull().default("user"),
  text: text("text").notNull(),
  /** The tool / intent the dispatcher reached for, if any. */
  intent: text("intent"),
  /** Confidence of the STT backend, 0..1 — null when the engine gives none. */
  confidence: real("confidence"),
  /** BCP-47 code Whisper/Web Speech heard, e.g. "en-US". */
  language: text("language"),
  /** Utterance length in milliseconds — feeds the level meters. */
  durationMs: integer("duration_ms").default(0),
  /** Engine extras: matched tool args, latency, wake score. */
  meta: jsonb("meta").default({}),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Push-to-talk / wake-word tuning, persisted so a reload keeps your setup. */
export const voiceSettings = pgTable("voice_settings", {
  id: text("id").primaryKey().default("default"),
  wakeWord: text("wake_word").notNull().default("hey jarvis"),
  wakeThreshold: real("wake_threshold").notNull().default(0.5),
  vadSensitivity: real("vad_sensitivity").notNull().default(0.02),
  silenceMs: integer("silence_ms").notNull().default(1400),
  pushToTalk: boolean("push_to_talk").notNull().default(true),
  echoGuard: boolean("echo_guard").notNull().default(true),
  ttsEnabled: boolean("tts_enabled").notNull().default(true),
  voiceURI: text("voice_uri").default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
