"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { FAB, FullscreenButton, Icon, ICONS } from "@/components/ui";
import {
  checkBroadcastToken,
  countCameras,
  getConfig,
  HttpError,
  nextCameraTrack,
  publishWHIP,
  reopenCamera,
  VIDEO_CONSTRAINTS,
  type Session,
} from "@/lib/webrtc";

type Conn = RTCPeerConnectionState | "idle";

const CONN_LABEL: Record<Conn, string> = {
  idle: "Belum siaran",
  new: "Menyiapkan…",
  connecting: "Menghubungkan…",
  connected: "LIVE",
  disconnected: "Koneksi tidak stabil…",
  failed: "Koneksi gagal",
  closed: "Siaran berhenti",
};

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function CamPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const [password, setPassword] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [canSwitch, setCanSwitch] = useState(false);
  const [mirror, setMirror] = useState(false);
  const [live, setLive] = useState(false);
  const [conn, setConn] = useState<Conn>("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Keep the phone screen on while live; the OS kills the camera when the screen sleeps.
  const lockScreen = async () => {
    try {
      wakeLockRef.current = (await navigator.wakeLock?.request("screen")) ?? null;
    } catch {
      // not supported or denied: broadcast still works while the screen stays on
    }
  };

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && sessionRef.current) void lockScreen();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      sessionRef.current?.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      void wakeLockRef.current?.release();
    };
  }, []);

  const showStream = (stream: MediaStream) => {
    streamRef.current = stream;
    if (videoRef.current) videoRef.current.srcObject = stream;
    // Mirror the self-view like a selfie camera; viewers always get the unmirrored image.
    setMirror(stream.getVideoTracks()[0]?.getSettings().facingMode !== "environment");
  };

  const login = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (await checkBroadcastToken(password)) setToken(password);
      else setError("Password salah.");
    } catch {
      setError("Server tidak bisa dihubungi.");
    } finally {
      setBusy(false);
    }
  };

  const startCamera = async () => {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Browser ini tidak mendukung kamera (butuh HTTPS).");
      return;
    }
    setBusy(true);
    try {
      showStream(
        await navigator.mediaDevices.getUserMedia({
          video: { ...VIDEO_CONSTRAINTS, facingMode: "user" },
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        }),
      );
      setCameraOn(true);
      setCanSwitch((await countCameras()) > 1); // device list is only complete after permission
    } catch (e) {
      setError(`Tidak bisa membuka kamera/mikrofon: ${errText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const switchCamera = async () => {
    const stream = streamRef.current;
    const old = stream?.getVideoTracks()[0];
    if (!stream || !old) return;
    setBusy(true);
    setError("");
    const settings = old.getSettings();
    old.stop(); // many phones cannot open two cameras at once
    let track: MediaStreamTrack;
    try {
      track = await nextCameraTrack(settings);
    } catch (e) {
      setError(`Gagal ganti kamera: ${errText(e)}`);
      try {
        track = await reopenCamera(settings.deviceId);
      } catch {
        setBusy(false);
        return;
      }
    }
    showStream(new MediaStream([track, ...stream.getAudioTracks()]));
    // While live, swap the outgoing track in place: no renegotiation, viewers stay connected.
    try {
      await sessionRef.current?.pc
        .getTransceivers()
        .find((t) => t.receiver.track.kind === "video")
        ?.sender.replaceTrack(track);
    } catch (e) {
      setError(`Gagal ganti kamera: ${errText(e)}`);
    }
    setBusy(false);
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  };

  const stopLive = () => {
    sessionRef.current?.stop();
    sessionRef.current = null;
    void wakeLockRef.current?.release();
    wakeLockRef.current = null;
    setLive(false);
    setConn("idle");
  };

  const startLive = async () => {
    if (!token || !streamRef.current) return;
    setBusy(true);
    setError("");
    setConn("new");
    try {
      const s = await publishWHIP(await getConfig(), token, streamRef.current);
      sessionRef.current = s;
      setLive(true);
      setConn(s.pc.connectionState);
      s.pc.onconnectionstatechange = () => {
        if (sessionRef.current !== s) return;
        setConn(s.pc.connectionState);
        if (s.pc.connectionState === "failed") {
          setError("Koneksi media gagal. Periksa jaringan lalu mulai lagi.");
          stopLive();
        }
      };
      void lockScreen();
    } catch (e) {
      setConn("idle");
      if (e instanceof HttpError && e.status === 401) setError("Token ditolak server.");
      else setError(`Gagal mulai siaran: ${errText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const pill =
    "rounded-full px-7 py-3.5 text-sm font-semibold shadow-xl disabled:opacity-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/50";

  if (!token) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-black p-4 text-white">
        <form onSubmit={login} className="w-full max-w-sm space-y-4 rounded-xl bg-zinc-900 p-6">
          <h1 className="text-lg font-semibold">Kamera Siaran</h1>
          <label className="block space-y-2">
            <span className="text-sm text-zinc-300">Password broadcaster</span>
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg bg-zinc-800 px-3 py-2.5 text-white outline-none focus:ring-2 focus:ring-red-500"
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-red-400">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-red-600 px-5 py-3 text-sm font-semibold hover:bg-red-500 disabled:opacity-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/40"
          >
            {busy ? "Memeriksa…" : "Masuk"}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="fixed inset-0 overflow-hidden bg-black text-white">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`absolute inset-0 h-full w-full object-contain ${mirror ? "-scale-x-100" : ""}`}
        aria-label="Pratinjau kamera"
      />
      {!cameraOn && <p className="absolute inset-0 flex items-center justify-center text-sm text-zinc-400">Kamera mati</p>}

      {/* Floating top bar */}
      <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-3 bg-linear-to-b from-black/60 to-transparent px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <h1 className="text-base font-semibold tracking-tight drop-shadow">Kamera Siaran</h1>
          <span
            aria-live="polite"
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold uppercase ${conn === "connected" ? "bg-red-600" : "bg-zinc-700/80"}`}
          >
            {conn === "connected" && <span className="h-2 w-2 animate-pulse rounded-full bg-white" />}
            {CONN_LABEL[conn]}
          </span>
        </div>
        <FullscreenButton />
      </div>

      {/* Floating bottom controls */}
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 bg-linear-to-t from-black/60 to-transparent px-4 pt-10 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {error && (
          <p role="alert" className="max-w-md rounded-lg bg-red-600/90 px-4 py-2 text-center text-sm">
            {error}
          </p>
        )}
        <div className="grid w-full max-w-sm grid-cols-[3rem_1fr_3rem] items-center gap-4">
          <div>
            {cameraOn && canSwitch && (
              <button type="button" onClick={switchCamera} disabled={busy} className={FAB} aria-label="Ganti kamera" title="Ganti kamera">
                <Icon d={ICONS.switchCamera} />
              </button>
            )}
          </div>
          <div className="flex justify-center">
            {!cameraOn && (
              <button type="button" onClick={startCamera} disabled={busy} className={`${pill} bg-white text-black hover:bg-zinc-200`}>
                Nyalakan Kamera
              </button>
            )}
            {cameraOn && !live && (
              <button type="button" onClick={startLive} disabled={busy} className={`${pill} bg-red-600 hover:bg-red-500`}>
                {busy ? "Memulai…" : "Mulai Siaran"}
              </button>
            )}
            {live && (
              <button type="button" onClick={stopLive} className={`${pill} bg-white text-black hover:bg-zinc-200`}>
                Berhenti Siaran
              </button>
            )}
          </div>
          <div>
            {cameraOn && !live && (
              <button type="button" onClick={stopCamera} disabled={busy} className={FAB} aria-label="Matikan kamera" title="Matikan kamera">
                <Icon d={ICONS.power} />
              </button>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
