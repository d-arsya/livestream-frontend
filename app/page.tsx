"use client";

import { useEffect, useRef, useState } from "react";
import { FullscreenButton, Icon, ICONS } from "@/components/ui";
import { getConfig, getStatus, playWHEP, type ClientConfig, type Session } from "@/lib/webrtc";

type State = "connecting" | "live" | "offline" | "reconnecting";

const POLL_MS = 3000;
const CONNECT_GRACE_MS = 8000; // how long a session may sit un-connected before we rebuild it

const BADGE: Record<State, { label: string; className: string }> = {
  connecting: { label: "Menghubungkan…", className: "bg-amber-500" },
  live: { label: "LIVE", className: "bg-red-600" },
  offline: { label: "Offline", className: "bg-zinc-600" },
  reconnecting: { label: "Menyambung ulang…", className: "bg-amber-500" },
};

export default function ViewerPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<State>("connecting");
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let busy = false;
    let cfg: ClientConfig | null = null;
    let current: Session | null = null;
    let badSince = 0;

    const attach = (stream: MediaStream) => {
      const v = videoRef.current;
      if (!v || v.srcObject === stream) return;
      v.srcObject = stream;
      v.play().catch(() => {}); // starts muted, so autoplay is allowed
    };

    const teardown = () => {
      current?.stop();
      current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    // One state-machine step: poll status, keep or rebuild the WHEP session.
    const tick = async () => {
      if (busy || cancelled) return;
      busy = true;
      try {
        cfg ??= await getConfig();
        const { live } = await getStatus();
        if (cancelled) return;
        if (!live) {
          teardown();
          setState("offline");
          return;
        }
        if (current) {
          const cs = current.pc.connectionState;
          if (cs === "connected") {
            badSince = 0;
            setState("live");
            return;
          }
          badSince ||= Date.now();
          if (cs !== "failed" && cs !== "closed" && Date.now() - badSince < CONNECT_GRACE_MS) return;
          teardown();
          setState("reconnecting");
        } else {
          setState((s) => (s === "offline" || s === "connecting" ? "connecting" : "reconnecting"));
        }
        const s = await playWHEP(cfg, attach);
        if (cancelled) return s.stop();
        current = s;
        badSince = Date.now();
        s.pc.onconnectionstatechange = () => {
          if (current !== s) return;
          if (s.pc.connectionState === "connected") setState("live");
          else if (s.pc.connectionState === "failed") void tick();
        };
      } catch {
        // Backend/MediaMTX unreachable or stream vanished mid-handshake: retry on the next poll.
        if (!cancelled) setState((s) => (s === "live" || s === "reconnecting" ? "reconnecting" : "offline"));
      } finally {
        busy = false;
      }
    };

    void tick();
    const timer = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
      teardown();
    };
  }, []);

  const unmute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = false;
    setMuted(false);
    v.play().catch(() => {});
  };

  const badge = BADGE[state];

  return (
    <main className="fixed inset-0 overflow-hidden bg-black text-white">
      {/* Full-screen, live only: no controls, no seeking. */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted}
        className="absolute inset-0 h-full w-full object-contain"
        aria-label="Siaran langsung"
      />

      {state !== "live" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center">
          {state === "offline" ? (
            <>
              <p className="text-lg font-medium">Siaran belum dimulai</p>
              <p className="text-sm text-zinc-400">Halaman ini akan tersambung otomatis saat siaran mulai.</p>
            </>
          ) : (
            <p className="text-sm text-zinc-300">{badge.label}</p>
          )}
        </div>
      )}

      {/* Floating top bar */}
      <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-3 bg-linear-to-b from-black/60 to-transparent px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <h1 className="text-base font-semibold tracking-tight drop-shadow">Pantau Live</h1>
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold uppercase ${badge.className}`}
            aria-live="polite"
          >
            {state === "live" && <span className="h-2 w-2 animate-pulse rounded-full bg-white" />}
            {badge.label}
          </span>
        </div>
        <FullscreenButton />
      </div>

      {state === "live" && muted && (
        <button
          type="button"
          onClick={unmute}
          className="absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-black shadow-xl hover:bg-zinc-200 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/50"
        >
          <Icon d={ICONS.volume} className="h-5 w-5" />
          Aktifkan Suara
        </button>
      )}
    </main>
  );
}
