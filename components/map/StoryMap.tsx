"use client";

import { useEffect, useRef, useState } from "react";
import { norway } from "@/lib/map/config";
import type { MapScene, Phase } from "@/lib/map/scene";
import styles from "./StoryMap.module.css";

const announcements: Partial<Record<Phase, string>> = {
  world: "World map.",
  outbound: "Travelling to Norway.",
  region: "Norway. Episode one is revealed. Episode two is still under fog.",
};

export function StoryMap() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const starAnchor = useRef<HTMLDivElement>(null);
  const logo = useRef<HTMLDivElement>(null);
  const starButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const scene = useRef<MapScene | null>(null);
  const hasTravelled = useRef(false);
  const [phase, setPhase] = useState<Phase>("loading");
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const abort = new AbortController();

    // Three.js and the scene are split out of the first page load.
    import("@/lib/map/scene")
      .then(({ createMapScene }) => {
        abort.signal.throwIfAborted();
        return createMapScene({
          canvas: canvas.current!,
          starAnchor: starAnchor.current!,
          logo: logo.current!,
          reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          onPhase: setPhase,
          onProgress: setProgress,
          signal: abort.signal,
        });
      })
      .then((created) => {
        if (abort.signal.aborted) created.dispose();
        else scene.current = created;
      })
      .catch((error) => {
        if (abort.signal.aborted) return;
        console.error(error);
        setPhase("error");
      });

    return () => {
      abort.abort();
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  // Keep keyboard focus on the one control that makes sense in each view.
  useEffect(() => {
    if (phase === "outbound") {
      hasTravelled.current = true;
      backButton.current?.focus({ preventScroll: true });
    } else if (phase === "world" && hasTravelled.current) {
      starButton.current?.focus({ preventScroll: true });
    }
  }, [phase]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") scene.current?.leave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main className={styles.stage} data-phase={phase}>
      <h1 className={styles.srOnly}>Story map</h1>
      <canvas ref={canvas} className={styles.canvas} aria-hidden="true" />

      <div ref={starAnchor} className={styles.anchor}>
        <button
          ref={starButton}
          type="button"
          className={styles.star}
          aria-label={`Travel to ${norway.name}`}
          disabled={phase !== "world"}
          onClick={() => scene.current?.enter()}
          onPointerEnter={() => scene.current?.setHover(true)}
          onPointerLeave={() => scene.current?.setHover(false)}
          onFocus={() => scene.current?.setHover(true)}
          onBlur={() => scene.current?.setHover(false)}
        />
      </div>

      <button
        ref={backButton}
        type="button"
        className={styles.back}
        aria-label="Back to world map"
        title="Back to world map"
        disabled={phase !== "outbound" && phase !== "region"}
        onClick={() => scene.current?.leave()}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <ellipse cx="12" cy="12" rx="4" ry="9" />
          <path d="M3 12h18M4.6 7h14.8M4.6 17h14.8" />
        </svg>
      </button>

      <div className={styles.intro}>
        <div ref={logo} className={styles.brand}>
          <div className={styles.logo} role="img" aria-label="L’Anse aux Meadows" />
          <div
            className={styles.progress}
            role="progressbar"
            aria-label="Loading the map"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            data-hidden={phase === "error" || undefined}
          >
            <span style={{ transform: `scaleX(${progress})` }} />
          </div>
        </div>
        {phase === "error" && (
          <div className={styles.error} role="alert">
            <p>The map didn’t load. Check your connection, then reload the page.</p>
            <button type="button" className={styles.reload} onClick={() => location.reload()}>
              Reload the page
            </button>
          </div>
        )}
      </div>
      <p className={styles.srOnly} aria-live="polite">
        {announcements[phase]}
      </p>
    </main>
  );
}
