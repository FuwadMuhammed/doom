"use client";

import gsap from "gsap";
import { useEffect, useRef } from "react";
import styles from "./DotCursor.module.css";

/** Plain black circle that replaces the arrow. Mouse/trackpad only; hides over links and buttons. */
export default function DotCursor() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    document.documentElement.classList.add(styles.hideNative);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dur = reduced ? 0 : 0.12;
    const toX = gsap.quickTo(el, "x", { duration: dur, ease: "power3.out" });
    const toY = gsap.quickTo(el, "y", { duration: dur, ease: "power3.out" });
    let shown = false;

    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (!shown) { gsap.set(el, { x: e.clientX, y: e.clientY }); shown = true; }
      toX(e.clientX); toY(e.clientY);
      const overUi = !!(e.target as Element)?.closest?.("a, button, input, textarea, select, [data-interactive]");
      el.dataset.state = overUi ? "hidden" : "on";
    };
    const out = (e: PointerEvent) => { if (!e.relatedTarget) { el.dataset.state = "hidden"; shown = false; } };

    addEventListener("pointermove", move);
    document.addEventListener("pointerout", out);
    return () => {
      removeEventListener("pointermove", move);
      document.removeEventListener("pointerout", out);
      document.documentElement.classList.remove(styles.hideNative);
    };
  }, []);

  return <div ref={ref} className={styles.dot} data-state="hidden" aria-hidden="true" />;
}
