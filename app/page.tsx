"use client";

import { useEffect, useRef, useState } from "react";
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
    <main className="flex min-h-dvh flex-col bg-black text-white">
      <header className="flex items-center justify-between px-4 py-3 sm:px-6">
        <h1 className="text-lg font-semibold tracking-tight">Pantau Live</h1>
        <span
          className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold uppercase ${badge.className}`}
          aria-live="polite"
        >
          {state === "live" && <span className="h-2 w-2 animate-pulse rounded-full bg-white" />}
          {badge.label}
        </span>
      </header>

      <section className="flex flex-1 items-center justify-center px-0 pb-4 sm:px-6">
        <div className="relative aspect-video w-full max-w-5xl overflow-hidden bg-zinc-900 sm:rounded-xl">
          {/* Live only: no controls, no seeking. */}
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={muted}
            className="h-full w-full object-contain"
            aria-label="Siaran langsung"
          />

          {state !== "live" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center">
              {state === "offline" ? (
                <>
                  <p className="text-base font-medium">Siaran belum dimulai</p>
                  <p className="text-sm text-zinc-400">Halaman ini akan tersambung otomatis saat siaran mulai.</p>
                </>
              ) : (
                <p className="text-sm text-zinc-300">{badge.label}</p>
              )}
            </div>
          )}

          {state === "live" && muted && (
            <button
              type="button"
              onClick={unmute}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-black shadow-lg hover:bg-zinc-200 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/50"
            >
              🔊 Aktifkan Suara
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
