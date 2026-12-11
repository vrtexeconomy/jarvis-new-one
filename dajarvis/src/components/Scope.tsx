"use client";

import { useEffect, useRef } from "react";
import type { VoiceSystem } from "@/lib/voice/engine";

/**
 * The oscilloscope well.
 *
 * A real Tektronix-style graticule drawn in CSS behind a canvas trace that is
 * driven by the live AnalyserNode — not a decorative sine wave. Amber when the
 * annunciator says RECORDING, phosphor mint the rest of the time, per the
 * avionics caution convention the rest of the panel follows.
 */
export default function Scope({ sys, state }: { sys: VoiceSystem; state: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const raf = useRef(0);

  useEffect(() => {
    const cv = ref.current;
    const box = wrap.current;
    if (!cv || !box) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    let w = 0;
    let h = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const resize = () => {
      const r = box.getBoundingClientRect();
      w = Math.max(1, Math.floor(r.width));
      h = Math.max(1, Math.floor(r.height));
      cv.width = Math.floor(w * dpr);
      cv.height = Math.floor(h * dpr);
      cv.style.width = `${w}px`;
      cv.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(box);

    let phase = 0;

    const draw = () => {
      raf.current = requestAnimationFrame(draw);
      ctx.clearRect(0, 0, w, h);

      const active = state === "listening" || state === "speaking";
      const color = state === "speaking" ? "#ff7a2f" : "#35f0c8";
      const wave = sys.getWave();
      const mid = h / 2;

      // ── persistence: fade the previous frame instead of clearing it, so the
      //    trace leaves a phosphor tail the way a real CRT does. Clearing here
      //    would erase the trail on the very next line. ──────────────────────
      if (active) {
        ctx.globalCompositeOperation = "destination-out";
        ctx.fillStyle = "rgba(0,0,0,0.30)";
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = "source-over";
      } else {
        ctx.clearRect(0, 0, w, h);
      }

      if (!active) {
        // idle: a flat line with a slow travelling blip — the scope is on,
        // there is just no signal.
        phase += reduce ? 0 : 0.02;
        ctx.strokeStyle = "rgba(53,240,200,0.34)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 2) {
          const t = x / w;
          const blip = Math.exp(-Math.pow(((t - (phase % 1)) * 6) % 6, 2)) * 6;
          const y = mid + Math.sin((t + phase) * 30) * blip;
          x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
        return;
      }

      // glow pass
      ctx.strokeStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 14;
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.beginPath();
      const n = wave.length;
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * w;
        const y = mid - wave[i] * (h * 0.44);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.shadowBlur = 0;

      // second, dimmer trace at 180° for the instrument double-exposure look
      ctx.strokeStyle = color + "55";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * w;
        const y = mid + wave[i] * (h * 0.30);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    raf.current = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf.current);
      ro.disconnect();
    };
  }, [sys, state]);

  const live = state === "listening" || state === "speaking";

  return (
    <div
      ref={wrap}
      className="graticule relative h-[300px] w-full overflow-hidden border border-hair bg-well sm:h-[340px] lg:h-[400px]"
      style={{
        boxShadow: live
          ? "inset 0 0 90px rgba(10,42,46,0.9), inset 0 1px 0 rgba(53,240,200,0.10)"
          : "inset 0 0 70px rgba(0,0,0,0.7)",
      }}
    >
      <canvas ref={ref} className="absolute inset-0 block" />

      {/* centre crosshair + graticule ticks, drawn as SVG so they stay crisp */}
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
        preserveAspectRatio="none"
      >
        <line x1="50%" y1="0" x2="50%" y2="100%" stroke="rgba(53,240,200,0.16)" strokeWidth="1" />
        <line x1="0" y1="50%" x2="100%" y2="50%" stroke="rgba(53,240,200,0.16)" strokeWidth="1" />
      </svg>

      {!live && (
        <div className="absolute inset-0 grid place-items-center">
          <p className="lbl text-center leading-[1.9] text-steel-dim">
            no signal ·{" "}
            <span className="text-steel">{sys.micStatus}</span>
            <br />
            <span className="text-[9px] tracking-[0.18em]">
              press open channel or hold ctrl+space
            </span>
          </p>
        </div>
      )}

      <div className="pointer-events-none absolute left-2 top-2 flex items-center gap-2">
        <span className="lbl text-[9px]">10 DIV × 8 DIV</span>
        <span className="lbl text-[9px] text-hair2">|</span>
        <span className="lbl text-[9px]">0.2 V/DIV</span>
      </div>
      <div className="pointer-events-none absolute bottom-2 right-2 num text-[10px] tracking-widest text-steel-dim">
        {live ? "TRIG ▸ AUTO" : "TRIG ▸ N/S"}
      </div>
    </div>
  );
}
