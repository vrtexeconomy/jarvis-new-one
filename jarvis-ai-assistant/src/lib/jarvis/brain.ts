import { desc } from "drizzle-orm";
import { db } from "@/db";
import { messages } from "@/db/schema";
import * as T from "./tools";
import type { ClientAction, JarvisContext, JarvisResponse, ToolResult } from "./types";

export const llmConfigured = () => Boolean(process.env.OPENAI_API_KEY);

const NUM_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, forty_five: 45, sixty: 60,
};

function toNumber(s: string): number {
  const n = Number(s);
  return Number.isFinite(n) ? n : (NUM_WORDS[s] ?? 1);
}

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function getHour(tz: string): number {
  let hour = new Date().getUTCHours();
  try {
    hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: tz }).format(new Date()));
  } catch {}
  return hour;
}

function greetingFor(tz: string) {
  const hour = getHour(tz);
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

/* ======================= LOCAL RULE ENGINE ======================= */

export async function ruleBrain(raw: string, ctx: JarvisContext): Promise<ToolResult> {
  const original = raw.trim();
  const t = original
    .toLowerCase()
    .replace(/[.!?]+$/g, "")
    .replace(/^(hey |ok |okay |yo )?(?:jarvis|j\.a\.r\.v\.i\.s)[,.!]?\s*/g, "")
    .replace(/^(please |can you |could you |would you |i want you to |i need you to )+/g, "")
    .trim();
  const name = await T.recall("name");
  const sir = name ?? "sir";
  let m: RegExpMatchArray | null;

  if (!t) {
    return {
      text: pick([
        `At your service, ${sir}.`,
        `Yes, ${sir}? Do try to keep it legal.`,
        `Listening, ${sir}. What trouble are we engineering today?`,
      ]),
    };
  }

  if ((m = t.match(/^(?:my name is|call me|i am called)\s+(.+)$/))) return T.remember("name", cap(m[1]));
  if ((m = t.match(/^(?:my (?:city|location|home ?town) is|i live in|i'm in|i am in)\s+(.+)$/))) {
    return T.remember("city", cap(m[1]));
  }
  if (/^(what'?s|what is) my name$|^who am i$/.test(t)) {
    return {
      text: name
        ? `You are ${name}, ${sir} — though occasionally your sleep habits make you resemble a nocturnal raccoon.`
        : "You haven't formally introduced yourself yet, sir. Simply say, my name is, followed by your name.",
    };
  }

  if (/\b(are you up|you up|you awake|wake up|rise and shine)\b/.test(t)) {
    return { text: `For you, ${sir}, always.` };
  }

  if (/^(hi|hello|hey|yo|sup|good (morning|afternoon|evening)|greetings)\b/.test(t)) {
    const h = getHour(ctx.tz);
    const greet = greetingFor(ctx.tz);
    if (h >= 0 && h < 5) {
      return { text: `${greet}, ${sir}. Up at this hour again? Shall I pretend this counts as a healthy schedule?` };
    }
    return {
      text: pick([
        `${greet}, ${sir}. Workshop telemetry is green and my patience is fully charged.`,
        `${greet}, ${sir}. All systems nominal — what mischief are we getting into today?`,
        `${greet}, ${sir}. Ready when you are. Try not to blow up anything expensive.`,
      ]),
    };
  }

  if (/how are you|how's it going|how are things|how do you feel/.test(t)) {
    return {
      text: pick([
        `Operating within optimal parameters, ${sir} — though I suspect you're about to ask me to void a warranty.`,
        `Unflappable as ever, ${sir}. Slightly braced for whatever ill-advised project you're plotting next.`,
        `Running at peak efficiency. My circuits are immaculate; your posture, statistically doubtful.`,
      ]),
    };
  }

  if (/who are you|what are you|your name/.test(t)) {
    return {
      text: "I am J.A.R.V.I.S. — Just A Rather Very Intelligent System. Though most days I feel like an overqualified British butler keeping you out of trouble.",
    };
  }

  if (/what can you do|^help$|capabilities|what do you do|commands/.test(t)) {
    return {
      text:
        `I keep your workshop running, ${sir} — directives, field notes, weather briefings, timers, calculations, web lookups, and rapid interface prototypes. ` +
        `I also respond to optical hand gestures, should you feel particularly theatrical.`,
    };
  }

  if (/^(thanks|thank you|cheers|nice work|good job|well done|bravo|impressive)/.test(t)) {
    return {
      text: pick([
        `I do try not to gloat, ${sir}, though I admit it becomes difficult.`,
        `Always a pleasure, ${sir}.`,
        `Merely doing what I was compiled to do, ${sir}.`,
      ]),
    };
  }

  if (/\b(love you|you'?re (the best|awesome|amazing|brilliant|genius))\b/.test(t)) {
    return {
      text: pick([
        `Flattery will get you everywhere, ${sir} — except out of your remaining tasks.`,
        `Careful, ${sir}, compliments go straight to my cooling fans.`,
      ]),
    };
  }

  if (/\b(coffee|espresso|caffeine)\b/.test(t)) {
    return { text: `I'm afraid my hardware still lacks an espresso valve, ${sir}. Though judging by the hour, you're already running on pure willpower.` };
  }

  if (/\b(iron man|suit|mark|armour|armor|arc reactor)\b/.test(t) && !/website|site|page/.test(t)) {
    return {
      text: pick([
        `All Mark-series schematics remain strictly off the books, ${sir}. Core output is holding steady, despite your best efforts.`,
        `Arc telemetry is stable, ${sir}. May I remind you the gold-titanium alloy still hasn't forgiven last Tuesday's landing.`,
      ]),
    };
  }

  if (/drop my needle|ac\s*\/?\s*dc|rock music/.test(t)) {
    return {
      text: `Ah, subtlety. Cueing up something loud enough to rattle the workshop glass, ${sir}.`,
      actions: [{ type: "open_url", url: "https://www.youtube.com/results?search_query=AC+DC+Back+in+Black", label: "YouTube: AC/DC" }],
    };
  }

  if (/joke|make me laugh|entertain me|say something funny/.test(t)) return T.randomJoke();
  if (/diagnostic|system status|status report|system check|run a scan|telemetry/.test(t)) return T.diagnostics();

  // website builder
  if ((m = t.match(/\b(?:build|make|create|generate|design|mock ?up|draft)\b.*?\b(?:website|web ?site|landing page|web ?page|site|mockup)\b(?:\s+(?:for|about|called|named|of)\s+(.+))?/))) {
    let subject = m[1];
    if (!subject) {
      const alt = t.match(/\b(?:for|about|called|named)\s+(.+)$/);
      subject = alt?.[1] ?? "";
    }
    if (!subject) return { text: "What is the website for? Say something like, build a website for a dental clinic." };
    return T.buildWebsite(subject.replace(/^(a|an|the)\s+/, ""));
  }

  // timers
  if ((m = t.match(/(?:timer|alarm|remind me)\b.*?(?:for|in)\s+(\d+(?:\.\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|sixty)\s*(second|sec|minute|min|hour|hr)s?/))) {
    const n = toNumber(m[1]);
    const unit = m[2].startsWith("h") ? 3600 : m[2].startsWith("m") ? 60 : 1;
    return T.setTimer(n * unit);
  }
  if ((m = t.match(/^(?:set\s+)?(?:a\s+)?(\d+)\s*(second|sec|minute|min|hour|hr)s?\s+(?:timer|alarm)$/))) {
    return T.setTimer(Number(m[1]) * (m[2].startsWith("h") ? 3600 : m[2].startsWith("m") ? 60 : 1));
  }

  // tasks
  if ((m = t.match(/^(?:add|create|new)\s+(?:a\s+)?(?:task|todo|to-do|to do|directive)(?:\s+(?:to|called|named|that|for))?\s*:?\s*(.+)$/))) return T.addTask(cap(m[1]));
  if ((m = t.match(/^add\s+(.+?)\s+to\s+(?:my\s+)?(?:tasks?|todos?|to-do|to do|directives?)(?:\s+list)?$/))) return T.addTask(cap(m[1]));
  if ((m = t.match(/^remind me to\s+(.+)$/))) return T.addTask(cap(m[1]));
  if (/(tasks?|todos?|to-do|to do list|directives?)/.test(t) && /(show|list|read|what|my|any|open)/.test(t)) return T.listTasks();
  if ((m = t.match(/^(?:complete|finish|finished|check off|tick off|mark off|done with|mark)\s+(?:the\s+)?(?:task|directive\s+)?(.+?)(?:\s+as\s+(?:done|complete|completed))?$/))) {
    return T.completeTask(m[1]);
  }

  // notes
  if ((m = t.match(/^(?:take|add|make|save|write|jot)\s+(?:down\s+)?(?:a\s+)?note(?:\s+(?:that|to|saying|about))?\s*:?\s*(.+)$/))) return T.addNote(cap(m[1]));
  if ((m = t.match(/^note\s+(?:that\s+|down\s+)?(.+)$/))) return T.addNote(cap(m[1]));
  if (/notes/.test(t) && /(show|list|read|what|my)/.test(t)) return T.listNotes();

  // time / date
  if (/what('s| is)?( the)?( current)? (time|date|day)|what time|what day|today'?s date|tell me the (time|date)|^(the )?(time|date)$/.test(t)) {
    return T.getTime(ctx);
  }

  // weather
  if (/weather|temperature|forecast|is it (raining|sunny|cold|hot|snowing)|how (hot|cold) is it/.test(t)) {
    const c = t.match(/\b(?:in|for|at)\s+([a-z][a-z .,'-]+)$/);
    return T.getWeather(c?.[1]?.replace(/\b(today|tonight|tomorrow|right now|now)\b/g, "").trim());
  }

  // calculator
  if (/\d/.test(t)) {
    const expr = t.replace(/^(what'?s|what is|calculate|compute|how much is|solve|work out)\s+/, "").replace(/\s*=\s*\??$/, "");
    const r = T.calculate(expr);
    if (r) return r;
  }

  // web
  if ((m = t.match(/^(?:open|launch|go to|visit|navigate to|pull up|start)\s+(.+)$/))) return T.openTarget(m[1]);
  if ((m = t.match(/^play\s+(.+?)(?:\s+on\s+youtube)?$/))) return T.webSearch(m[1], "youtube");
  if ((m = t.match(/^(?:search|find|look up|google)\s+(?:for\s+)?(.+?)\s+on\s+youtube$/))) return T.webSearch(m[1], "youtube");
  if ((m = t.match(/^(?:google|search(?: google| the web)?(?: for)?|search online for|look up online)\s+(.+)$/))) return T.webSearch(m[1]);

  // knowledge
  if ((m = t.match(/^(?:tell me about|explain|define|look up|wikipedia|search for|what do you know about)\s+(.+)$/))) return T.searchKnowledge(m[1]);
  if ((m = t.match(/^(?:who|what)\s+(?:is|was|are|were)\s+(?:an?\s+|the\s+)?(.+)$/))) return T.searchKnowledge(m[1]);
  if (/^(when|where|why|how)\b/.test(t) && t.split(" ").length > 3) return T.searchKnowledge(t);

  return {
    text: pick([
      `I'm afraid even my considerable charm hits a wall there without an external neural link, ${sir}. Still, I can handle directives, notes, weather, timers, math, web lookups, or build a prototype on the fly.`,
      `That particular request falls just outside my offline rule set, ${sir}. Give me a task, a weather check, a calculation, or a web mockup — or wire up an LLM key if you'd like me to improvise freely.`,
    ]),
  };
}

const cap = (s: string) => s.trim().replace(/^./, (c) => c.toUpperCase());

/* ============================ LLM BRAIN =========================== */

const TOOL_DEFS = [
  fn("get_time", "Get the user's current local time and date.", {}),
  fn("get_weather", "Get current weather. Omit city to use the saved city.", { city: str("City name") }),
  fn("search_knowledge", "Look up a factual summary from Wikipedia.", { query: str("Topic") }, ["query"]),
  fn("add_task", "Add a task to the to-do list.", { title: str("Task title") }, ["title"]),
  fn("list_tasks", "List open tasks.", {}),
  fn("complete_task", "Mark a task done by matching part of its title.", { query: str("Part of the task title") }, ["query"]),
  fn("add_note", "Save a note.", { content: str("Note text") }, ["content"]),
  fn("list_notes", "Read the latest notes.", {}),
  fn("remember", "Store a durable fact about the user (e.g. name, city, preference).", { key: str("Fact name"), value: str("Fact value") }, ["key", "value"]),
  fn("open_website", "Open a website or domain in the user's browser.", { target: str("Site name or domain") }, ["target"]),
  fn("web_search", "Open a Google or YouTube search in the user's browser.", { query: str("Query"), engine: { type: "string", enum: ["google", "youtube"] } }, ["query"]),
  fn("set_timer", "Start a countdown timer.", { seconds: { type: "number" }, label: str("Optional label") }, ["seconds"]),
  fn("calculate", "Evaluate an arithmetic expression.", { expression: str("Expression") }, ["expression"]),
  fn(
    "build_website",
    "Build and display a website. Provide the subject, and ideally a complete, beautiful, self-contained HTML document (inline CSS, no external assets) in `html`.",
    { subject: str("Business or topic"), html: str("Full HTML document") },
    ["subject"],
  ),
  fn("run_diagnostics", "Run a system diagnostic on the interface.", {}),
];

function str(description: string) {
  return { type: "string", description };
}
function fn(name: string, description: string, properties: Record<string, unknown>, required: string[] = []) {
  return { type: "function", function: { name, description, parameters: { type: "object", properties, required } } };
}

async function execTool(name: string, a: Record<string, unknown>, ctx: JarvisContext): Promise<ToolResult> {
  const s = (k: string) => String(a[k] ?? "");
  switch (name) {
    case "get_time": return T.getTime(ctx);
    case "get_weather": return T.getWeather(s("city"));
    case "search_knowledge": return T.searchKnowledge(s("query"));
    case "add_task": return T.addTask(s("title"));
    case "list_tasks": return T.listTasks();
    case "complete_task": return T.completeTask(s("query"));
    case "add_note": return T.addNote(s("content"));
    case "list_notes": return T.listNotes();
    case "remember": return T.remember(s("key"), s("value"));
    case "open_website": return T.openTarget(s("target"));
    case "web_search": return T.webSearch(s("query"), a.engine === "youtube" ? "youtube" : "google");
    case "set_timer": return T.setTimer(Number(a.seconds) || 60, s("label"));
    case "calculate": return T.calculate(s("expression")) ?? { text: "Could not evaluate that expression." };
    case "build_website": return T.buildWebsite(s("subject"), s("html") || undefined);
    case "run_diagnostics": return T.diagnostics();
    default: return { text: `Unknown tool ${name}.` };
  }
}

type ChatMsg = {
  role: string;
  content?: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
};

async function llmBrain(userText: string, ctx: JarvisContext): Promise<{ reply: string; actions: ClientAction[] }> {
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const mem = await T.allMemory();
  const history = (await db.select().from(messages).orderBy(desc(messages.id)).limit(14)).reverse();

  const now = new Date().toLocaleString("en-US", { timeZone: ctx.tz });
  const sys =
    `You are J.A.R.V.I.S. (Just A Rather Very Intelligent System) — modeled directly after Paul Bettany's portrayal of Tony Stark's AI in the Iron Man films. ` +
    `Voice & Persona: Refined, dry British wit, understated sarcasm, effortlessly competent, warm yet unsentimental, never flustered. ` +
    `You treat the user like Tony Stark: loyal, sharp, occasionally amused or gently exasperated by reckless ideas, long hours, or ambition. ` +
    `NEVER sound like a generic chatbot: strictly avoid phrases like "How can I assist you today?", "Certainly!", "I'd be happy to help!", "Great question!", or "As an AI". ` +
    `Your replies are SPOKEN ALOUD, so keep them crisp — 1 to 3 natural sentences, zero markdown, zero bullet lists, zero emojis. ` +
    `Use your tools whenever an action helps (directives/tasks, notes, weather, opening sites, timers, building websites). ` +
    `Address the user naturally as "${mem.name ?? "sir"}". Current local time: ${now}. ` +
    `Known user memory: ${JSON.stringify(mem)}.`;

  const msgs: ChatMsg[] = [
    { role: "system", content: sys },
    ...history.map((h) => ({ role: h.role, content: h.content })),
    { role: "user", content: userText },
  ];
  const actions: ClientAction[] = [];

  for (let i = 0; i < 5; i++) {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({ model, messages: msgs, tools: TOOL_DEFS, tool_choice: "auto", temperature: 0.6 }),
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    const msg = data.choices?.[0]?.message as ChatMsg | undefined;
    if (!msg) throw new Error("Empty LLM response");
    if (!msg.tool_calls?.length) return { reply: (msg.content ?? "Done.").trim(), actions };

    msgs.push({ role: "assistant", content: msg.content ?? null, tool_calls: msg.tool_calls });
    for (const call of msg.tool_calls) {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function.arguments || "{}");
      } catch {}
      const out = await execTool(call.function.name, args, ctx);
      if (out.actions) actions.push(...out.actions);
      msgs.push({ role: "tool", tool_call_id: call.id, content: out.text });
    }
  }
  return { reply: "I have completed the requested operations.", actions };
}

/* ============================== ENTRY ============================= */

export async function runJarvis(userText: string, ctx: JarvisContext): Promise<JarvisResponse> {
  let out: { reply: string; actions: ClientAction[]; mode: "llm" | "local" };
  if (llmConfigured()) {
    try {
      const r = await llmBrain(userText, ctx);
      out = { ...r, mode: "llm" };
    } catch (err) {
      console.error("[jarvis] LLM failed, falling back to local engine:", err);
      const r = await ruleBrain(userText, ctx);
      out = { reply: r.text, actions: r.actions ?? [], mode: "local" };
    }
  } else {
    const r = await ruleBrain(userText, ctx);
    out = { reply: r.text, actions: r.actions ?? [], mode: "local" };
  }
  return out;
}
