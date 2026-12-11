/**
 * Paints one full layer of the hero. The front (DOM canvas) and the back
 * (WebGL texture) both go through here, so every element registers exactly
 * and the liquid swaps them in place:
 *
 *   front: Iron Man render · arc-reactor badge · "IRON MAN"
 *   back:  Doom render     · Doom crest        · "DOOM"
 */

export type Side = "front" | "back";

export const BACKDROP = "#F0EFF4"; // front: matches the Iron Man render's studio backdrop
export const DOOM_GREEN = "#0E2417"; // back: Doom's world
const IMAGE_RATIO = 1626 / 970;

const ART = {
  front: {
    image: "/images/front.png",
    badge: "/images/logo-arc.png",
    // the arc-reactor art sits on a red square; its gold ring is 81.1% of the width
    badgeDiameter: 0.811,
    badgeFill: "#C62B29",
    eyebrow: "MARK LXXXV · STARK INDUSTRIES",
    name: "IRON MAN",
    color: "#B3201C",
    accent: "#B3201C",
    // right-side bio — swaps with the back layer's in the same spot
    bioEyebrow: "ANTHONY E. STARK",
    bio: "Genius inventor and heir to Stark Industries. Captured and wounded, he built his first suit to escape, and never stopped building. Every armor an upgrade, every upgrade a second chance.",
    bioColor: "rgba(28, 20, 20, .72)",
  },
  back: {
    image: "/images/back-cutout.png", // white backdrop removed (edge flood-fill)
    badge: "/images/logo-doom.png",
    // the crest is a transparent PNG; its ring spans 97.4% of the width
    badgeDiameter: 0.974,
    badgeFill: "#0B1F0E",
    eyebrow: "LATVERIA · SOVEREIGN",
    name: "DR. DOOM",
    color: "#E4F1E8",
    accent: "#5FD38D",
    bioEyebrow: "VICTOR VON DOOM",
    bio: "Scientist, sorcerer and absolute monarch of Latveria. Scarred by his own failed experiment, he forged a mask of iron and swore no one would see his face again. Doom bows to no one.",
    bioColor: "rgba(228, 241, 232, .8)",
  },
} as const;

const cache = new Map<string, Promise<HTMLImageElement>>();
function load(src: string) {
  if (!cache.has(src)) {
    cache.set(
      src,
      new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = rej;
        img.src = src;
      }),
    );
  }
  return cache.get(src)!;
}

function cssFont(variable: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(variable).trim() || fallback;
}

/** Shared geometry, in CSS px. */
export function layout(w: number, h: number) {
  const mobile = w < 760;
  const portrait = w / h < 1;
  // Image frame, bottom-anchored.
  //  landscape: 70% of the height at the renders' own ratio (whole image visible)
  //  portrait:  full width, ~2/3 of the height, image cropped around the head
  let fw: number, fh: number;
  if (portrait) {
    fw = w;
    fh = Math.min(h * 0.66, w * 1.7);
  } else {
    fh = Math.min(h * 0.7, w / IMAGE_RATIO);
    fw = fh * IMAGE_RATIO;
  }
  const margin = Math.max(20, Math.min(56, w * 0.035));
  const badge = mobile ? 52 : Math.max(64, Math.min(104, h * 0.105));
  const nameSize = mobile ? Math.min(64, w * 0.15) : Math.max(64, Math.min(150, w * 0.085));
  // phones get extra breathing room above the lockup (clears the status bar / notch area)
  const top = mobile ? Math.max(56, h * 0.07) : margin;
  return {
    frame: { x: (w - fw) / 2, y: h - fh, w: fw, h: fh },
    margin,
    badge,
    badgeCx: margin + badge / 2,
    badgeCy: top + badge / 2,
    eyebrowY: top + badge + (mobile ? 22 : 30),
    nameSize,
    // right-side bio column; phones have no room beside the lockup
    bio: mobile ? null : {
      right: w - margin,
      width: Math.min(340, Math.max(240, w * 0.22)),
      eyebrowY: top + badge + 30,
    },
    nameBaseline: top + badge + (mobile ? 22 : 30) + 14 + nameSize * 0.86,
  };
}

export async function paintSide(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  side: Side,
  opts: { transparentBack?: boolean } = {},
) {
  const a = ART[side];
  const display = cssFont("--font-display", "Impact, sans-serif");
  const mono = cssFont("--font-mono", "ui-monospace, monospace");
  const sans = cssFont("--font-sans", "system-ui, sans-serif");
  const [img, badge] = await Promise.all([
    load(a.image),
    load(a.badge),
    document.fonts?.load(`400 100px ${display}`).catch(() => {}),
    document.fonts?.load(`500 12px ${mono}`).catch(() => {}),
    document.fonts?.load(`400 14px ${sans}`).catch(() => {}),
  ]);
  const L = layout(w, h);

  // ── Backdrop. The back layer must be opaque so the liquid fully hides the front's text/badge.
  // With transparentBack the reveal shader lays DOOM_GREEN + contour lines underneath instead.
  if (side === "back") {
    if (!opts.transparentBack) {
      ctx.fillStyle = DOOM_GREEN;
      ctx.fillRect(0, 0, w, h);
    }
    // soft glow behind the figure so the dark world still has depth
    const g = ctx.createRadialGradient(w / 2, L.frame.y + L.frame.h * 0.42, 0, w / 2, L.frame.y + L.frame.h * 0.42, Math.max(w, h) * 0.6);
    g.addColorStop(0, "rgba(46,110,72,.55)");
    g.addColorStop(1, "rgba(46,110,72,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // ── Image frame with feathered top/side edges (same math on both layers)
  {
    const tr = ctx.getTransform();
    const sx = tr.a, sy = tr.d;
    const off = document.createElement("canvas");
    off.width = Math.max(1, Math.round(L.frame.w * sx));
    off.height = Math.max(1, Math.round(L.frame.h * sy));
    const o = off.getContext("2d")!;
    // object-fit: cover inside the frame, anchored near the top so the head stays in
    const s = Math.max(off.width / img.width, off.height / img.height);
    const dw = img.width * s, dh = img.height * s;
    o.drawImage(img, (off.width - dw) * 0.5, (off.height - dh) * 0.12, dw, dh);
    o.globalCompositeOperation = "destination-in";
    const gx = o.createLinearGradient(0, 0, off.width, 0);
    gx.addColorStop(0, "rgba(0,0,0,0)");
    const side = L.frame.w >= w - 1 ? 0.04 : 0.07; // full-width frame: lighter side fade
    gx.addColorStop(side, "#000");
    gx.addColorStop(1 - side, "#000");
    gx.addColorStop(1, "rgba(0,0,0,0)");
    o.fillStyle = gx;
    o.fillRect(0, 0, off.width, off.height);
    const gy = o.createLinearGradient(0, 0, 0, off.height);
    gy.addColorStop(0, "rgba(0,0,0,0)");
    gy.addColorStop(0.12, "#000");
    gy.addColorStop(1, "#000");
    o.fillStyle = gy;
    o.fillRect(0, 0, off.width, off.height);
    ctx.drawImage(off, L.frame.x, L.frame.y, L.frame.w, L.frame.h);
  }

  // ── Badge: both logos centred on the same point at the same visible diameter
  {
    const r = L.badge / 2;
    ctx.save();
    ctx.shadowColor = "rgba(20,10,10,.22)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    ctx.beginPath();
    ctx.arc(L.badgeCx, L.badgeCy, r, 0, Math.PI * 2);
    ctx.fillStyle = a.badgeFill;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(L.badgeCx, L.badgeCy, r, 0, Math.PI * 2);
    ctx.clip();
    const dw = L.badge / a.badgeDiameter;
    const dh = dw * (badge.height / badge.width);
    ctx.drawImage(badge, L.badgeCx - dw / 2, L.badgeCy - dh / 2, dw, dh);
    ctx.restore();
  }

  // ── Corner type
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = a.accent;
  ctx.font = `500 12px ${mono}`;
  if ("letterSpacing" in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "1.8px";
  ctx.fillText(a.eyebrow, L.margin, L.eyebrowY);
  if ("letterSpacing" in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "0px";
  ctx.fillStyle = a.color;
  ctx.font = `400 ${L.nameSize}px ${display}`;
  ctx.fillText(a.name, L.margin - L.nameSize * 0.02, L.nameBaseline);

  // ── Right-side bio: mono eyebrow (as the lockup) + a short sans paragraph
  if (L.bio) {
    const B = L.bio, x = B.right - B.width;
    ctx.textAlign = "left";
    ctx.fillStyle = a.accent;
    ctx.font = `500 12px ${mono}`;
    if ("letterSpacing" in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "1.8px";
    ctx.fillText(a.bioEyebrow, x, B.eyebrowY);
    if ("letterSpacing" in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "0px";
    ctx.fillStyle = a.bioColor;
    ctx.font = `400 14px ${sans}`;
    let line = "", y = B.eyebrowY + 26;
    for (const word of a.bio.split(" ")) {
      const test = line ? line + " " + word : word;
      if (ctx.measureText(test).width > B.width && line) { ctx.fillText(line, x, y); line = word; y += 21; }
      else line = test;
    }
    if (line) ctx.fillText(line, x, y);
  }

  ctx.restore();
}
