/**
 * GLSL for the liquid reveal.
 *
 * The mask is a small, half-resolution 2D fluid simulation (stable fluids):
 *   splat → curl → vorticity → divergence → pressure (Jacobi) → gradient → advect
 * Its density field is the mask. The composite pass shapes that density with
 * animated simplex noise for organic, grainy, feathered edges, then draws the
 * back image object-cover'd inside it.
 *
 * Velocity is stored in UV units per second, density in .r.
 */

export const quadVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** Gaussian splat. Distances measured in container-height units so blobs stay round. */
export const splatFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uTarget;
  uniform vec2 uPoint;
  uniform float uAspect;   // width / height
  uniform float uRadius;   // in height units
  uniform vec3 uValue;     // what to add (velocity xy, or density in x)
  uniform float uMode;     // 0 = additive (velocity), 1 = max (density)
  void main() {
    vec2 d = vUv - uPoint;
    d.x *= uAspect;
    float g = exp(-dot(d, d) / (uRadius * uRadius));
    vec4 base = texture2D(uTarget, vUv);
    if (uMode < 0.5) {
      gl_FragColor = vec4(base.xyz + g * uValue, 1.0);
    } else {
      // max() keeps the blob under a resting cursor from over-saturating,
      // so the visible radius tracks the "size" control 1:1.
      float d0 = base.x;
      gl_FragColor = vec4(max(d0, g * uValue.x), 0.0, 0.0, 1.0);
    }
  }
`;

export const curlFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uVelocity;
  uniform vec2 uTexel;
  void main() {
    float L = texture2D(uVelocity, vUv - vec2(uTexel.x, 0.0)).y;
    float R = texture2D(uVelocity, vUv + vec2(uTexel.x, 0.0)).y;
    float T = texture2D(uVelocity, vUv + vec2(0.0, uTexel.y)).x;
    float B = texture2D(uVelocity, vUv - vec2(0.0, uTexel.y)).x;
    gl_FragColor = vec4(0.5 * ((R - L) - (T - B)), 0.0, 0.0, 1.0);
  }
`;

/** Vorticity confinement: pushes energy back into small eddies → the swirl. */
export const vorticityFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uVelocity;
  uniform sampler2D uCurl;
  uniform vec2 uTexel;
  uniform float uSwirl;
  uniform float uDt;
  void main() {
    float L = texture2D(uCurl, vUv - vec2(uTexel.x, 0.0)).x;
    float R = texture2D(uCurl, vUv + vec2(uTexel.x, 0.0)).x;
    float T = texture2D(uCurl, vUv + vec2(0.0, uTexel.y)).x;
    float B = texture2D(uCurl, vUv - vec2(0.0, uTexel.y)).x;
    float C = texture2D(uCurl, vUv).x;
    vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
    force /= length(force) + 1e-4;
    force *= uSwirl * C;
    force.y *= -1.0;
    vec2 vel = texture2D(uVelocity, vUv).xy + force * uDt;
    vel = clamp(vel, -4.0, 4.0);
    gl_FragColor = vec4(vel, 0.0, 1.0);
  }
`;

export const divergenceFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uVelocity;
  uniform vec2 uTexel;
  void main() {
    float L = texture2D(uVelocity, vUv - vec2(uTexel.x, 0.0)).x;
    float R = texture2D(uVelocity, vUv + vec2(uTexel.x, 0.0)).x;
    float T = texture2D(uVelocity, vUv + vec2(0.0, uTexel.y)).y;
    float B = texture2D(uVelocity, vUv - vec2(0.0, uTexel.y)).y;
    // closed boundaries: reflect velocity at the edges
    vec2 C = texture2D(uVelocity, vUv).xy;
    if (vUv.x - uTexel.x < 0.0) L = -C.x;
    if (vUv.x + uTexel.x > 1.0) R = -C.x;
    if (vUv.y + uTexel.y > 1.0) T = -C.y;
    if (vUv.y - uTexel.y < 0.0) B = -C.y;
    gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
  }
`;

/** Scales the previous pressure (warm start), so the solve converges in fewer iterations. */
export const scaleFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uTexture;
  uniform float uValue;
  void main() { gl_FragColor = uValue * texture2D(uTexture, vUv); }
`;

export const pressureFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uPressure;
  uniform sampler2D uDivergence;
  uniform vec2 uTexel;
  void main() {
    float L = texture2D(uPressure, vUv - vec2(uTexel.x, 0.0)).x;
    float R = texture2D(uPressure, vUv + vec2(uTexel.x, 0.0)).x;
    float T = texture2D(uPressure, vUv + vec2(0.0, uTexel.y)).x;
    float B = texture2D(uPressure, vUv - vec2(0.0, uTexel.y)).x;
    float div = texture2D(uDivergence, vUv).x;
    gl_FragColor = vec4((L + R + B + T - div) * 0.25, 0.0, 0.0, 1.0);
  }
`;

export const gradientFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uPressure;
  uniform sampler2D uVelocity;
  uniform vec2 uTexel;
  void main() {
    float L = texture2D(uPressure, vUv - vec2(uTexel.x, 0.0)).x;
    float R = texture2D(uPressure, vUv + vec2(uTexel.x, 0.0)).x;
    float T = texture2D(uPressure, vUv + vec2(0.0, uTexel.y)).x;
    float B = texture2D(uPressure, vUv - vec2(0.0, uTexel.y)).x;
    vec2 vel = texture2D(uVelocity, vUv).xy - vec2(R - L, T - B);
    gl_FragColor = vec4(vel, 0.0, 1.0);
  }
`;

/** Semi-Lagrangian advection with per-frame dissipation. */
export const advectFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uVelocity;
  uniform sampler2D uSource;
  uniform float uDt;
  uniform float uDissipation;
  void main() {
    vec2 coord = vUv - uDt * texture2D(uVelocity, vUv).xy;
    gl_FragColor = uDissipation * texture2D(uSource, coord);
  }
`;

/**
 * Topographic contour lines of a slowly drifting noise field.
 * topo(px, h, t): px = position in CSS px, h = container height in px, t = seconds.
 * Returns line coverage 0..1, ~1px wide at any zoom (distance measured in px via the field's slope).
 */
export const topoGLSL = /* glsl */ `
  float topoField(vec2 q, float t) {
    return snoise(vec3(q * 0.62, t * 0.05)) + 0.45 * snoise(vec3(q * 1.25 + 9.2, t * 0.075 + 3.0));
  }
  float topo(vec2 px, float h, float t) {
    const float LEVELS = 6.0;
    vec2 q = px / h;
    float e = 1.0 / h;
    float v  = topoField(q, t) * LEVELS;
    float vx = topoField(q + vec2(e, 0.0), t) * LEVELS;
    float vy = topoField(q + vec2(0.0, e), t) * LEVELS;
    float slope = max(length(vec2(vx - v, vy - v)), 1e-4); // level change per px
    float f = fract(v);
    float d = min(f, 1.0 - f) / slope;                     // px to the nearest line
    return 1.0 - smoothstep(0.35, 1.15, d);
  }
`;

export const simplex3 = /* glsl */ `
  // 3D simplex noise — Ian McEwan, Ashima Arts (MIT)
  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;
    i = mod289(i);
    vec4 p = permute(permute(permute(
      i.z + vec4(0.0, i1.z, i2.z, 1.0)) +
      i.y + vec4(0.0, i1.y, i2.y, 1.0)) +
      i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 0.142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }
`;

/**
 * Composite: back image (object-cover + focus + parallax) shown where the
 * noise-shaped density crosses the threshold. Output is premultiplied.
 */
export const compositeFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uDensity;
  uniform sampler2D uImage;
  uniform float uImageAspect;
  uniform float uAspect;        // container w/h
  uniform vec2 uFocus;          // object-position, 0..1 from top-left
  uniform vec2 uParallax;       // current offset, in container UV
  uniform float uZoom;          // >= 1, leaves room for parallax travel
  uniform float uProgress;      // 0..1 hover expansion
  uniform float uFeather;       // 0..1
  uniform float uGrain;         // 0..1
  uniform float uTime;
  uniform vec3 uRimColor;       // glow colour (sRGB 0..1)
  uniform float uRimWidth;      // width of the glow band, in density units
  uniform float uRimGlow;       // 0 = no rim
  uniform float uSparkle;       // 0..1 droplets in the glow
  uniform float uWobble;        // 0..1 large slow lobes on the outline
  uniform vec2 uRes;            // container size, px
  uniform float uPixel;         // >0: pixelate the mask into blocks this many px wide
  uniform float uHalftone;      // >0: halftone-dot mask, cell size in px
  uniform float uClock;         // wall-clock seconds (shared with the front ContourField)
  uniform float uTopoOn;        // 1: back layer is drawn over a backdrop with moving contour lines
  uniform vec3 uBackdrop;       // colour under the back layer's transparent parts
  uniform vec4 uTopo;           // contour line colour (rgb) + opacity (a)

  ${simplex3}
  ${topoGLSL}

  vec2 coverUv(vec2 uv) {
    // zoom around centre, then parallax, then object-fit: cover with object-position
    uv = (uv - 0.5) / uZoom + 0.5 - uParallax;
    vec2 visible = vec2(1.0);
    if (uImageAspect > uAspect) visible.x = uAspect / uImageAspect;
    else visible.y = uImageAspect / uAspect;
    vec2 offset = (1.0 - visible) * vec2(uFocus.x, 1.0 - uFocus.y);
    return uv * visible + offset;
  }

  void main() {
    // Where the mask is sampled. Pixel / halftone modes snap it to a grid.
    vec2 suv = vUv;
    vec2 hlocal = vec2(0.0);
    if (uPixel > 0.0) {
      vec2 cell = uPixel / uRes;
      suv = (floor(vUv / cell) + 0.5) * cell;
    }
    if (uHalftone > 0.0) {
      vec2 cell = uHalftone / uRes;
      vec2 id = floor(vUv / cell);
      suv = (id + 0.5) * cell;
      hlocal = (vUv / cell - id) - 0.5;   // -0.5..0.5 inside the cell
    }

    // Warp where we read the density with slow noise: edges ripple like ink.
    vec2 p = suv * vec2(uAspect, 1.0);
    float t = uTime * 0.35;
    // two scales of slow warp: big lobes (organic, blobby outline) + a finer ripple
    vec2 warp = vec2(
      snoise(vec3(p * 2.2, t)),
      snoise(vec3(p * 2.2 + 17.3, t))
    ) * 0.012 * (0.4 + uGrain);
    warp += vec2(
      snoise(vec3(p * 0.9 + 3.1, t * 0.6)),
      snoise(vec3(p * 0.9 + 41.7, t * 0.6))
    ) * 0.035 * uWobble;
    float density = texture2D(uDensity, suv + warp).x * uProgress;

    // Fine grain along the edge.
    float fine = snoise(vec3(p * mix(6.0, 26.0, uGrain), t * 2.0));
    float field = density + fine * uGrain * 0.22;

    float f = mix(0.01, 0.34, uFeather * uFeather);
    float mask = smoothstep(0.5 - f, 0.5 + f, field);

    if (uHalftone > 0.0) {
      // dot radius grows with density: sparse dots at the edge, solid in the middle
      float level = clamp((field - 0.18) / 0.62, 0.0, 1.0);
      float r = level * 0.74;
      mask = (1.0 - smoothstep(r - 0.05, r + 0.05, length(hlocal))) * step(0.001, level);
      if (level > 0.995) mask = 1.0;
    }

    // Rim: a glow band just OUTSIDE the ink edge, and a darker meniscus just inside it.
    // Measured in screen pixels from the edge (density / its slope), so the band keeps
    // the same width on fresh strokes, fading trails and resting blobs alike.
    float outer = 0.0;
    float inner = 0.0;
    if (uRimGlow > 0.001) {
      vec2 sx = vec2(2.0 / uRes.x, 0.0), sy = vec2(0.0, 2.0 / uRes.y);
      vec2 grad = vec2(
        texture2D(uDensity, suv + warp + sx).x - texture2D(uDensity, suv + warp - sx).x,
        texture2D(uDensity, suv + warp + sy).x - texture2D(uDensity, suv + warp - sy).x
      ) * uProgress / 4.0;                       // density change per px
      float slope = max(length(grad), 2e-4);
      float distPx = (0.5 - field) / slope;      // + outside the edge, - inside
      float rimPx = mix(4.0, 60.0, clamp(uRimWidth, 0.0, 1.0));
      outer = (1.0 - smoothstep(0.0, rimPx, distPx)) * step(0.0, distPx) * (1.0 - mask);
      inner = mask * (1.0 - smoothstep(0.0, rimPx * 0.6, -distPx));
    }

    if (mask < 0.002 && outer < 0.002) { gl_FragColor = vec4(0.0); return; }

    vec4 img = texture2D(uImage, coverUv(vUv));
    if (uTopoOn > 0.5) {
      // screen-locked contour lines under the back art (lines up with the front's ContourField)
      float ln = topo(vUv * uRes, uRes.y, uClock) * uTopo.a;
      vec3 bd = mix(uBackdrop, uTopo.rgb, ln);
      img = vec4(mix(bd, img.rgb, img.a), 1.0);
    }

    // inside: darken toward the edge, with a hairline of light right at it
    vec3 colIn = img.rgb * (1.0 - 0.5 * inner * step(0.001, uRimGlow));
    colIn += uRimColor * pow(inner, 4.0) * 0.6 * uRimGlow;
    float aIn = img.a * mask;

    // outside: neon halo that runs white-hot at the edge and fades out
    float o = outer * (0.55 + 0.45 * outer); // long soft tail, bright near the edge
    vec3 hot = mix(uRimColor, vec3(0.86, 1.0, 0.9), pow(outer, 6.0));
    float spark = smoothstep(0.72, 0.9, snoise(vec3(p * 95.0, uTime * 0.6))) * smoothstep(0.05, 0.45, outer) * uSparkle;
    float aOut = clamp(o * uRimGlow + spark, 0.0, 1.0) * (1.0 - aIn);
    vec3 colOut = mix(hot, vec3(1.0), spark);

    float a = aIn + aOut;
    gl_FragColor = vec4(colIn * aIn + colOut * aOut, a);
  }
`;
