"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { FAB, Icon, ICONS } from "@/components/ui";
import { getConfig, getStatus, playWHEP, startPresence, type ClientConfig, type Session } from "@/lib/webrtc";

type State = "connecting" | "live" | "offline" | "reconnecting";

const POLL_MS = 3000;
const CONNECT_GRACE_MS = 8000; // how long a session may sit un-connected before we rebuild it

// Layout inputs as external stores (no hydration mismatch: server renders desktop/portrait).
const onResize = (cb: () => void) => {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
};
const onPointerChange = (cb: () => void) => {
  const mq = matchMedia("(pointer: coarse)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
const isMobile = () => matchMedia("(pointer: coarse)").matches;
const isViewportLandscape = () => innerWidth > innerHeight;

// Rotated 90° to fill a viewport of the opposite orientation (e.g. landscape stream on an upright phone).
const ROTATED: CSSProperties = {
  top: "50%",
  left: "50%",
  width: "100dvh",
  height: "100dvw",
  maxWidth: "none", // Tailwind preflight caps media at 100% width
  transform: "translate(-50%, -50%) rotate(90deg)",
};

type LockableOrientation = ScreenOrientation & { lock?: (o: "landscape" | "portrait") => Promise<void> };

export default function ViewerPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<State>("connecting");
  const [muted, setMuted] = useState(true);
  const [videoLandscape, setVideoLandscape] = useState<boolean | null>(null);
  const mobile = useSyncExternalStore(onPointerChange, isMobile, () => false);
  const viewportLandscape = useSyncExternalStore(onResize, isViewportLandscape, () => false);

  // Count this browser as a viewer while a tab is visible (see startPresence).
  useEffect(() => startPresence(), []);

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
      // Hidden tab = not watching: drop the stream (saves VPS upload), resume when visible again.
      if (document.hidden) return teardown();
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
    const onVisibility = () => void tick();
    document.addEventListener("visibilitychange", onVisibility);
    // Closing the tab: release the WHEP session now instead of waiting for MediaMTX's timeout.
    window.addEventListener("pagehide", teardown);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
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

  // Mobile: always fill the screen (cropping allowed), rotated to the stream's orientation
  //   (landscape cam -> landscape picture, portrait cam -> portrait picture).
  // Desktop: show the stream as-is.
  const rotate = mobile && videoLandscape !== null && videoLandscape !== viewportLandscape;

  // Mobile only, needs a tap: real fullscreen + lock to the stream's orientation (Android; iOS ignores).
  const goFullscreen = () => {
    if (!mobile || document.fullscreenElement || !document.fullscreenEnabled) return;
    document.documentElement
      .requestFullscreen()
      .then(() => {
        if (videoLandscape !== null) return (screen.orientation as LockableOrientation).lock?.(videoLandscape ? "landscape" : "portrait");
      })
      .catch(() => {});
  };

  return (
    <main data-state={state} onPointerDown={goFullscreen} className="fixed inset-0 overflow-hidden bg-black text-white">
      {/* Video only: no controls, no seeking, no overlays while live. */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted}
        onResize={(e) => setVideoLandscape(e.currentTarget.videoWidth >= e.currentTarget.videoHeight)}
        className={`absolute ${rotate ? "" : "inset-0 h-full w-full"} ${mobile ? "object-cover" : "object-contain"}`}
        style={rotate ? ROTATED : undefined}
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
