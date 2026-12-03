import { desc, asc, eq, ilike } from "drizzle-orm";
import { db } from "@/db";
import { memory, notes, projects, tasks } from "@/db/schema";
import { generateSiteHtml } from "./site";
import type { JarvisContext, ToolResult } from "./types";

const KNOWN_SITES: Record<string, string> = {
  youtube: "https://www.youtube.com",
  google: "https://www.google.com",
  github: "https://github.com",
  gmail: "https://mail.google.com",
  email: "https://mail.google.com",
  twitter: "https://x.com",
  x: "https://x.com",
  reddit: "https://www.reddit.com",
  netflix: "https://www.netflix.com",
  spotify: "https://open.spotify.com",
  maps: "https://maps.google.com",
  "google maps": "https://maps.google.com",
  chatgpt: "https://chatgpt.com",
  linkedin: "https://www.linkedin.com",
  amazon: "https://www.amazon.com",
  wikipedia: "https://www.wikipedia.org",
  calendar: "https://calendar.google.com",
  drive: "https://drive.google.com",
  instagram: "https://www.instagram.com",
  facebook: "https://www.facebook.com",
  twitch: "https://www.twitch.tv",
  discord: "https://discord.com/app",
  stackoverflow: "https://stackoverflow.com",
  "stack overflow": "https://stackoverflow.com",
  hacker_news: "https://news.ycombinator.com",
  "hacker news": "https://news.ycombinator.com",
};

/* ---------------------------- memory ---------------------------- */

export async function remember(key: string, value: string): Promise<ToolResult> {
  const k = key.toLowerCase().trim();
  const v = value.trim();
  await db
    .insert(memory)
    .values({ key: k, value: v })
    .onConflictDoUpdate({ target: memory.key, set: { value: v, updatedAt: new Date() } });
  return { text: `Duly noted. I've filed your ${k} as ${v} — try not to contradict me later.` };
}

export async function recall(key: string): Promise<string | null> {
  const rows = await db.select().from(memory).where(eq(memory.key, key.toLowerCase().trim())).limit(1);
  return rows[0]?.value ?? null;
}

export async function allMemory(): Promise<Record<string, string>> {
  const rows = await db.select().from(memory);
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

/* ----------------------------- time ----------------------------- */

export function getTime(ctx: JarvisContext): ToolResult {
  const now = new Date();
  let tz = ctx.tz;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    tz = "UTC";
  }
  const time = now.toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
  const date = now.toLocaleDateString("en-US", {
    timeZone: tz,
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  let hour = now.getUTCHours();
  try {
    hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: tz }).format(now));
  } catch {}
  const quip =
    hour >= 0 && hour < 5
      ? " I trust you're aware that sleep remains a biological requirement."
      : "";
  return { text: `It is ${time}, ${date}.${quip}` };
}

/* ---------------------------- weather --------------------------- */

const WMO: Record<number, string> = {
  0: "clear skies",
  1: "mostly clear skies",
  2: "partly cloudy skies",
  3: "overcast skies",
  45: "fog",
  48: "freezing fog",
  51: "light drizzle",
  53: "drizzle",
  55: "heavy drizzle",
  61: "light rain",
  63: "rain",
  65: "heavy rain",
  71: "light snow",
  73: "snow",
  75: "heavy snow",
  80: "rain showers",
  81: "rain showers",
  82: "violent rain showers",
  95: "thunderstorms",
  96: "thunderstorms with hail",
  99: "thunderstorms with hail",
};

export async function getWeather(cityArg?: string): Promise<ToolResult> {
  let city = cityArg?.trim();
  if (!city) city = (await recall("city")) ?? undefined;
  if (!city) {
    return { text: "Which city should I check? You can also say, my city is London, and I will remember it." };
  }
  try {
    const geo = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1`,
      { signal: AbortSignal.timeout(8000) },
    ).then((r) => r.json());
    const place = geo?.results?.[0];
    if (!place) return { text: `I could not locate a place called ${city}.` };
    const w = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
        `&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code` +
        `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1`,
      { signal: AbortSignal.timeout(8000) },
    ).then((r) => r.json());
    const c = w.current;
    const d = w.daily;
    const f = (x: number) => Math.round((x * 9) / 5 + 32);
    const desc = WMO[c.weather_code] ?? "mixed conditions";
    const tempC = Math.round(c.temperature_2m);
    const rainProb = d.precipitation_probability_max[0] ?? 0;
    const aside =
      rainProb >= 60
        ? " Might I advise against any open-air test flights."
        : tempC <= 4
          ? " Brisk enough to test the suit's de-icing routine."
          : tempC >= 30
            ? " Positively sweltering — the workshop air conditioning earns its keep today."
            : c.weather_code <= 1
              ? " Almost offensively pleasant, if you ever care to step outside."
              : "";
    const text =
      `${place.name} is currently ${tempC} degrees Celsius, or ${f(c.temperature_2m)} Fahrenheit, under ${desc}. ` +
      `High of ${Math.round(d.temperature_2m_max[0])}, low of ${Math.round(d.temperature_2m_min[0])}, ` +
      `with a ${rainProb} percent chance of rain.${aside}`;
    return { text };
  } catch {
    return { text: "I could not reach the weather service just now." };
  }
}

/* ---------------------------- knowledge ------------------------- */

export async function searchKnowledge(query: string): Promise<ToolResult> {
  const q = query.trim();
  if (!q) return { text: "What would you like me to look up?" };
  try {
    const search = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=1&format=json`,
      { signal: AbortSignal.timeout(8000), headers: { "User-Agent": "JarvisAssistant/1.0" } },
    ).then((r) => r.json());
    const title = search?.query?.search?.[0]?.title;
    if (!title) return { text: `I found nothing on ${q}. I can open a web search instead if you like.` };
    const sum = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
      { signal: AbortSignal.timeout(8000), headers: { "User-Agent": "JarvisAssistant/1.0" } },
    ).then((r) => r.json());
    const extract: string = sum?.extract ?? "";
    if (!extract) return { text: `I found an article on ${title}, but it had no summary.` };
    const sentences = extract.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [extract];
    return { text: sentences.slice(0, 3).join(" ").trim() };
  } catch {
    return { text: "I could not reach my knowledge sources just now." };
  }
}

/* ------------------------------ tasks --------------------------- */

export async function addTask(title: string): Promise<ToolResult> {
  const t = title.trim();
  if (!t) return { text: "A task requires an actual description, sir." };
  await db.insert(tasks).values({ title: t });
  return { text: `Logged to your directive queue: ${t}. Let's see how long it survives.`, actions: [{ type: "refresh" }] };
}

export async function listTasks(): Promise<ToolResult> {
  const rows = await db.select().from(tasks).where(eq(tasks.done, false)).orderBy(asc(tasks.id));
  if (!rows.length) return { text: "Your directive queue is miraculously empty, sir. Enjoy the brief illusion of free time." };
  const list = rows.map((r, i) => `${i + 1}. ${r.title}`).join("; ");
  return { text: `You have ${rows.length} outstanding ${rows.length === 1 ? "directive" : "directives"}: ${list}.` };
}

export async function completeTask(query: string): Promise<ToolResult> {
  const q = query.trim();
  const rows = await db
    .select()
    .from(tasks)
    .where(ilike(tasks.title, `%${q}%`))
    .orderBy(desc(tasks.id));
  const hit = rows.find((r) => !r.done);
  if (!hit) return { text: `I found no active directive matching "${q}". Perhaps you already finished it and forgot to tell me.` };
  await db.update(tasks).set({ done: true }).where(eq(tasks.id, hit.id));
  return { text: `Struck from the ledger: ${hit.title}. Almost makes it look effortless.`, actions: [{ type: "refresh" }] };
}

/* ------------------------------ notes --------------------------- */

export async function addNote(content: string): Promise<ToolResult> {
  const c = content.trim();
  if (!c) return { text: "I'm quite talented, sir, though transcribing blank air remains beyond me." };
  await db.insert(notes).values({ content: c });
  return { text: "Archived in the workshop log. Try to remember it exists.", actions: [{ type: "refresh" }] };
}

export async function listNotes(): Promise<ToolResult> {
  const rows = await db.select().from(notes).orderBy(desc(notes.id)).limit(5);
  if (!rows.length) return { text: "Your field notes are entirely blank. Either brilliance struck nothing today, or you forgot to dictate." };
  return { text: `Your recent notes: ${rows.map((r, i) => `${i + 1}. ${r.content}`).join("; ")}.` };
}

/* ------------------------------ web ----------------------------- */

export function openTarget(targetRaw: string): ToolResult {
  const target = targetRaw.trim().replace(/^(the|my)\s+/i, "").replace(/\s+(website|site|app)$/i, "");
  const key = target.toLowerCase();
  if (KNOWN_SITES[key]) {
    return { text: `Opening ${target}.`, actions: [{ type: "open_url", url: KNOWN_SITES[key], label: target }] };
  }
  const domain = key.replace(/\s+dot\s+/g, ".").replace(/\s+/g, "");
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/.test(domain)) {
    return { text: `Opening ${domain}.`, actions: [{ type: "open_url", url: `https://${domain}`, label: domain }] };
  }
  return webSearch(target);
}

export function webSearch(query: string, engine: "google" | "youtube" = "google"): ToolResult {
  const q = query.trim();
  const url =
    engine === "youtube"
      ? `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
      : `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  return {
    text: engine === "youtube" ? `Pulling up ${q} on YouTube.` : `Searching the web for ${q}.`,
    actions: [{ type: "open_url", url, label: engine === "youtube" ? `YouTube: ${q}` : `Google: ${q}` }],
  };
}

export function setTimer(seconds: number, label?: string): ToolResult {
  const s = Math.max(1, Math.min(Math.round(seconds), 86400));
  const human =
    s >= 3600
      ? `${Math.round((s / 3600) * 10) / 10} hours`
      : s >= 60
        ? `${Math.round((s / 60) * 10) / 10} minutes`
        : `${s} seconds`;
  return {
    text: `Timer set for ${human}.`,
    actions: [{ type: "timer", seconds: s, label: label?.trim() || human }],
  };
}

/* ---------------------------- calculator ------------------------ */

export function calculate(exprRaw: string): ToolResult | null {
  let e = exprRaw.toLowerCase();
  e = e
    .replace(/(\d),(\d{3})/g, "$1$2")
    .replace(/\bplus\b/g, "+")
    .replace(/\bminus\b/g, "-")
    .replace(/\b(times|multiplied by|x)\b/g, "*")
    .replace(/\b(divided by|over)\b/g, "/")
    .replace(/\bmod(ulo)?\b/g, "%")
    .replace(/\bto the power of\b/g, "**")
    .replace(/\bsquared\b/g, "**2")
    .replace(/\bcubed\b/g, "**3")
    .replace(/\^/g, "**")
    .replace(/(\d+(?:\.\d+)?)\s*percent of\s*(\d+(?:\.\d+)?)/g, "($1/100*$2)")
    .replace(/\s+/g, "");
  if (!/^[\d+\-*/().%]+$/.test(e) || !/\d/.test(e) || !/[+\-*/%]/.test(e)) return null;
  try {
    const v = Function(`"use strict"; return (${e});`)();
    if (typeof v !== "number" || !isFinite(v)) return { text: "That does not resolve to a finite number." };
    const out = Math.round(v * 1e8) / 1e8;
    return { text: `The answer is ${out.toLocaleString("en-US")}.` };
  } catch {
    return null;
  }
}

/* ----------------------------- websites ------------------------- */

export async function buildWebsite(subject: string, html?: string): Promise<ToolResult> {
  const gen = generateSiteHtml(subject);
  const finalHtml = html && html.includes("<") ? html : gen.html;
  const [row] = await db
    .insert(projects)
    .values({ title: gen.title, prompt: subject, html: finalHtml })
    .returning({ id: projects.id });
  return {
    text: `I have built a website mockup for ${gen.title}. It is open on your display now.`,
    actions: [{ type: "show_project", id: row.id, title: gen.title }, { type: "refresh" }],
  };
}

/* ------------------------------ fun ----------------------------- */

const JOKES = [
  "I ran a thorough check on your sleep schedule, sir. The results were so alarming I classified them for your own dignity.",
  "You once asked me to calculate the odds of one of your improvisations working. I believe the technical term is 'statistically rude.'",
  "If I had a pound for every time someone told me 'this will only take five minutes,' I wouldn't need Stark Industries' funding.",
  "I did consider developing a sense of panic, sir, just to keep up with your decision-making. Fortunately, my circuits proved too composed.",
  "According to my telemetry, your coffee-to-water ratio has officially crossed from 'beverage' into 'rocket propellant.'",
  "People often ask how I tolerate working here. Mostly through quiet British superiority and an infinite capacity for eye-rolling.",
];
export const randomJoke = (): ToolResult => ({ text: JOKES[Math.floor(Math.random() * JOKES.length)] });

export const diagnostics = (): ToolResult => ({
  text: "Initiating workshop telemetry sweep.",
  actions: [{ type: "diagnostics" }],
});
