"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./Loader.module.css";

const ASSETS = ["/images/front.png", "/images/back-cutout.png", "/images/logo-arc.png", "/images/logo-doom.png"];
const MIN_MS = 1100; // long enough to read, short enough not to annoy
const MAX_MS = 9000; // never trap anyone behind a stuck asset

/**
 * Full-screen loader shown until the art is decoded and the first frame is painted
 * (FrontArt fires "art:ready"), so the reveal starts smooth instead of popping in.
 */
export default function Loader() {
  const [done, setDone] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [gone, setGone] = useState(false);
  const shown = useRef(0);
  const total = ASSETS.length + 2; // + fonts + first paint

  useEffect(() => {
    const start = performance.now();
    let alive = true;
    const tick = () => alive && setDone((d) => d + 1);
    ASSETS.forEach((src) => {
      const img = new Image();
      img.onload = img.onerror = tick;
      img.src = src;
    });
    document.fonts?.ready.then(tick, tick);
    let painted = false;
    const onReady = () => { if (!painted) { painted = true; tick(); } };
    addEventListener("art:ready", onReady);
    if ((window as unknown as { __artReady?: boolean }).__artReady) onReady();
    const bail = setTimeout(() => alive && setDone(total), MAX_MS);
    shown.current = start;
    return () => { alive = false; removeEventListener("art:ready", onReady); clearTimeout(bail); };
  }, [total]);

  useEffect(() => {
    if (done < total) return;
    const wait = Math.max(0, MIN_MS - (performance.now() - shown.current)) + 250;
    const t1 = setTimeout(() => {
      setHidden(true);
      // the hero animates in while this fades out
      (window as unknown as { __loaderDone?: boolean }).__loaderDone = true;
      dispatchEvent(new Event("loader:done"));
    }, wait);
    const t2 = setTimeout(() => setGone(true), wait + 900);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [done, total]);

  if (gone) return null;
  return (
    <div className={styles.loader} data-hidden={hidden} role="status" aria-live="polite" aria-busy={!hidden}>
      <p className={styles.note}>
        <span className={styles.noteStrong}>Best experienced on desktop.</span>{" "}
        <span className={styles.desk}>Move your cursor across the armor to melt it.</span>
        <span className={styles.touch}>On touch, drag across the armor to melt it.</span>
      </p>
    </div>
  );
}
