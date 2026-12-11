"use client";

import { useEffect, useRef } from "react";
import { simplex3, topoGLSL } from "./LiquidReveal/shaders";

const VERT = `
  attribute vec2 aPos;
  void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
  precision highp float;
  uniform vec2 uRes;      // CSS px
  uniform float uScale;   // device px per CSS px
  uniform float uClock;
  uniform vec4 uColor;    // rgb + opacity
  ${simplex3}
  ${topoGLSL}
  void main() {
    float ln = topo(gl_FragCoord.xy / uScale, uRes.y, uClock) * uColor.a;
    gl_FragColor = vec4(uColor.rgb * ln, ln); // premultiplied
  }
`;

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Slowly drifting topographic contour lines, screen-locked and transparent.
 * Uses the same field and clock as LiquidReveal's `contours`, so front and back lines register.
 */
export default function ContourField({ color, opacity, className }: { color: string; opacity: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const gl = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false });
    if (!gl) return;

    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const U = (n: string) => gl.getUniformLocation(prog, n);
    const uRes = U("uRes"), uScale = U("uScale"), uClock = U("uClock"), uColor = U("uColor");
    gl.uniform4f(uColor, ...rgb(color), opacity);

    // 1 device px per CSS px keeps the lines hairline-thin and the fill cheap
    const scale = 1;
    const resize = () => {
      const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, w, h);
      gl.uniform1f(uScale, scale);
    };
    const ro = new ResizeObserver(() => { resize(); draw(); });

    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    const draw = () => {
      gl.uniform1f(uClock, reduced.matches ? 0 : (performance.now() / 1000) % 100000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const loop = () => {
      draw();
      if (!reduced.matches) raf = requestAnimationFrame(loop);
    };
    resize();
    ro.observe(canvas);
    loop();
    const onMotion = () => { cancelAnimationFrame(raf); loop(); };
    reduced.addEventListener("change", onMotion);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      reduced.removeEventListener("change", onMotion);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [color, opacity]);

  return <canvas ref={ref} className={className} aria-hidden style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} />;
}
