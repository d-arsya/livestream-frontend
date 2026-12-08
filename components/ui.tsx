"use client";

import { useSyncExternalStore } from "react";

// Round floating button over the video.
export const FAB =
  "grid h-12 w-12 place-items-center rounded-full bg-black/50 text-white backdrop-blur-md transition hover:bg-black/70 disabled:opacity-40 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/50";

export const ICONS = {
  maximize: "M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3",
  minimize: "M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3",
  switchCamera:
    "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5",
  volume: "M11 5 6 9H2v6h4l5 4V5zM15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14",
  volumeOff: "M11 5 6 9H2v6h4l5 4V5zM22 9l-6 6M16 9l6 6",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  power: "M18.36 6.64a9 9 0 1 1-12.73 0M12 2v10",
};

export function Icon({ d, className = "h-6 w-6" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={d} />
    </svg>
  );
}

const subscribe = (cb: () => void) => {
  document.addEventListener("fullscreenchange", cb);
  return () => document.removeEventListener("fullscreenchange", cb);
};

export function FullscreenButton() {
  const supported = useSyncExternalStore(subscribe, () => document.fullscreenEnabled, () => false);
  const active = useSyncExternalStore(subscribe, () => document.fullscreenElement !== null, () => false);
  if (!supported) return null; // iPhone Safari has no element fullscreen; the page already fills the screen
  const toggle = () => (active ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  const label = active ? "Keluar layar penuh" : "Layar penuh";
  return (
    <button type="button" onClick={toggle} className={FAB} aria-label={label} title={label}>
      <Icon d={active ? ICONS.minimize : ICONS.maximize} />
    </button>
  );
}
