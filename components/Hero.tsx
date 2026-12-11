"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { useCallback, useRef } from "react";
import LiquidReveal, { type PaintBack } from "./LiquidReveal";
import FrontArt from "./FrontArt";
import ContourField from "./ContourField";
import { DOOM_GREEN, paintSide } from "./versusArt";
import styles from "./Hero.module.css";

gsap.registerPlugin(useGSAP);

export default function Hero() {
  const scope = useRef<HTMLElement>(null);

  const paintBack = useCallback<PaintBack>(
    (ctx, { width, height }) => paintSide(ctx, width, height, "back", { transparentBack: true }),
    [],
  );

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from("[data-anim=stage]", { opacity: 0, y: 24, duration: 1.4, ease: "expo.out" });
      });
      return () => mm.revert();
    },
    { scope },
  );

  return (
    <section ref={scope} className={styles.hero}>
      <h1 className={styles.srOnly}>Iron Man — and, beneath the armor, Doom</h1>
      {/* moving contour lines; the back layer draws the same lines in Doom green */}
      <ContourField color="#1A0D08" opacity={0.13} />
      <div data-anim="stage" className={styles.stage}>
        <LiquidReveal
          className={styles.reveal}
          backAlt="Doctor Doom in a steel mask and green hood, with the Doom crest and the name DR. DOOM"
          frontLayer={<FrontArt />}
          paintBack={paintBack}
          parallaxTarget="both"
          grain={0.12}
          rimColor="#2BFF6E"
          rimWidth={0.34}
          rimGlow={1.15}
          sparkle={0.8}
          wobble={1}
          contours={{ backdrop: DOOM_GREEN, color: "#5FD38D", opacity: 0.22 }}
          autoplay="touch"
          autoplayCenter={{ x: 0.5, y: 0.52 }}
        />
      </div>
    </section>
  );
}
