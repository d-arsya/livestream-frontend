"use client";

import { useEffect, useRef, useState } from "react";
import { FAB, Icon, ICONS } from "@/components/ui";
import { getConfig, getStatus, playWHEP, type ClientConfig, type Session } from "@/lib/webrtc";

type State = "connecting" | "live" | "offline" | "reconnecting";

const POLL_MS = 3000;
const CONNECT_GRACE_MS = 8000; // how long a session may sit un-connected before we rebuild it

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
    // Closing the tab: release the WHEP session now so the broadcaster's viewer count drops right away.
    window.addEventListener("pagehide", teardown);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("pagehide", teardown);
      teardown();
    };
  }, []);

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !muted;
    setMuted(!muted);
    v.play().catch(() => {});
  };

  return (
    <main data-state={state} className="fixed inset-0 overflow-hidden bg-black text-white">
      {/* Video only: no controls, no seeking, no overlays while live. */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted}
        className="absolute inset-0 h-full w-full object-contain"
        aria-label="Siaran langsung"
      />

      {/* The only control: floating mute/unmute (starts muted so autoplay is allowed). */}
      <button
        type="button"
        onClick={toggleMute}
        className={`${FAB} absolute right-4 bottom-[max(1rem,env(safe-area-inset-bottom))]`}
        aria-label={muted ? "Nyalakan suara" : "Matikan suara"}
        title={muted ? "Nyalakan suara" : "Matikan suara"}
      >
        <Icon d={muted ? ICONS.volumeOff : ICONS.volume} />
      </button>
    </main>
  );
}
