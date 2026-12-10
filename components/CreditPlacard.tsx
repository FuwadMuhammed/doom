"use client";

import { useState } from "react";
import styles from "./CreditPlacard.module.css";

const INSTAGRAM = "https://instagram.com/fuwad.design";

/** Small gallery-label credit + fan-art disclaimer, bottom-left over the hero. */
export default function CreditPlacard() {
  const [open, setOpen] = useState(false);
  return (
    <aside className={styles.placard} aria-label="Credit and disclaimer">
      <p className={styles.title}>Iron Man / Doom</p>
      <p className={styles.artist}>
        Fan art by{" "}
        <a href={INSTAGRAM} target="_blank" rel="noopener noreferrer" className={styles.link}>
          fuwad.design
          <span className={styles.srOnly}> on Instagram (opens in a new tab)</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" className={styles.icon}>
            <rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <circle cx="17.3" cy="6.7" r="1.1" fill="currentColor" />
          </svg>
        </a>
      </p>
      <p>
        Not affiliated with Marvel. Characters © Marvel.{" "}
        <button type="button" className={styles.toggle} aria-expanded={open} aria-controls="placard-legal" onClick={() => setOpen((o) => !o)}>
          {open ? "Show less" : "Show more"}
        </button>
      </p>
      <div className={styles.more} data-open={open}>
        <div>
          <p className={styles.legal} id="placard-legal">
            Unofficial, non-commercial fan art made as a design study for a personal portfolio. Not affiliated with,
            endorsed or sponsored by Marvel or The Walt Disney Company. Iron Man, Doctor Doom and all related names,
            logos and imagery are trademarks and © Marvel; all rights belong to their respective owners. No
            infringement intended. Rights holders:{" "}
            <a href={INSTAGRAM} target="_blank" rel="noopener noreferrer">get in touch</a> for prompt removal.
          </p>
        </div>
      </div>
    </aside>
  );
}
