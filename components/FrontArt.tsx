"use client";

import { useEffect, useRef } from "react";
import { paintSide } from "./versusArt";

/** Front layer, painted by the same code as the back layer so both register exactly. */
export default function FrontArt() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    let token = 0;
    const paint = async () => {
      const id = ++token;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (w < 2 || h < 2) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const off = document.createElement("canvas");
      off.width = Math.round(w * dpr); off.height = Math.round(h * dpr);
      const ctx = off.getContext("2d")!;
      ctx.setTransform(off.width / w, 0, 0, off.height / h, 0, 0);
      await paintSide(ctx, w, h, "front");
      if (id !== token) return; // a newer resize won
      canvas.width = off.width; canvas.height = off.height;
      canvas.getContext("2d")!.drawImage(off, 0, 0);
      // tell the loader the first frame is on screen
      (window as unknown as { __artReady?: boolean }).__artReady = true;
      dispatchEvent(new Event("art:ready"));
    };
    let t: ReturnType<typeof setTimeout>;
    const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(paint, 60); });
    ro.observe(canvas);
    paint();
    return () => { ro.disconnect(); clearTimeout(t); };
  }, []);
  return <canvas ref={ref} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} aria-hidden />;
}
