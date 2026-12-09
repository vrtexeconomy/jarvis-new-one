"""
hud.py - the big animated Iron Man style "orb" in the middle of the window.

It is just a tkinter Canvas that redraws itself ~30 times a second:
  - a faint "digital rain" of numbers in the background
  - a wobbling outer blob
  - rings with tick marks
  - rotating coloured arcs
  - a rotating dotted wireframe sphere with a glowing core
  - the J.A.R.V.I.S. title and a status word

The orb has three moods (see set_state):
  "idle"     -> calm, status "ONLINE"
  "thinking" -> faster, status "PROCESSING"
  "speaking" -> fastest, status "RESPONDING"
"""

import math
import random
import time
import tkinter as tk
from tkinter import font as tkfont


# ---------------------------------------------------------------------------
# Small colour helpers (tkinter has no transparency, so we blend colours by hand)
# ---------------------------------------------------------------------------
def _rgb(hex_color):
    h = hex_color.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def mix(a, b, t):
    """Blend colour a into colour b. t=0 -> a, t=1 -> b."""
    t = max(0.0, min(1.0, t))
    ra, ga, ba = _rgb(a)
    rb, gb, bb = _rgb(b)
    return "#%02x%02x%02x" % (int(ra + (rb - ra) * t),
                              int(ga + (gb - ga) * t),
                              int(ba + (bb - ba) * t))


# state name -> (status word, energy level 0..1)
STATES = {
    "idle": ("ONLINE", 0.0),
    "thinking": ("PROCESSING", 0.7),
    "speaking": ("RESPONDING", 1.0),
}

# Orb colours
GLOW = "#5FB8D8"
RING_DIM = "#1B4560"
RING = "#2A6482"
RING_BRIGHT = "#4A9CC0"
SPHERE_LINE = "#2C6E8E"
GOLD = "#E8B84A"
ICE = "#CFF4FF"
BLOB_A = "#3C7FA0"
BLOB_B = "#245A78"


class OrbCanvas(tk.Canvas):
    def __init__(self, parent, bg, sans_font, mono_font):
        super().__init__(parent, bg=bg, highlightthickness=0, bd=0)
        self.bg = bg
        self.sans = sans_font
        self.mono = mono_font

        self.state = "idle"
        self.energy = 0.0          # eases towards the state's energy level
        self.phase = 0.0           # animation clock (speeds up with energy)
        self.rot = 0.0             # sphere rotation (radians)
        self._last = time.time()
        self._size = (0, 0)
        self._rebuild_job = None

        # Pre-computed colour steps for the sphere dots (back = dim, front = bright)
        self.shades = [mix("#2A6683", "#EAFBFF", i / 15) for i in range(16)]

        self.bind("<Configure>", self._on_configure)
        self.after(33, self._tick)

    # ------------------------------------------------------------------
    # Public
    # ------------------------------------------------------------------
    def set_state(self, state):
        """Change the orb's mood: 'idle', 'thinking' or 'speaking'."""
        if state not in STATES:
            return
        self.state = state
        if self._size != (0, 0):
            self.itemconfigure("status", text=self._status_text())

    # ------------------------------------------------------------------
    # Building the picture (done at start and whenever the window resizes)
    # ------------------------------------------------------------------
    def _on_configure(self, _event):
        if self._rebuild_job:
            self.after_cancel(self._rebuild_job)
        self._rebuild_job = self.after(100, self._build)

    def _status_text(self):
        return " ".join(STATES[self.state][0])

    def _build(self):
        self._rebuild_job = None
        w, h = self.winfo_width(), self.winfo_height()
        if w < 120 or h < 120:
            return
        self.delete("all")
        self._size = (w, h)
        cx, cy = w / 2, h / 2
        R = min(w, h) / 2 * 0.94
        self.cx, self.cy, self.R = cx, cy, R
        self.rs = R * 0.52         # sphere radius
        rnd = random.Random(7)     # fixed seed: same picture after every resize

        self._build_rain(w, h, rnd)

        # --- Soft glow in the middle (stacked circles, dark -> bright) ---
        steps = 22
        for i in range(steps):
            f = i / steps
            r = R * 0.66 * (1 - f)
            self.create_oval(cx - r, cy - r, cx + r, cy + r,
                             fill=mix(self.bg, GLOW, (f ** 1.8) * 0.62), outline="")

        # --- Static rings and tick marks ---
        def circle(r, color, width=1):
            self.create_oval(cx - r, cy - r, cx + r, cy + r, outline=color, width=width)

        circle(R * 0.84, RING_DIM)
        circle(R * 0.80, RING)
        circle(R * 0.68, RING)
        circle(R * 0.65, RING_DIM)
        for i in range(120):
            a = i * 2 * math.pi / 120
            long_tick = i % 5 == 0
            r1 = R * (0.70 if long_tick else 0.725)
            r2 = R * 0.78
            self.create_line(cx + r1 * math.cos(a), cy + r1 * math.sin(a),
                             cx + r2 * math.cos(a), cy + r2 * math.sin(a),
                             fill=RING_BRIGHT if long_tick else RING, width=1)

        # --- Sphere outline and latitude lines ---
        rs = self.rs
        circle(rs, "#3A86A6")
        for lat in (-60, -30, 0, 30, 60):
            a = math.radians(lat)
            rx = rs * math.cos(a)
            ry = rx * 0.34
            y = cy - rs * math.sin(a) * 0.94
            self.create_oval(cx - rx, y - ry, cx + rx, y + ry, outline=SPHERE_LINE)

        # --- Static sparkle dust around the sphere ---
        for _ in range(150):
            ang = rnd.uniform(0, 2 * math.pi)
            rad = R * rnd.uniform(0.40, 0.66) if rnd.random() < 0.7 else R * rnd.uniform(0.1, 0.5)
            x, y = cx + rad * math.cos(ang), cy + rad * math.sin(ang)
            s = rnd.choice((0.6, 0.8, 1.0))
            self.create_oval(x - s, y - s, x + s, y + s,
                             fill=mix(self.bg, "#BFEFFF", rnd.uniform(0.25, 0.8)), outline="")

        # --- Moving parts (created once, then only updated) ---
        self.blobs = [
            self.create_polygon(0, 0, 0, 0, 0, 0, fill="", outline=BLOB_A, width=1, smooth=True),
            self.create_polygon(0, 0, 0, 0, 0, 0, fill="", outline=BLOB_B, width=1, smooth=True),
        ]

        # [canvas item, radius factor, degrees per second, current start angle]
        self.arcs = []
        for rf, extent, speed, color, width, start in (
            (0.86, 70, 26, GOLD, 2, 20),
            (0.86, 100, -17, "#8FE3FF", 2, 200),
            (0.64, 80, 44, ICE, 3, 120),
            (0.57, 50, -58, GOLD, 2, 300),
        ):
            r = R * rf
            item = self.create_arc(cx - r, cy - r, cx + r, cy + r, start=start,
                                   extent=extent, style="arc", outline=color, width=width)
            self.arcs.append([item, speed, start])

        self.meridians = [self.create_oval(0, 0, 1, 1, outline=SPHERE_LINE) for _ in range(6)]

        # Dots spread evenly over a sphere (Fibonacci spiral)
        n = 110
        golden = math.pi * (3 - math.sqrt(5))
        self.pts, self.dots, self.dot_idx = [], [], []
        for i in range(n):
            y = 1 - 2 * (i + 0.5) / n
            r = math.sqrt(1 - y * y)
            t = golden * i
            self.pts.append((math.cos(t) * r, y, math.sin(t) * r))
            self.dots.append(self.create_oval(0, 0, 1, 1, fill=self.shades[0], outline=""))
            self.dot_idx.append(0)

        self.pulse = self.create_oval(0, 0, 1, 1, outline=self.bg, width=2)

        # --- Title and status text (created last so they sit on top) ---
        size = max(14, int(R * 0.115))
        self.create_text(cx, cy, text="J . A . R . V . I . S",
                         fill="#F2FBFF", font=(self.sans, size, "bold"))
        self.create_text(cx, cy + size * 1.35, text=self._status_text(), tags="status",
                         fill="#38C8FF", font=(self.mono, max(8, int(R * 0.036)), "bold"))

        self._update(0.0, time.time())

    def _build_rain(self, w, h, rnd):
        """Faint columns of digits in the background (they slowly drift down)."""
        f = tkfont.Font(family=self.mono, size=9)
        line_h = max(10, f.metrics("linespace"))
        lines = int(2 * h / line_h) + 2
        self.rain = []            # [item, y]
        self.rain_h = h
        columns = max(6, w // 70)
        for _ in range(columns):
            x = rnd.uniform(10, w - 10)
            text = "\n".join(rnd.choice("0123456789") for _ in range(lines))
            y = -rnd.uniform(0, h)
            item = self.create_text(x, y, text=text, anchor="n", justify="center",
                                    fill=mix(self.bg, "#2A6482", rnd.uniform(0.18, 0.4)),
                                    font=(self.mono, 9))
            self.rain.append([item, y])

    # ------------------------------------------------------------------
    # Animation (runs ~30 times per second)
    # ------------------------------------------------------------------
    def _tick(self):
        try:
            now = time.time()
            dt = min(0.1, now - self._last)
            self._last = now
            if self._size != (0, 0) and self.winfo_viewable():
                self._update(dt, now)
            self.after(33, self._tick)
        except tk.TclError:
            pass  # window was closed

    def _update(self, dt, now):
        cx, cy, R, rs = self.cx, self.cy, self.R, self.rs

        # Ease towards the current mood
        target = STATES[self.state][1]
        self.energy += (target - self.energy) * 0.07
        e = self.energy
        speed = 1 + 2.2 * e
        self.phase += dt * speed
        self.rot += dt * (0.35 + 1.2 * e)
        ph = self.phase

        # Digital rain
        for col in self.rain:
            col[1] += 0.25 + 0.5 * e
            if col[1] > 0:
                col[1] -= self.rain_h
            self.coords(col[0], self.coords(col[0])[0], col[1])

        # Wobbling blobs
        amp = 0.025 + 0.05 * e
        count = 80
        for k, item in enumerate(self.blobs):
            base = R * (0.95 - 0.035 * k)
            pts = []
            for j in range(count):
                th = 2 * math.pi * j / count
                wob = (math.sin(3 * th + ph * 0.9 + k * 1.7) * 0.5
                       + math.sin(5 * th - ph * 1.2 + k) * 0.3
                       + math.sin(2 * th + ph * 0.6 + k * 2) * 0.4)
                r = base * (1 + amp * wob)
                pts.append(cx + r * math.cos(th))
                pts.append(cy + r * math.sin(th))
            self.coords(item, *pts)

        # Spinning arcs
        for arc in self.arcs:
            arc[2] = (arc[2] + arc[1] * dt * speed) % 360
            self.itemconfigure(arc[0], start=arc[2])

        # Sphere meridians
        for k, item in enumerate(self.meridians):
            rx = rs * abs(math.sin(self.rot + k * math.pi / 6))
            self.coords(item, cx - rx, cy - rs, cx + rx, cy + rs)

        # Sphere dots (rotate around the vertical axis, tilted a little)
        cr, sr = math.cos(self.rot), math.sin(self.rot)
        ct, st = 0.94, 0.34
        for i, (x0, y0, z0) in enumerate(self.pts):
            x = x0 * cr + z0 * sr
            z = -x0 * sr + z0 * cr
            y = y0 * ct - z * st
            z2 = y0 * st + z * ct
            d = (z2 + 1) / 2                       # 0 = far side, 1 = near side
            px, py = cx + rs * x, cy + rs * y
            sz = 0.8 + 1.4 * d
            item = self.dots[i]
            self.coords(item, px - sz, py - sz, px + sz, py + sz)
            idx = int(d * 15)
            if idx != self.dot_idx[i]:
                self.itemconfigure(item, fill=self.shades[idx])
                self.dot_idx[i] = idx

        # Expanding pulse ring around the sphere
        p = (now * (0.35 + 0.7 * e)) % 1.0
        r = rs * (1.0 + 0.22 * p)
        self.coords(self.pulse, cx - r, cy - r, cx + r, cy + r)
        self.itemconfigure(self.pulse,
                           outline=mix(self.bg, "#6FD8F5", (1 - p) * (0.2 + 0.5 * e)))
