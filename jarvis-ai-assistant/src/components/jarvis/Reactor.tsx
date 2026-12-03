"use client";

import { useEffect, useRef, type RefObject } from "react";

export type ReactorState = "idle" | "listening" | "thinking" | "speaking";

const PALETTE: Record<ReactorState, { primary: string; rgb: string; accent: string }> = {
  idle: { primary: "#38bdf8", rgb: "56, 189, 248", accent: "245, 158, 11" },
  listening: { primary: "#34d399", rgb: "52, 211, 153", accent: "56, 189, 248" },
  thinking: { primary: "#f59e0b", rgb: "245, 158, 11", accent: "253, 224, 71" },
  speaking: { primary: "#7dd3fc", rgb: "125, 211, 252", accent: "251, 191, 36" },
};

export function Reactor({
  state,
  onClick,
  micLevelRef,
  speakLevelRef,
}: {
  state: ReactorState;
  onClick?: () => void;
  micLevelRef?: RefObject<number>;
  speakLevelRef?: RefObject<number>;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<ReactorState>(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 380;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    let raf = 0;
    let phase = 0;
    let smoothEnergy = 0.08;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const st = stateRef.current;
      const pal = PALETTE[st];

      const micLvl = micLevelRef?.current ?? 0;
      const spkLvl = speakLevelRef?.current ?? 0;
      const targetEnergy =
        st === "speaking"
          ? Math.max(0.28, spkLvl)
          : st === "listening"
            ? Math.max(0.18, micLvl * 1.35)
            : st === "thinking"
              ? 0.45
              : Math.max(0.06, micLvl * 0.6);

      smoothEnergy = smoothEnergy * 0.82 + targetEnergy * 0.18;
      phase += st === "thinking" ? 0.055 : st === "speaking" ? 0.045 : 0.018;

      ctx.clearRect(0, 0, size, size);
      const cx = size / 2;
      const cy = size / 2;

      // Ambient holographic core glow
      const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, 138);
      glow.addColorStop(0, `rgba(255, 255, 255, ${0.35 + smoothEnergy * 0.4})`);
      glow.addColorStop(0.22, `rgba(${pal.rgb}, ${0.28 + smoothEnergy * 0.35})`);
      glow.addColorStop(0.58, `rgba(${pal.rgb}, ${0.06 + smoothEnergy * 0.1})`);
      glow.addColorStop(1, `rgba(${pal.rgb}, 0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, 138, 0, Math.PI * 2);
      ctx.fill();

      // Dynamic harmonic waveform ring (JARVIS neural voice field)
      const bars = 96;
      const baseRadius = 76 + smoothEnergy * 12;
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= bars; i++) {
        const a = (i / bars) * Math.PI * 2;
        const harmonic =
          Math.sin(a * 6 + phase * 2.2) * (4 + smoothEnergy * 18) +
          Math.cos(a * 11 - phase * 3.1) * (2 + smoothEnergy * 10) +
          Math.sin(a * 3 + phase) * (2 + smoothEnergy * 8);
        const r = baseRadius + harmonic * (st === "idle" ? 0.35 : 1);
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = `rgba(${pal.rgb}, ${0.45 + smoothEnergy * 0.5})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      // Secondary counter-phase orbital ribbon
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= bars; i++) {
        const a = (i / bars) * Math.PI * 2;
        const harmonic =
          Math.cos(a * 5 - phase * 1.8) * (3 + smoothEnergy * 14) +
          Math.sin(a * 9 + phase * 2.5) * (1.5 + smoothEnergy * 7);
        const r = 56 + harmonic * (st === "idle" ? 0.35 : 0.9);
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = `rgba(${pal.accent}, ${0.25 + smoothEnergy * 0.45})`;
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.restore();

      // Radial frequency ticks
      const tickCount = 64;
      for (let i = 0; i < tickCount; i++) {
        const a = (i / tickCount) * Math.PI * 2 + phase * 0.25;
        const amp =
          0.5 +
          0.5 * Math.sin(i * 0.7 + phase * 4) * Math.cos(i * 0.3 - phase * 2.4);
        const len = 4 + amp * (4 + smoothEnergy * 24);
        const r0 = 104;
        const r1 = r0 + len;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.strokeStyle =
          i % 8 === 0
            ? `rgba(${pal.accent}, ${0.4 + smoothEnergy * 0.5})`
            : `rgba(${pal.rgb}, ${0.22 + smoothEnergy * 0.45})`;
        ctx.lineWidth = i % 8 === 0 ? 1.8 : 1;
        ctx.stroke();
      }

      // Inner precision core iris
      ctx.beginPath();
      ctx.arc(cx, cy, 24 + smoothEnergy * 8, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.45 + smoothEnergy * 0.4})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 8 + smoothEnergy * 4, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${0.75 + smoothEnergy * 0.25})`;
      ctx.fill();
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [micLevelRef, speakLevelRef]);

  const ticks = Array.from({ length: 72 }, (_, i) => i);
  const pal = PALETTE[state];

  return (
    <button
      type="button"
      onClick={onClick}
      data-hand
      aria-label={state === "speaking" ? "Interrupt JARVIS" : "Engage JARVIS"}
      title={state === "speaking" ? "Click to interrupt JARVIS" : "Click to wake JARVIS"}
      className="group relative mx-auto block aspect-square w-full max-w-[330px] cursor-pointer rounded-full outline-none"
    >
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />

      <svg
        viewBox="0 0 400 400"
        className={`core-reticle ${state} relative h-full w-full`}
        style={{ ["--c" as string]: pal.primary }}
      >
        {/* Outer fine boundary */}
        <circle cx="200" cy="200" r="192" fill="none" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
        <circle cx="200" cy="200" r="184" fill="none" stroke="currentColor" strokeOpacity="0.32" strokeWidth="1" strokeDasharray="2 10" />

        {/* Counter-rotating azimuth ticks */}
        <g className="reticle-ccw">
          {ticks.map((i) => (
            <line
              key={i}
              x1="200"
              y1="14"
              x2="200"
              y2={i % 6 === 0 ? 27 : 20}
              stroke="currentColor"
              strokeOpacity={i % 6 === 0 ? 0.72 : 0.24}
              strokeWidth={i % 6 === 0 ? 1.5 : 1}
              transform={`rotate(${i * 5} 200 200)`}
            />
          ))}
        </g>

        {/* Orbital bracket arcs */}
        <g className="reticle-cw">
          <circle
            cx="200"
            cy="200"
            r="158"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeDasharray="68 95 24 95"
            strokeOpacity="0.55"
          />
          <circle
            cx="200"
            cy="200"
            r="146"
            fill="none"
            stroke="#f59e0b"
            strokeWidth="1.5"
            strokeDasharray="16 140"
            strokeOpacity="0.5"
          />
        </g>

        {/* Crosshair telemetry markers */}
        <g stroke="currentColor" strokeOpacity="0.35" strokeWidth="1">
          <line x1="8" y1="200" x2="26" y2="200" />
          <line x1="374" y1="200" x2="392" y2="200" />
          <line x1="200" y1="8" x2="200" y2="26" />
          <line x1="200" y1="374" x2="200" y2="392" />
        </g>
      </svg>
    </button>
  );
}
