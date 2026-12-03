"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { HandLandmarker, NormalizedLandmark } from "@mediapipe/tasks-vision";

export type Gesture = "NONE" | "POINT" | "PINCH" | "OPEN_PALM" | "FIST" | "PEACE" | "UNKNOWN";

const d = (a: NormalizedLandmark, b: NormalizedLandmark) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function classify(l: NormalizedLandmark[]): Gesture {
  const palm = d(l[0], l[9]) || 0.1;
  const ext = (tip: number, pip: number) => d(l[tip], l[0]) > d(l[pip], l[0]) * 1.12;
  const idx = ext(8, 6);
  const mid = ext(12, 10);
  const ring = ext(16, 14);
  const pinky = ext(20, 18);
  if (d(l[4], l[8]) / palm < 0.32) return "PINCH";
  if (idx && mid && ring && pinky) return "OPEN_PALM";
  if (!idx && !mid && !ring && !pinky) return "FIST";
  if (idx && mid && !ring && !pinky) return "PEACE";
  if (idx && !mid && !ring && !pinky) return "POINT";
  return "UNKNOWN";
}

function scrollableAncestor(el: Element | null): Element | null {
  let cur: Element | null = el;
  while (cur && cur !== document.body) {
    const s = getComputedStyle(cur);
    if ((s.overflowY === "auto" || s.overflowY === "scroll") && cur.scrollHeight > cur.clientHeight) return cur;
    cur = cur.parentElement;
  }
  return document.scrollingElement;
}

export function useHandTracking(opts: { onOpenPalm: () => void; onFist: () => void }) {
  const [active, setActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gesture, setGesture] = useState<Gesture>("NONE");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorRef = useRef<HTMLDivElement | null>(null);

  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef(0);
  const runningRef = useRef(false);
  const cbs = useRef(opts);

  useEffect(() => {
    cbs.current = opts;
  }, [opts]);

  const stop = useCallback(() => {
    runningRef.current = false;
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    if (cursorRef.current) cursorRef.current.style.opacity = "0";
    document.querySelectorAll(".hand-hover").forEach((e) => e.classList.remove("hand-hover"));
    setActive(false);
    setGesture("NONE");
  }, []);

  const start = useCallback(async () => {
    if (runningRef.current || loading) return;
    setError(null);
    setLoading(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("Video element missing");
      video.srcObject = stream;
      await video.play();

      const vision = await import("@mediapipe/tasks-vision");
      if (!landmarkerRef.current) {
        const fileset = await vision.FilesetResolver.forVisionTasks("/mediapipe/wasm");
        const base = { modelAssetPath: "/mediapipe/hand_landmarker.task" };
        try {
          landmarkerRef.current = await vision.HandLandmarker.createFromOptions(fileset, {
            baseOptions: { ...base, delegate: "GPU" },
            runningMode: "VIDEO",
            numHands: 1,
            minHandDetectionConfidence: 0.6,
            minTrackingConfidence: 0.5,
          });
        } catch {
          landmarkerRef.current = await vision.HandLandmarker.createFromOptions(fileset, {
            baseOptions: { ...base, delegate: "CPU" },
            runningMode: "VIDEO",
            numHands: 1,
          });
        }
      }
      const connections = vision.HandLandmarker.HAND_CONNECTIONS;
      const landmarker = landmarkerRef.current;

      runningRef.current = true;
      setActive(true);
      setLoading(false);

      // tracking state
      let lastVideoTime = -1;
      let missing = 0;
      let current: Gesture = "NONE";
      let curX = window.innerWidth / 2;
      let curY = window.innerHeight / 2;
      let lastY = curY;
      let hasPos = false;
      const history: { t: number; x: number; y: number }[] = [];
      let pinched = false;
      let pinchFrames = 0;
      let releaseFrames = 0;
      let holdStart = 0;
      let holdKind: Gesture = "NONE";
      let lastTrigger = 0;
      let hovered: Element | null = null;

      const setHover = (el: Element | null) => {
        if (hovered === el) return;
        hovered?.classList.remove("hand-hover");
        el?.classList.add("hand-hover");
        hovered = el;
      };
      const interactive = (x: number, y: number) =>
        (document.elementFromPoint(x, y)?.closest("button, a, input, textarea, [data-hand]") as HTMLElement | null) ?? null;

      const loop = () => {
        if (!runningRef.current) return;
        rafRef.current = requestAnimationFrame(loop);
        if (video.readyState < 2 || video.currentTime === lastVideoTime) return;
        lastVideoTime = video.currentTime;

        const res = landmarker.detectForVideo(video, performance.now());
        const l = res.landmarks[0];
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (canvas && ctx) {
          if (canvas.width !== video.videoWidth) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
          }
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
        const cursor = cursorRef.current;

        if (!l) {
          missing++;
          if (missing > 8) {
            if (current !== "NONE") {
              current = "NONE";
              setGesture("NONE");
            }
            if (cursor) cursor.style.opacity = "0";
            setHover(null);
            holdKind = "NONE";
            pinched = false;
            hasPos = false;
          }
          return;
        }
        missing = 0;

        // draw skeleton
        if (canvas && ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.strokeStyle = "rgba(34,211,238,0.9)";
          ctx.lineWidth = 3;
          for (const c of connections) {
            ctx.beginPath();
            ctx.moveTo(l[c.start].x * w, l[c.start].y * h);
            ctx.lineTo(l[c.end].x * w, l[c.end].y * h);
            ctx.stroke();
          }
          ctx.fillStyle = "#fff";
          for (const p of l) {
            ctx.beginPath();
            ctx.arc(p.x * w, p.y * h, 3.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        const g = classify(l);
        if (g !== current) {
          current = g;
          setGesture(g);
        }
        const now = performance.now();

        // cursor target from index fingertip (mirrored, with reach amplification)
        const tx = clamp(((1 - l[8].x - 0.5) * 1.6 + 0.5) * window.innerWidth, 0, window.innerWidth - 1);
        const ty = clamp(((l[8].y - 0.5) * 1.6 + 0.5) * window.innerHeight, 0, window.innerHeight - 1);
        if (!hasPos) {
          curX = tx;
          curY = ty;
          hasPos = true;
        }

        if (g !== "PINCH" && !pinched) {
          curX += (tx - curX) * 0.45;
          curY += (ty - curY) * 0.45;
          history.push({ t: now, x: curX, y: curY });
          while (history.length && now - history[0].t > 500) history.shift();
        }

        // pinch click (debounced)
        if (g === "PINCH") {
          pinchFrames++;
          releaseFrames = 0;
          if (!pinched && pinchFrames >= 2) {
            pinched = true;
            const past = history.find((h) => now - h.t < 260) ?? history[0];
            if (past) {
              curX = past.x;
              curY = past.y;
            }
            cursor?.classList.add("pinch");
            const target = interactive(curX, curY);
            if (target) {
              target.click();
              if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) target.focus();
            }
          }
        } else {
          pinchFrames = 0;
          releaseFrames++;
          if (pinched && releaseFrames >= 3) {
            pinched = false;
            cursor?.classList.remove("pinch");
          }
        }

        // two-finger scroll
        if (g === "PEACE") {
          const dy = curY - lastY;
          if (Math.abs(dy) > 1) {
            const el = scrollableAncestor(document.elementFromPoint(curX, curY));
            el?.scrollBy({ top: dy * 2.2 });
          }
        }
        lastY = curY;

        if (cursor) {
          cursor.style.opacity = g === "FIST" ? "0.35" : "1";
          cursor.style.transform = `translate(${curX}px, ${curY}px)`;
        }
        setHover(g === "FIST" ? null : interactive(curX, curY));

        // held gestures
        if (g === "OPEN_PALM" || g === "FIST") {
          if (holdKind !== g) {
            holdKind = g;
            holdStart = now;
          } else if (now - holdStart > 900 && now - lastTrigger > 3000) {
            lastTrigger = now;
            holdStart = now;
            if (g === "OPEN_PALM") cbs.current.onOpenPalm();
            else cbs.current.onFist();
          }
        } else {
          holdKind = "NONE";
        }
      };
      rafRef.current = requestAnimationFrame(loop);
    } catch (e) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      runningRef.current = false;
      setLoading(false);
      setActive(false);
      const msg = e instanceof Error ? e.message : String(e);
      setError(/denied|permission|NotAllowed/i.test(msg) ? "Camera permission denied." : `Hand tracking failed: ${msg}`);
    }
  }, [loading]);

  useEffect(() => () => stop(), [stop]);

  return { active, loading, error, gesture, videoRef, canvasRef, cursorRef, start, stop };
}
