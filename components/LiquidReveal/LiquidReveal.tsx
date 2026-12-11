"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import gsap from "gsap";
import Image from "next/image";
import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as THREE from "three";
import { BubbleField, type BubbleStyle } from "./BubbleField";
import { FluidSim } from "./FluidSim";
import { compositeFrag, quadVert } from "./shaders";
import styles from "./LiquidReveal.module.css";

export type LiquidRevealProps = {
  /**
   * Visible by default (a DOM image — also the no-WebGL fallback).
   * Optional: omit it and draw the front entirely with `frontLayer`.
   */
  frontSrc?: string;
  frontAlt?: string;
  /** Revealed through the liquid mask. Optional when `paintBack` draws the whole back layer. */
  backSrc?: string;
  /** Description of what the reveal shows, for screen readers. */
  backAlt: string;

  /** Mask radius in px. */
  size?: number;
  /** Edge softness, 0 = crisp ink, 1 = very soft. */
  feather?: number;
  /** Noise texture along the edge, 0..1. */
  grain?: number;
  /** Vorticity — how much the liquid curls into eddies. 0..60. */
  swirl?: number;
  /** Seconds for the mask to drain back after you stop / leave. */
  returnDuration?: number;
  /** Max parallax travel of the revealed image, in px. 0 disables. */
  parallax?: number;
  /** 0 = parallax follows instantly, 1 = heavy and floaty. */
  parallaxSmoothing?: number;
  /**
   * "back" (default): only the revealed image drifts — classic depth parallax.
   * "both": front and back drift together, so text/logos painted on both layers
   * stay perfectly registered while the whole scene still floats with the cursor.
   */
  parallaxTarget?: "back" | "both";
  /** Seconds of easing on the cursor itself. */
  pointerEase?: number;
  /** Neon glow around the ink edge, e.g. "#2BFF6E". Omit for no rim. */
  rimColor?: string;
  /** Thickness of the glow band (0.05–0.4). */
  rimWidth?: number;
  /** Glow strength, 0–1.5. */
  rimGlow?: number;
  /** Bright droplets inside the glow, 0–1. */
  sparkle?: number;
  /** Large, slow lobes on the outline (0–1). Makes blobs bulge instead of staying round. */
  wobble?: number;
  /**
   * Moving topographic contour lines behind the back art. The back layer is then painted
   * over `backdrop`; leave its background transparent (paintBack) so the lines show.
   */
  contours?: { backdrop: string; color: string; opacity: number };
  /** "fluid" (default): stable-fluids ink. "bubbles": circles spawn along the cursor path. */
  mode?: "fluid" | "bubbles";
  /** Bubbles mode only: "crisp" hard discs, or "goo" merging metaballs. */
  bubbleStyle?: BubbleStyle;
  /** >0 pixelates the mask into square blocks of this many px. */
  pixelate?: number;
  /** >0 renders the mask as halftone dots on a grid of this many px. */
  halftone?: number;
  /**
   * Ghost cursor that plays the reveal when nobody is interacting.
   * "touch" (recommended): only on devices without hover, where there's no cursor to discover it.
   */
  autoplay?: false | "touch" | "always";
  /** Where the ghost cursor circles, 0..1 from top-left (e.g. over the face). */
  autoplayCenter?: { x: number; y: number };
  /** object-position for both images, 0..1 from top-left. */
  focus?: { x: number; y: number };

  /**
   * Content that belongs to the FRONT layer (drawn on the base image, under the mask,
   * scaled with it). Gets covered by the liquid like the image does.
   */
  frontLayer?: ReactNode;
  /**
   * Paint extra content onto the BACK layer (2D canvas, CSS px, after the back image
   * has been drawn object-cover). Keep it stable (useCallback) — it re-runs on resize.
   */
  paintBack?: PaintBack;

  /** UI above the mask (nav, headings…). Stays readable and clickable. */
  children?: ReactNode;
  className?: string;
  priority?: boolean;
};

export type PaintBack = (
  ctx: CanvasRenderingContext2D,
  size: { width: number; height: number },
) => void | Promise<void>;

/** Draw an image object-fit: cover with object-position = focus (matches CSS exactly). */
export function drawCover(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource & { width: number; height: number },
  w: number,
  h: number,
  focus = { x: 0.5, y: 0.5 },
) {
  const s = Math.max(w / img.width, h / img.height);
  const dw = img.width * s, dh = img.height * s;
  ctx.drawImage(img, (w - dw) * focus.x, (h - dh) * focus.y, dw, dh);
}

/** Mutable interaction state shared between DOM handlers (GSAP) and the render loop. */
type Live = {
  inside: boolean;
  sx: number; sy: number;          // smoothed pointer, UV (y up)
  lastX: number; lastY: number;    // previous frame's smoothed pointer
  progress: number;                // 0..1 hover expansion
  px: number; py: number;          // smoothed parallax offset, UV
  w: number; h: number;            // container size, px
};

export default function LiquidReveal({
  frontSrc,
  frontAlt,
  backSrc,
  backAlt,
  size = 94,
  feather = 0.02,
  grain = 0.45,
  swirl = 4,
  returnDuration = 2.05,
  parallax = 6,
  parallaxSmoothing = 0.18,
  parallaxTarget = "back",
  rimColor,
  rimWidth = 0.2,
  rimGlow = 1,
  sparkle = 0.5,
  wobble = 0,
  contours,
  mode = "fluid",
  bubbleStyle = "crisp",
  pixelate = 0,
  halftone = 0,
  autoplay = false,
  autoplayCenter = { x: 0.5, y: 0.5 },
  pointerEase = 0.15,
  focus = { x: 0.5, y: 0.3 },
  frontLayer,
  paintBack,
  children,
  className,
  priority,
}: LiquidRevealProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const frontRef = useRef<HTMLDivElement>(null);
  const [reduced, setReduced] = useState(false);
  const [webgl, setWebgl] = useState(true);

  const live = useRef<Live>({
    inside: false, sx: .5, sy: .5, lastX: .5, lastY: .5, progress: 0, px: 0, py: 0, w: 1, h: 1,
  });

  // Settings the render loop reads every frame (no re-render needed when sliders move)
  const rim = { color: hexToRgb(rimColor), width: rimWidth, glow: rimColor ? rimGlow : 0, sparkle };
  const look = { wobble, mode, bubbleStyle, pixelate, halftone };
  const topo = contours
    ? { on: 1, backdrop: hexToRgb(contours.backdrop), color: hexToRgb(contours.color), opacity: contours.opacity }
    : { on: 0, backdrop: [0, 0, 0] as [number, number, number], color: [0, 0, 0] as [number, number, number], opacity: 0 };
  const settings = useRef({ size, feather, grain, swirl, returnDuration, parallax, focus, reduced, rim, look, topo });
  settings.current = { size, feather, grain, swirl, returnDuration, parallax, focus, reduced, rim, look, topo };

  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  // Zoom the front image by the same amount the shader zooms the back one, so they stay registered.
  const zoomFor = (w: number, h: number, amt: number) =>
    1 / Math.max(0.5, 1 - (2 * amt) / Math.max(1, Math.min(w, h)));

  /* ── Pointer + GSAP easing ── */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const L = live.current;

    const measure = () => {
      const r = root.getBoundingClientRect();
      L.w = r.width; L.h = r.height;
      if (frontRef.current) {
        gsap.set(frontRef.current, { scale: zoomFor(L.w, L.h, settings.current.parallax) });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);

    const ease = settings.current.reduced ? 0.0001 : pointerEase;
    const toX = gsap.quickTo(L, "sx", { duration: ease, ease: "power3.out" });
    const toY = gsap.quickTo(L, "sy", { duration: ease, ease: "power3.out" });
    const pDur = 0.05 + parallaxSmoothing * 1.1;
    const toPX = gsap.quickTo(L, "px", { duration: pDur, ease: "power2.out" });
    const toPY = gsap.quickTo(L, "py", { duration: pDur, ease: "power2.out" });

    const uv = (e: PointerEvent) => {
      const r = root.getBoundingClientRect();
      return {
        x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
        y: Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height)),
      };
    };

    const setParallax = (x: number, y: number) => {
      const amt = settings.current.parallax;
      // revealed image drifts opposite to the cursor
      toPX((-(x - 0.5) * 2 * amt) / Math.max(1, L.w));
      toPY((-(y - 0.5) * 2 * amt) / Math.max(1, L.h));
    };

    const enterAt = (p: { x: number; y: number }) => {
      // Start exactly where the pointer entered — no glide in from the last position,
      // and no velocity spike from a stale "last" point.
      toX(p.x, p.x); toY(p.y, p.y);
      L.sx = L.lastX = p.x;
      L.sy = L.lastY = p.y;
      L.inside = true;
      gsap.to(L, { progress: 1, duration: 0.8, ease: "expo.out", overwrite: "auto" });
      setParallax(p.x, p.y);
    };

    /* Ghost cursor (autoplay) — real input always wins */
    let lastUser = performance.now();
    let ghosting = false, ghostStart = 0, ghostEnd = -1e9, raf = 0;
    const touchOnly = matchMedia("(hover: none)").matches;
    const wantGhost = autoplay === "always" || (autoplay === "touch" && touchOnly);
    const ghostAt = (t: number) => {
      const amp = 0.24 * Math.min(L.w, L.h);
      const cx = autoplayCenter.x * L.w + Math.sin(t * 2.2) * amp;
      const cy = autoplayCenter.y * L.h + Math.sin(t * 4.4) * amp * 0.4;
      return { x: cx / Math.max(1, L.w), y: 1 - cy / Math.max(1, L.h) };
    };
    const ghostLoop = (now: number) => {
      raf = requestAnimationFrame(ghostLoop);
      if (settings.current.reduced || document.hidden) return;
      if (!ghosting) {
        if (!L.inside && now - lastUser > 2200 && now - ghostEnd > 2400) {
          ghosting = true; ghostStart = now;
          enterAt(ghostAt(0));
        }
        return;
      }
      const t = (now - ghostStart) / 1000;
      if (t > 2.8) { ghosting = false; ghostEnd = now; onLeave(); return; }
      const p = ghostAt(t);
      toX(p.x); toY(p.y);
      setParallax(p.x, p.y);
    };
    if (wantGhost) raf = requestAnimationFrame(ghostLoop);
    const userInput = () => { lastUser = performance.now(); if (ghosting) { ghosting = false; ghostEnd = lastUser; } };

    const onEnter = (e: PointerEvent) => { userInput(); enterAt(uv(e)); };
    const onMove = (e: PointerEvent) => {
      userInput();
      if (!L.inside) { enterAt(uv(e)); return; }
      const p = uv(e);
      toX(p.x); toY(p.y);
      setParallax(p.x, p.y);
    };
    const onUserLeave = () => { userInput(); onLeave(); };
    const onLeave = () => {
      L.inside = false;
      gsap.to(L, {
        progress: 0,
        duration: settings.current.returnDuration,
        ease: "power2.inOut",
        overwrite: "auto", // only replaces the progress tween — the pointer quickTo's keep running
      });
      toPX(0); toPY(0);
    };

    root.addEventListener("pointerenter", onEnter);
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerleave", onUserLeave);
    root.addEventListener("pointercancel", onUserLeave);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
      root.removeEventListener("pointerenter", onEnter);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onUserLeave);
      root.removeEventListener("pointercancel", onUserLeave);
      gsap.killTweensOf(L);
    };
  }, [pointerEase, parallaxSmoothing, autoplay, autoplayCenter.x, autoplayCenter.y]); // eslint-disable-line react-hooks/exhaustive-deps

  // "both": move the front layer by the same offset the shader applies to the back.
  // The shader samples at (uv-0.5)/zoom + 0.5 - p, so content shifts by p*zoom (y is flipped).
  useEffect(() => {
    if (parallaxTarget !== "both") return;
    const L = live.current;
    const el = frontRef.current;
    if (!el) return;
    const tick = () => {
      const z = zoomFor(L.w, L.h, settings.current.parallax);
      gsap.set(el, { x: L.px * z * L.w, y: -L.py * z * L.h, scale: z });
    };
    gsap.ticker.add(tick);
    return () => { gsap.ticker.remove(tick); gsap.set(el, { x: 0, y: 0 }); };
  }, [parallaxTarget]);

  // keep the front zoom in sync when the parallax amount changes
  useEffect(() => {
    const L = live.current;
    if (frontRef.current) gsap.set(frontRef.current, { scale: zoomFor(L.w, L.h, parallax) });
  }, [parallax]);

  const objectPosition = `${focus.x * 100}% ${focus.y * 100}%`;

  return (
    <div ref={rootRef} className={`${styles.root} ${className ?? ""}`}>
      <div ref={frontRef} className={styles.front}>
        {frontSrc && (
          <Image
            src={frontSrc}
            alt={frontAlt ?? ""}
            fill
            priority={priority}
            sizes="100vw"
            style={{ objectFit: "cover", objectPosition }}
          />
        )}
        {frontLayer}
      </div>

      {webgl && (
        <Canvas
          className={styles.canvas}
          aria-hidden
          flat
          linear
          dpr={[1, 2]}
          gl={{ alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: "high-performance" }}
          onCreated={({ gl }) => {
            if (!gl.capabilities.isWebGL2) setWebgl(false);
          }}
          fallback={null}
        >
          <LiquidLayer backSrc={backSrc} paintBack={paintBack} live={live} settings={settings} />
        </Canvas>
      )}

      <span className={styles.srOnly}>Hover the image to reveal: {backAlt}</span>

      {children && <div className={styles.overlay}>{children}</div>}
    </div>
  );
}

/* ───────────────────────── WebGL layer ───────────────────────── */

type Settings = {
  size: number; feather: number; grain: number; swirl: number;
  returnDuration: number; parallax: number; focus: { x: number; y: number }; reduced: boolean;
  rim: { color: [number, number, number]; width: number; glow: number; sparkle: number };
  look: { wobble: number; mode: "fluid" | "bubbles"; bubbleStyle: BubbleStyle; pixelate: number; halftone: number };
  topo: { on: number; backdrop: [number, number, number]; color: [number, number, number]; opacity: number };
};

/** "#2BFF6E" → [r,g,b] in 0..1, untouched by three's colour management (the shader outputs sRGB as-is). */
function hexToRgb(hex?: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function LiquidLayer({
  backSrc,
  paintBack,
  live,
  settings,
}: {
  backSrc?: string;
  paintBack?: PaintBack;
  live: React.RefObject<Live>;
  settings: React.RefObject<Settings>;
}) {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);

  const sim = useMemo(() => new FluidSim(gl, size.width, size.height), [gl]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => sim.dispose(), [sim]);
  useEffect(() => { sim.resize(size.width, size.height); }, [sim, size.width, size.height]);
  const bubbles = useMemo(() => new BubbleField(size.width, size.height), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => bubbles.dispose(), [bubbles]);
  useEffect(() => { bubbles.resize(size.width, size.height); }, [bubbles, size.width, size.height]);

  const { scene, camera, material } = useMemo(() => {
    const material = new THREE.ShaderMaterial({
      vertexShader: quadVert,
      fragmentShader: compositeFrag,
      uniforms: {
        uDensity: { value: null },
        uImage: { value: null },
        uImageAspect: { value: 1 },
        uAspect: { value: 1 },
        uFocus: { value: new THREE.Vector2(0.5, 0.3) },
        uParallax: { value: new THREE.Vector2() },
        uZoom: { value: 1 },
        uProgress: { value: 0 },
        uFeather: { value: 0.3 },
        uGrain: { value: 0.4 },
        uTime: { value: 0 },
        uRimColor: { value: new THREE.Vector3() },
        uRimWidth: { value: 0.2 },
        uRimGlow: { value: 0 },
        uSparkle: { value: 0 },
        uWobble: { value: 0 },
        uRes: { value: new THREE.Vector2(1, 1) },
        uPixel: { value: 0 },
        uHalftone: { value: 0 },
        uClock: { value: 0 },
        uTopoOn: { value: 0 },
        uBackdrop: { value: new THREE.Vector3() },
        uTopo: { value: new THREE.Vector4() },
      },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    return { scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), material };
  }, []);

  // The back layer is composed on a 2D canvas at container size: the back image
  // (object-cover, same focus as the DOM front) + whatever paintBack adds on top.
  const [backImg, setBackImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!backSrc) return;
    let alive = true;
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => alive && setBackImg(img);
    img.src = backSrc;
    return () => { alive = false; };
  }, [backSrc]);

  useEffect(() => {
    if ((backSrc && !backImg) || size.width < 2 || size.height < 2) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.min(4096, Math.round(size.width * dpr));
      const ch = Math.min(4096, Math.round(size.height * dpr));
      const canvas = document.createElement("canvas");
      canvas.width = cw; canvas.height = ch;
      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(cw / size.width, 0, 0, ch / size.height, 0, 0);
      if (backImg) drawCover(ctx, backImg, size.width, size.height, settings.current!.focus);
      if (paintBack) await paintBack(ctx, { width: size.width, height: size.height });
      if (cancelled) return;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.NoColorSpace; // sample as-is so it matches the DOM
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      const prev = material.uniforms.uImage.value as THREE.Texture | null;
      material.uniforms.uImage.value = tex;
      // texture is already container-shaped, so the shader's cover math is identity
      material.uniforms.uImageAspect.value = size.width / size.height;
      prev?.dispose();
    }, 60); // small debounce for live resizing
    return () => { cancelled = true; clearTimeout(t); };
  }, [backSrc, backImg, paintBack, size.width, size.height, material, settings]);

  useEffect(() => () => {
    (material.uniforms.uImage.value as THREE.Texture | null)?.dispose();
  }, [material]);

  const idle = useRef(true);

  // priority 1 → we own rendering for this canvas
  useFrame((state, delta) => {
    const L = live.current!;
    const S = settings.current!;
    const dt = Math.min(delta, 1 / 20);
    const u = material.uniforms;

    // velocity from the eased pointer — real frame time (not the clamped dt),
    // capped so a slow frame can't fling the ink across the screen
    const realDt = Math.max(delta, 1e-3);
    let vx = (L.sx - L.lastX) / realDt;
    let vy = (L.sy - L.lastY) / realDt;
    const vmax = 2.5, vlen = Math.hypot(vx, vy);
    if (vlen > vmax) { vx *= vmax / vlen; vy *= vmax / vlen; }
    L.lastX = L.sx; L.lastY = L.sy;

    const isBubbles = S.look.mode === "bubbles";
    const active = L.inside || (isBubbles ? bubbles.alive : L.progress > 0.001);
    if (!active || !u.uImage.value) {
      if (!idle.current) {
        sim.clear();
        bubbles.clear();
        gl.setRenderTarget(null);
        gl.setClearColor(0x000000, 0);
        gl.clear();
        idle.current = true;
      }
      return;
    }
    idle.current = false;

    const h = Math.max(1, L.h);
    if (isBubbles) {
      bubbles.step({
        now: performance.now(),
        dt,
        point: L.inside ? { x: L.sx, y: L.sy } : null,
        size: S.size,
        returnDuration: S.reduced ? Math.min(S.returnDuration, 0.35) : S.returnDuration,
        style: S.look.bubbleStyle,
      });
    } else sim.step({
      dt,
      point: L.inside ? { x: L.sx, y: L.sy } : null,
      velocity: S.reduced ? { x: 0, y: 0 } : { x: vx, y: vy },
      radius: S.size / h,
      strength: 1.4,
      swirl: S.reduced ? 0 : S.swirl,
      returnDuration: S.reduced ? Math.min(S.returnDuration, 0.35) : S.returnDuration,
    });

    u.uDensity.value = isBubbles ? bubbles.texture : sim.density;
    u.uAspect.value = L.w / h;
    u.uFocus.value.set(S.focus.x, S.focus.y);
    u.uParallax.value.set(L.px, L.py);
    u.uZoom.value = 1 / Math.max(0.5, 1 - (2 * S.parallax) / Math.max(1, Math.min(L.w, L.h)));
    // bubbles carry their own grow/shrink, so they ignore the hover-expansion tween
    u.uProgress.value = isBubbles ? 1 : L.progress;
    u.uFeather.value = S.feather;
    u.uGrain.value = S.grain;
    u.uTime.value = state.clock.elapsedTime;
    u.uRimColor.value.set(...S.rim.color);
    u.uRimWidth.value = S.rim.width;
    u.uRimGlow.value = S.rim.glow;
    u.uSparkle.value = S.reduced ? 0 : S.rim.sparkle;
    u.uWobble.value = S.reduced ? 0 : S.look.wobble;
    u.uRes.value.set(Math.max(1, L.w), h);
    u.uPixel.value = S.look.pixelate;
    u.uHalftone.value = S.look.halftone;
    u.uClock.value = S.reduced ? 0 : (performance.now() / 1000) % 100000;
    u.uTopoOn.value = S.topo.on;
    u.uBackdrop.value.set(...S.topo.backdrop);
    u.uTopo.value.set(...S.topo.color, S.topo.opacity);

    gl.setRenderTarget(null);
    gl.setClearColor(0x000000, 0);
    gl.clear();
    gl.render(scene, camera);
  }, 1);

  return null;
}
