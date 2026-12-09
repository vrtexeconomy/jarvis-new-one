import { useEffect, useState } from "react";

// This web page is only a PREVIEW picture of the real Python app in the jarvis/ folder.

const files = [
  ["setup.py", "Installs the libraries (Run this first)"],
  ["main.py", "Opens the Jarvis window (Run this second)"],
  ["ui.py", "Window layout & design (CustomTkinter)"],
  ["hud.py", "The animated orb"],
  ["sysinfo.py", "Live CPU / memory / network stats"],
  ["brain.py", "Gemini API code + built-in character"],
  ["settings.py", "Loads / saves settings.json"],
  ["requirements.txt", "customtkinter, google-genai, psutil"],
  ["run_jarvis.bat / .command", "Double-click launchers"],
];

const log = [
  { who: "YOU", color: "text-slate-400", text: "Jarvis, I'm going to test the suit on the roof. Without telling Pepper." },
  {
    who: "JARVIS",
    color: "text-emerald-400",
    text: "As you wish, sir. I shall prepare the flight systems, and keep the apology draft ready.",
  },
];

function Bar({ label, value, text }: { label: string; value: number; text: string }) {
  return (
    <div className="mt-3">
      <div className="flex justify-between text-[10px] tracking-[0.3em]">
        <span className="text-slate-400">{label}</span>
        <span className="text-sm font-bold text-sky-400">{text}</span>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-[#12263A]">
        <div className="h-full rounded-full bg-sky-400" style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

function Orb() {
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[380px]">
      <div className="absolute inset-0 animate-[spin_40s_linear_infinite] rounded-[46%_54%_52%_48%/50%_46%_54%_50%] border border-sky-700/60" />
      <div className="absolute inset-[6%] animate-[spin_30s_linear_infinite_reverse] rounded-[52%_48%_46%_54%/46%_52%_48%_54%] border border-sky-800/60" />
      <div className="absolute inset-[13%] rounded-full border border-sky-800" />
      <div
        className="absolute inset-[17%] rounded-full border-[6px] border-dashed border-sky-700/70"
        style={{ borderStyle: "dashed" }}
      />
      <div className="absolute inset-[24%] rounded-full border border-sky-700" />
      <div className="absolute inset-[13%] animate-[spin_6s_linear_infinite] rounded-full border-2 border-transparent border-t-amber-400" />
      <div className="absolute inset-[24%] animate-[spin_4s_linear_infinite_reverse] rounded-full border-[3px] border-transparent border-b-cyan-100" />
      <div className="absolute inset-[26%] rounded-full bg-[radial-gradient(circle,#7fd0ea_0%,#2a6482_45%,#050B14_72%)] opacity-90" />
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="text-xl font-bold tracking-[0.15em] text-white sm:text-2xl">J . A . R . V . I . S</div>
        <div className="mt-2 text-[10px] tracking-[0.5em] text-sky-400">O N L I N E</div>
      </div>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState<"steps" | "files">("steps");
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="min-h-screen bg-[#050B14] font-mono text-slate-200">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-[#10283D] px-6 py-4">
        <div className="flex items-center gap-3 text-[11px] tracking-[0.35em] text-slate-400">
          <span className="text-sky-400">◆</span> STARK INDUSTRIES <span className="text-slate-600">v1.0.5</span>
        </div>
        <div className="hidden text-center md:block">
          <div className="text-lg font-bold tracking-[0.3em] text-white">J . A . R . V . I . S</div>
          <div className="text-[9px] text-slate-400">Just A Rather Very Intelligent System</div>
        </div>
        <div className="text-right">
          <div className="text-xl font-bold text-sky-400">{now.toLocaleTimeString("en-GB")}</div>
          <div className="text-[9px] uppercase text-slate-500">
            {now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "2-digit", year: "numeric" })}
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-6 p-6 lg:grid-cols-[1fr_380px]">
        {/* Left: orb + input */}
        <section className="flex flex-col justify-between gap-6">
          <Orb />
          <div className="flex items-center gap-3">
            <div className="flex h-14 flex-1 items-center justify-between rounded-full border border-[#143049] bg-[#08131F] pl-6 pr-2 text-sm text-slate-500">
              Ask Jarvis anything…
              <span className="flex h-10 w-10 items-center justify-center rounded-full border border-sky-400 bg-[#0F2C45] text-sky-400">
                ▶
              </span>
            </div>
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[#143049] bg-[#08131F] text-[9px] font-bold text-slate-400">
              CLEAR
            </div>
          </div>
        </section>

        {/* Right: panels */}
        <section className="space-y-4">
          <div className="rounded-[20px] border border-[#143049] bg-[#08131F] p-5">
            <div className="text-[10px] tracking-[0.35em] text-slate-400">S Y S T E M</div>
            <Bar label="C P U" value={21} text="21%" />
            <Bar label="M E M" value={74} text="74%" />
            <Bar label="N E T" value={4} text="78 KB/s" />
            <div className="mt-5 grid grid-cols-3 gap-2 text-center">
              {[
                ["UPTIME", "12:13"],
                ["PROCESSES", "537"],
                ["OS", "macOS"],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg border border-[#143049] bg-[#0A1A2A] py-2">
                  <div className="text-[8px] tracking-[0.25em] text-slate-500">{k}</div>
                  <div className="text-sm font-bold">{v}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-[20px] border border-[#143049] bg-[#08131F] p-5">
            <div className="flex items-center justify-between text-[10px] tracking-[0.35em] text-slate-400">
              A C T I V I T Y <span className="text-emerald-400">●</span>
            </div>
            <div className="mt-3 space-y-4 font-sans text-[13px]">
              <div>
                <div className="font-mono text-[10px] tracking-[0.3em] text-emerald-400">J A R V I S</div>
                Good day, sir. J.A.R.V.I.S. online and at your service. How may I assist?
              </div>
              {log.map((m, i) => (
                <div key={i}>
                  <div className={`font-mono text-[10px] tracking-[0.3em] ${m.color}`}>{m.who}</div>
                  {m.text}
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* How to run */}
      <section className="mx-auto max-w-6xl px-6 pb-10">
        <div className="rounded-[20px] border border-[#143049] bg-[#08131F] p-5">
          <div className="mb-4 flex gap-2">
            {(["steps", "files"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded-full border px-4 py-1.5 text-[10px] font-bold tracking-[0.25em] ${
                  tab === t
                    ? "border-sky-400 bg-sky-400 text-[#050B14]"
                    : "border-[#143049] text-slate-400 hover:text-sky-300"
                }`}
              >
                {t === "steps" ? "HOW TO RUN" : "FILES"}
              </button>
            ))}
          </div>
          {tab === "steps" ? (
            <ol className="space-y-3 text-sm">
              {[
                "Open VS Code → File → Open Folder → pick the jarvis folder.",
                "Click setup.py and press Run ▶. Wait for “Setup complete, now run main.py”.",
                "Click main.py and press Run ▶. The Jarvis window opens.",
                "Paste your Gemini API key in Settings (opens automatically) and press Save.",
                "Next time: double-click run_jarvis.bat (Windows) or run_jarvis.command (Mac).",
              ].map((s, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-sky-400 text-xs text-sky-300">
                    {i + 1}
                  </span>
                  <span className="font-sans text-slate-300">{s}</span>
                </li>
              ))}
            </ol>
          ) : (
            <ul className="grid gap-2 text-sm sm:grid-cols-2">
              {files.map(([name, desc]) => (
                <li key={name} className="border-b border-[#10283D] pb-2">
                  <div className="text-sky-300">{name}</div>
                  <div className="font-sans text-xs text-slate-400">{desc}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="mt-4 text-center text-xs text-slate-500">
          This page is only a picture. The real app is a Python desktop window in the jarvis/ folder.
        </p>
      </section>
    </div>
  );
}
