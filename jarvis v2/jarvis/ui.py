"""
ui.py - ALL the window and design code.

Layout (like a Stark Industries HUD):

  +---------------------------------------------------------------+
  |  STARK INDUSTRIES        J.A.R.V.I.S.            clock  [] [gear]|  header
  +--------------------------------------+------------------------+
  |                                      |  SYSTEM (cpu, mem...)  |
  |        animated orb (hud.py)         +------------------------+
  |                                      |  ACTIVITY (the chat)   |
  |  [ Ask Jarvis anything...  > ] (clear)|                        |
  +--------------------------------------+------------------------+
  |  AI CORE ACTIVE ...                         [F11] FULLSCREEN  |  footer
  +---------------------------------------------------------------+

The AI call runs in a background thread. The thread never touches the
window directly; it drops messages into a queue, and the window checks that
queue every few milliseconds. This keeps the window smooth and avoids
crashes.
"""

import queue
import re
import sys
import threading
import time

import customtkinter as ctk

import brain
import settings as store
from hud import OrbCanvas
from sysinfo import SystemStats

# ---------------------------------------------------------------------------
# Look and feel
# ---------------------------------------------------------------------------
BG = "#050B14"             # window background
PANEL = "#08131F"          # cards / panels
PANEL_BORDER = "#143049"
TILE = "#0A1A2A"
LINE = "#10283D"           # thin divider lines
CYAN = "#38C8FF"           # main accent
CYAN_DARK = "#0F2C45"
TEXT = "#D5E3F0"
MUTED = "#6F8AA3"
DIM = "#3F5D77"
GREEN = "#3DDC97"
AMBER = "#E0A458"
ERROR_TEXT = "#FFB4A8"
BAR_BG = "#12263A"

# Pick fonts that exist on the current system
if sys.platform == "darwin":
    FONT_MONO, FONT_BODY = "Menlo", "Helvetica Neue"
elif sys.platform.startswith("win"):
    FONT_MONO, FONT_BODY = "Consolas", "Segoe UI"
else:
    FONT_MONO, FONT_BODY = "DejaVu Sans Mono", "DejaVu Sans"

# Splits text into words (keeping spaces) so we can show them one by one
WORD_RE = re.compile(r"\s*\S+\s*|\s+")

GREETING = "Good day, sir. J.A.R.V.I.S. online and at your service. How may I assist?"

RIGHT_WIDTH = 440          # width of the right-hand column
WRAP = 340                 # wrap width of text inside the activity panel


def spaced(text):
    """'AI CORE' -> 'A I   C O R E' (the wide letter-spacing HUD look)."""
    return "   ".join(" ".join(word) for word in text.split())


# ===========================================================================
# Settings window
# ===========================================================================
class SettingsWindow(ctk.CTkToplevel):
    def __init__(self, parent, current, on_save, message=None):
        super().__init__(parent)
        self.on_save = on_save
        self.title("Jarvis - Settings")
        self.geometry("560x420")
        self.minsize(480, 380)
        self.configure(fg_color=BG)
        self.transient(parent)  # stay on top of the main window

        ctk.CTkLabel(self, text=spaced("SETTINGS"), font=(FONT_MONO, 16, "bold"),
                     text_color=CYAN).pack(anchor="w", padx=24, pady=(22, 4))

        if message:  # friendly first-run message
            ctk.CTkLabel(self, text=message, text_color=AMBER, justify="left",
                         wraplength=500, font=(FONT_BODY, 13)).pack(anchor="w", padx=24, pady=(0, 8))

        # --- 1. API key ---
        self._heading("Gemini API key")
        self.key_entry = ctk.CTkEntry(self, show="•", height=38, fg_color=PANEL,
                                      border_color=PANEL_BORDER, text_color=TEXT,
                                      placeholder_text="Paste your API key here")
        self.key_entry.pack(fill="x", padx=24)
        self.key_entry.insert(0, current.get("api_key", ""))
        self.show_var = ctk.BooleanVar(value=False)
        ctk.CTkCheckBox(self, text="Show key", variable=self.show_var, command=self._toggle_key,
                        text_color=MUTED, fg_color=CYAN, hover_color="#1E90FF",
                        border_color=DIM, checkmark_color=BG
                        ).pack(anchor="w", padx=24, pady=(8, 0))
        ctk.CTkLabel(self, text="Get a free key at aistudio.google.com/apikey",
                     text_color=MUTED, font=(FONT_BODY, 12)).pack(anchor="w", padx=24, pady=(2, 0))

        # --- 2. Model --- (Jarvis's character is built into brain.py)
        self._heading("Model name")
        self.model_entry = ctk.CTkEntry(self, height=38, fg_color=PANEL,
                                        border_color=PANEL_BORDER, text_color=TEXT)
        self.model_entry.pack(fill="x", padx=24)
        self.model_entry.insert(0, current.get("model", store.DEFAULT_MODEL))

        # --- Buttons ---
        row = ctk.CTkFrame(self, fg_color="transparent")
        row.pack(fill="x", padx=24, pady=24)
        ctk.CTkButton(row, text="Save", width=110, height=36, corner_radius=18,
                      fg_color=CYAN, hover_color="#1E90FF", text_color=BG,
                      font=(FONT_BODY, 14, "bold"), command=self._save).pack(side="right")
        self.status = ctk.CTkLabel(row, text="", text_color=CYAN)
        self.status.pack(side="right", padx=12)

        # Make sure the window actually appears in front (matters on Windows)
        self.lift()
        self.after(150, self.focus_force)

    def _heading(self, text):
        ctk.CTkLabel(self, text=spaced(text.upper()), font=(FONT_MONO, 11, "bold"),
                     text_color=MUTED).pack(anchor="w", padx=24, pady=(16, 6))

    def _toggle_key(self):
        self.key_entry.configure(show="" if self.show_var.get() else "•")

    def _save(self):
        new = {
            "api_key": self.key_entry.get().strip(),
            "model": self.model_entry.get().strip() or store.DEFAULT_MODEL,
        }
        try:
            store.save_settings(new)
        except OSError as e:
            self.status.configure(text=f"Could not save: {e}", text_color=ERROR_TEXT)
            return
        self.on_save(new)
        self.status.configure(text="Saved ✓", text_color=CYAN)
        self.after(600, self.destroy)


# ===========================================================================
# Main window
# ===========================================================================
class JarvisApp(ctk.CTk):
    def __init__(self):
        ctk.set_appearance_mode("dark")
        ctk.set_default_color_theme("blue")
        super().__init__()

        self.title("J.A.R.V.I.S.")
        # Open at a comfortable size, but never bigger than the screen
        w = min(1280, self.winfo_screenwidth() - 80)
        h = min(800, self.winfo_screenheight() - 120)
        self.geometry(f"{w}x{h}")
        self.minsize(1000, 620)
        self.configure(fg_color=BG)

        self.settings = store.load_settings()   # creates settings.json on first run
        self.history = []                       # the conversation memory (in RAM only)
        self.events = queue.Queue()             # messages from the background thread
        self.busy = False                       # True while Jarvis is replying
        self.gen_id = 0                         # lets us ignore replies after "Clear chat"
        self.rows = []                          # chat message widgets (row, text label)
        self.settings_win = None
        self.reply_label = None                 # label being streamed into
        self.reply_text = ""
        self.fullscreen = False
        self.stats = SystemStats()

        # Window layout: header / body / footer
        self.grid_columnconfigure(0, weight=1)
        self.grid_rowconfigure(2, weight=1)
        self._build_header()
        self._build_body()
        self._build_footer()

        # Keyboard shortcuts
        self.bind("<F11>", self.toggle_fullscreen)
        self.bind("<Escape>", self.exit_fullscreen)

        # Start the background loops
        self.after(40, self._poll_events)       # listens to the AI thread
        self._tick_clock()
        self._update_stats()

        self._add_message("jarvis", GREETING)
        self._refresh_footer()

        # First run: no key yet -> open settings with a friendly message
        if not store.has_api_key(self.settings):
            self.after(500, lambda: self.open_settings(
                "Welcome, sir! Before we begin, I'll need a Gemini API key. "
                "Paste it below and press Save. It stays on this computer only."))

    # ------------------------------------------------------------------
    # Header (top bar)
    # ------------------------------------------------------------------
    def _build_header(self):
        header = ctk.CTkFrame(self, fg_color=BG, corner_radius=0, height=68)
        header.grid(row=0, column=0, sticky="ew")
        header.pack_propagate(False)

        # Left: brand
        left = ctk.CTkFrame(header, fg_color="transparent")
        left.pack(side="left", padx=(28, 0))
        ctk.CTkLabel(left, text="◆", font=(FONT_BODY, 14), text_color=CYAN).pack(side="left")
        ctk.CTkLabel(left, text=spaced("STARK INDUSTRIES"), font=(FONT_MONO, 11),
                     text_color=MUTED).pack(side="left", padx=(12, 12))
        ctk.CTkLabel(left, text="v1.0.5", font=(FONT_MONO, 10),
                     text_color=DIM).pack(side="left")

        # Right: buttons, clock
        right = ctk.CTkFrame(header, fg_color="transparent")
        right.pack(side="right", padx=(0, 24))
        self.gear_btn = self._round_button(right, "⚙", self.open_settings, 18)
        self.gear_btn.pack(side="right", padx=(8, 0))
        self.full_btn = self._round_button(right, "⛶", self.toggle_fullscreen, 16)
        self.full_btn.pack(side="right", padx=(8, 0))

        clock = ctk.CTkFrame(right, fg_color="transparent")
        clock.pack(side="right", padx=(0, 12))
        self.clock_lbl = ctk.CTkLabel(clock, text="00:00:00", font=(FONT_MONO, 20, "bold"),
                                      text_color=CYAN)
        self.clock_lbl.pack(anchor="e")
        self.date_lbl = ctk.CTkLabel(clock, text="", font=(FONT_MONO, 9), text_color=DIM)
        self.date_lbl.pack(anchor="e")

        # Centre: title (placed in the exact middle of the bar)
        centre = ctk.CTkFrame(header, fg_color="transparent")
        centre.place(relx=0.5, rely=0.5, anchor="center")
        ctk.CTkLabel(centre, text="J . A . R . V . I . S", font=(FONT_MONO, 19, "bold"),
                     text_color="#F2FBFF").pack()
        ctk.CTkLabel(centre, text="Just A Rather Very Intelligent System",
                     font=(FONT_MONO, 9), text_color=MUTED).pack()

        # Thin line under the header
        ctk.CTkFrame(self, fg_color=LINE, height=1, corner_radius=0).grid(row=1, column=0, sticky="ew")

    def _round_button(self, parent, text, command, font_size):
        return ctk.CTkButton(parent, text=text, width=38, height=38, corner_radius=19,
                             font=(FONT_BODY, font_size), fg_color="transparent",
                             border_width=1, border_color=PANEL_BORDER, text_color=MUTED,
                             hover_color=CYAN_DARK, command=command)

    # ------------------------------------------------------------------
    # Body: orb + input on the left, panels on the right
    # ------------------------------------------------------------------
    def _build_body(self):
        body = ctk.CTkFrame(self, fg_color=BG, corner_radius=0)
        body.grid(row=2, column=0, sticky="nsew")
        body.grid_columnconfigure(0, weight=1)
        body.grid_columnconfigure(1, weight=0)
        body.grid_rowconfigure(0, weight=1)

        # ---- Left column ----
        left = ctk.CTkFrame(body, fg_color=BG, corner_radius=0)
        left.grid(row=0, column=0, sticky="nsew")
        left.grid_columnconfigure(0, weight=1)
        left.grid_rowconfigure(0, weight=1)

        self.orb = OrbCanvas(left, BG, FONT_BODY, FONT_MONO)
        self.orb.grid(row=0, column=0, sticky="nsew")

        bar = ctk.CTkFrame(left, fg_color=BG, corner_radius=0)
        bar.grid(row=1, column=0, sticky="ew", padx=28, pady=(6, 22))

        # The pill-shaped input box
        pill = ctk.CTkFrame(bar, fg_color=PANEL, border_width=1, border_color=PANEL_BORDER,
                            corner_radius=28, height=56)
        pill.pack(side="left", fill="x", expand=True)
        pill.pack_propagate(False)

        self.send_btn = ctk.CTkButton(pill, text="▶", width=40, height=40, corner_radius=20,
                                      font=(FONT_BODY, 14), fg_color=CYAN_DARK,
                                      border_width=1, border_color=CYAN, text_color=CYAN,
                                      text_color_disabled=DIM, hover_color="#164366",
                                      command=self.send_message)
        self.send_btn.pack(side="right", padx=(0, 8))

        self.input = ctk.CTkEntry(pill, placeholder_text="Ask Jarvis anything…", height=40,
                                  fg_color="transparent", border_width=0, text_color=TEXT,
                                  placeholder_text_color=DIM, font=(FONT_BODY, 14))
        self.input.pack(side="left", fill="x", expand=True, padx=(24, 6))
        self.input.bind("<Return>", self._on_enter)   # Enter sends the message

        # Round "clear chat" button
        ctk.CTkButton(bar, text="CLEAR", width=56, height=56, corner_radius=28,
                      font=(FONT_MONO, 9, "bold"), fg_color=PANEL, border_width=1,
                      border_color=PANEL_BORDER, text_color=MUTED, hover_color=CYAN_DARK,
                      command=self.clear_chat).pack(side="left", padx=(10, 0))

        # ---- Right column ----
        right = ctk.CTkFrame(body, fg_color=BG, corner_radius=0, width=RIGHT_WIDTH)
        right.grid(row=0, column=1, sticky="ns", padx=(0, 28), pady=(16, 22))
        right.grid_propagate(False)
        right.grid_columnconfigure(0, weight=1)
        right.grid_rowconfigure(1, weight=1)

        self._build_system_panel(right)
        self._build_activity_panel(right)

    def _panel(self, parent):
        return ctk.CTkFrame(parent, fg_color=PANEL, border_width=1,
                            border_color=PANEL_BORDER, corner_radius=20)

    def _build_system_panel(self, parent):
        panel = self._panel(parent)
        panel.grid(row=0, column=0, sticky="ew", pady=(0, 16))

        ctk.CTkLabel(panel, text=spaced("SYSTEM"), font=(FONT_MONO, 10), text_color=MUTED
                     ).pack(anchor="w", padx=24, pady=(20, 6))

        self.cpu_val, self.cpu_bar = self._stat_row(panel, "CPU")
        self.mem_val, self.mem_bar = self._stat_row(panel, "MEM")
        self.net_val, self.net_bar = self._stat_row(panel, "NET")

        # Three little tiles
        tiles = ctk.CTkFrame(panel, fg_color="transparent")
        tiles.pack(fill="x", padx=20, pady=(18, 20))
        for c in range(3):
            tiles.grid_columnconfigure(c, weight=1, uniform="tile")
        self.uptime_val = self._tile(tiles, 0, "UPTIME")
        self.procs_val = self._tile(tiles, 1, "PROCESSES")
        self.os_val = self._tile(tiles, 2, "OS")

    def _stat_row(self, parent, name):
        """One 'CPU ........ 21%' line with a progress bar underneath."""
        top = ctk.CTkFrame(parent, fg_color="transparent")
        top.pack(fill="x", padx=24, pady=(8, 0))
        ctk.CTkLabel(top, text=spaced(name), font=(FONT_MONO, 10), text_color=MUTED).pack(side="left")
        value = ctk.CTkLabel(top, text="--", font=(FONT_MONO, 13, "bold"), text_color=CYAN)
        value.pack(side="right")
        bar = ctk.CTkProgressBar(parent, height=6, corner_radius=3, fg_color=BAR_BG,
                                 progress_color=CYAN)
        bar.set(0)
        bar.pack(fill="x", padx=24, pady=(4, 0))
        return value, bar

    def _tile(self, parent, column, title):
        tile = ctk.CTkFrame(parent, fg_color=TILE, border_width=1, border_color=PANEL_BORDER,
                            corner_radius=10)
        tile.grid(row=0, column=column, sticky="ew", padx=4)
        ctk.CTkLabel(tile, text=spaced(title), font=(FONT_MONO, 8), text_color=DIM
                     ).pack(pady=(10, 0))
        value = ctk.CTkLabel(tile, text="--", font=(FONT_MONO, 13, "bold"), text_color=TEXT)
        value.pack(pady=(2, 10))
        return value

    def _build_activity_panel(self, parent):
        panel = self._panel(parent)
        panel.grid(row=1, column=0, sticky="nsew")

        head = ctk.CTkFrame(panel, fg_color="transparent")
        head.pack(fill="x", padx=24, pady=(20, 0))
        ctk.CTkLabel(head, text=spaced("ACTIVITY"), font=(FONT_MONO, 10),
                     text_color=MUTED).pack(side="left")
        self.activity_dot = ctk.CTkLabel(head, text="●", font=(FONT_BODY, 10), text_color=GREEN)
        self.activity_dot.pack(side="right")

        # The scrollable chat log
        self.chat = ctk.CTkScrollableFrame(panel, fg_color="transparent", corner_radius=0,
                                           scrollbar_button_color=PANEL_BORDER,
                                           scrollbar_button_hover_color=DIM)
        self.chat.pack(fill="both", expand=True, padx=(14, 8), pady=(6, 14))

    # ------------------------------------------------------------------
    # Footer (bottom status bar)
    # ------------------------------------------------------------------
    def _build_footer(self):
        ctk.CTkFrame(self, fg_color=LINE, height=1, corner_radius=0).grid(row=3, column=0, sticky="ew")
        foot = ctk.CTkFrame(self, fg_color=BG, corner_radius=0, height=34)
        foot.grid(row=4, column=0, sticky="ew")
        foot.pack_propagate(False)

        self.foot_dot = ctk.CTkLabel(foot, text="●", font=(FONT_BODY, 9), text_color=GREEN)
        self.foot_dot.pack(side="left", padx=(30, 6))
        self.foot_core = ctk.CTkLabel(foot, text="", font=(FONT_MONO, 10), text_color=MUTED)
        self.foot_core.pack(side="left")
        self.foot_model = ctk.CTkLabel(foot, text="", font=(FONT_MONO, 10), text_color=DIM)
        self.foot_model.pack(side="left", padx=(28, 0))
        self.foot_memory = ctk.CTkLabel(foot, text="", font=(FONT_MONO, 10), text_color=DIM)
        self.foot_memory.pack(side="left", padx=(28, 0))

        ctk.CTkLabel(foot, text="[ENTER] SEND     [F11] FULLSCREEN     [ESC] EXIT FULLSCREEN",
                     font=(FONT_MONO, 10), text_color=DIM).pack(side="right", padx=30)

    def _refresh_footer(self):
        """Update the status texts at the bottom."""
        if self.busy:
            self.foot_dot.configure(text_color=AMBER)
            self.foot_core.configure(text="AI CORE PROCESSING")
        else:
            self.foot_dot.configure(text_color=GREEN)
            self.foot_core.configure(text="AI CORE ACTIVE")
        self.foot_model.configure(text="MODEL  " + str(self.settings.get("model", "")).upper())
        self.foot_memory.configure(text=f"MEMORY  {len(self.history)} MSGS")

    # ------------------------------------------------------------------
    # Clock and system stats
    # ------------------------------------------------------------------
    def _tick_clock(self):
        self.clock_lbl.configure(text=time.strftime("%H:%M:%S"))
        self.date_lbl.configure(text=time.strftime("%a %b %d %Y").upper())
        self.after(1000, self._tick_clock)

    def _update_stats(self):
        s = self.stats.read()

        def show(value_lbl, bar, number, text, fraction):
            value_lbl.configure(text=text if number is not None else "N/A")
            bar.set(max(0.0, min(1.0, fraction)) if number is not None else 0)

        cpu, mem, net = s["cpu"], s["mem"], s["net_kbs"]
        show(self.cpu_val, self.cpu_bar, cpu, f"{(cpu or 0):.0f}%", (cpu or 0) / 100)
        show(self.mem_val, self.mem_bar, mem, f"{(mem or 0):.0f}%", (mem or 0) / 100)
        if net is not None and net >= 1024:
            net_text = f"{net / 1024:.1f} MB/s"
        else:
            net_text = f"{(net or 0):.0f} KB/s"
        show(self.net_val, self.net_bar, net, net_text, (net or 0) / 2048)

        self.uptime_val.configure(text=s["uptime"])
        self.procs_val.configure(text=s["procs"])
        self.os_val.configure(text=s["os"])
        self.after(1500, self._update_stats)

    # ------------------------------------------------------------------
    # Fullscreen
    # ------------------------------------------------------------------
    def toggle_fullscreen(self, _event=None):
        self.fullscreen = not self.fullscreen
        self.attributes("-fullscreen", self.fullscreen)

    def exit_fullscreen(self, _event=None):
        if self.fullscreen:
            self.fullscreen = False
            self.attributes("-fullscreen", False)

    # ------------------------------------------------------------------
    # Activity log entries
    # ------------------------------------------------------------------
    def _add_message(self, role, text):
        """Add an entry. role is 'user', 'jarvis' or 'error'. Returns the text label."""
        names = {
            "user": ("YOU", MUTED),
            "jarvis": ("JARVIS", GREEN),
            "error": ("SYS", AMBER),
        }
        name, name_color = names[role]

        row = ctk.CTkFrame(self.chat, fg_color="transparent")
        row.pack(fill="x", pady=(8, 8), padx=(10, 6))

        ctk.CTkLabel(row, text=spaced(name), font=(FONT_MONO, 10),
                     text_color=name_color).pack(anchor="w")
        label = ctk.CTkLabel(row, text=text, wraplength=WRAP, justify="left", anchor="w",
                             font=(FONT_BODY, 13),
                             text_color=ERROR_TEXT if role == "error" else TEXT)
        label.pack(anchor="w", pady=(3, 0))

        self.rows.append((row, label))
        self._scroll_to_bottom()
        return label

    def _scroll_to_bottom(self):
        self.after(30, lambda: self.chat._parent_canvas.yview_moveto(1.0))

    # ------------------------------------------------------------------
    # Sending a message
    # ------------------------------------------------------------------
    def _on_enter(self, _event):
        self.send_message()
        return "break"

    def send_message(self):
        if self.busy:
            return
        text = self.input.get().strip()
        if not text:
            return

        if not store.has_api_key(self.settings):
            self._add_message("error", "I still need an API key, sir. Please add it in Settings.")
            self.open_settings("Please paste your Gemini API key and press Save.")
            return

        self.input.delete(0, "end")
        self._add_message("user", text)
        self.history.append({"role": "user", "text": text})

        # Placeholder entry that the reply streams into
        self.reply_label = self._add_message("jarvis", "…")
        self.reply_text = ""
        self._set_busy(True)

        # Run the AI call in a background thread so the window never freezes
        threading.Thread(
            target=self._worker,
            args=(self.gen_id, list(self.history), dict(self.settings)),
            daemon=True,
        ).start()

    def _worker(self, gen_id, history, cfg):
        """Runs in a background thread. Only talks to the window via the queue."""
        try:
            for chunk in brain.stream_reply(history, cfg):
                # Break big chunks into single words for a word-by-word effect
                for piece in WORD_RE.findall(chunk):
                    self.events.put(("word", gen_id, piece))
                    time.sleep(0.02)
            self.events.put(("done", gen_id, None))
        except brain.BrainError as e:
            self.events.put(("error", gen_id, str(e)))
        except Exception as e:
            self.events.put(("error", gen_id, f"Something unexpected went wrong, sir: {e}"))

    def _poll_events(self):
        """Runs on the window thread every 30 ms: handles messages from the worker."""
        try:
            while True:
                kind, gen_id, payload = self.events.get_nowait()
                if gen_id != self.gen_id:      # old reply (chat was cleared)
                    continue
                if kind == "word":
                    if not self.reply_text:
                        self.orb.set_state("speaking")
                    self.reply_text += payload
                    self.reply_label.configure(text=self.reply_text)
                    self._scroll_to_bottom()
                elif kind == "done":
                    self.history.append({"role": "model", "text": self.reply_text})
                    self._set_busy(False)
                elif kind == "error":
                    self._handle_error(payload)
        except queue.Empty:
            pass
        self.after(30, self._poll_events)

    def _handle_error(self, message):
        if self.reply_text:
            # Keep the part of the reply we already received
            self.history.append({"role": "model", "text": self.reply_text})
        else:
            # Nothing came back: remove the empty entry and the unanswered message,
            # and put the user's text back in the box so they can retry.
            row, _label = self.rows.pop()
            row.destroy()
            if self.history and self.history[-1]["role"] == "user":
                lost = self.history.pop()["text"]
                if not self.input.get().strip():
                    self.input.insert(0, lost)
        self._add_message("error", message)
        self._set_busy(False)

    def _set_busy(self, busy):
        self.busy = busy
        if busy:
            self.orb.set_state("thinking")
            self.activity_dot.configure(text_color=AMBER)
            self.send_btn.configure(state="disabled")
        else:
            self.orb.set_state("idle")
            self.activity_dot.configure(text_color=GREEN)
            self.send_btn.configure(state="normal")
            self.input.focus()
        self._refresh_footer()

    # ------------------------------------------------------------------
    # Clear chat and Settings
    # ------------------------------------------------------------------
    def clear_chat(self):
        self.gen_id += 1            # any reply still in flight will be ignored
        self.history.clear()
        for row, _label in self.rows:
            row.destroy()
        self.rows.clear()
        self.reply_label, self.reply_text = None, ""
        self._set_busy(False)
        self._add_message("jarvis", GREETING)

    def open_settings(self, message=None):
        # Only allow one settings window at a time
        if self.settings_win is not None and self.settings_win.winfo_exists():
            self.settings_win.focus_force()
            return
        # (the gear button passes no message; guard against a stray event object)
        if not isinstance(message, str):
            message = None
        self.settings_win = SettingsWindow(self, self.settings, self._settings_saved, message)

    def _settings_saved(self, new_settings):
        self.settings = new_settings
        self._refresh_footer()


def run():
    JarvisApp().mainloop()
