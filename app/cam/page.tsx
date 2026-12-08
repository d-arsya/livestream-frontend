"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  checkBroadcastToken,
  getConfig,
  HttpError,
  publishWHIP,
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

export default function CamPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const [password, setPassword] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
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
      const stream = await navigator.mediaDevices.getUserMedia({
        video: VIDEO_CONSTRAINTS,
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCameraOn(true);
    } catch (e) {
      setError(`Tidak bisa membuka kamera/mikrofon: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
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
      else setError(`Gagal mulai siaran: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  const btn =
    "rounded-lg px-5 py-3 text-sm font-semibold disabled:opacity-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/40";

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
          <button type="submit" disabled={busy} className={`${btn} w-full bg-red-600 hover:bg-red-500`}>
            {busy ? "Memeriksa…" : "Masuk"}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="flex min-h-dvh flex-col bg-black text-white">
      <header className="flex items-center justify-between px-4 py-3 sm:px-6">
        <h1 className="text-lg font-semibold tracking-tight">Kamera Siaran</h1>
        <span
          aria-live="polite"
          className={`rounded-full px-3 py-1 text-xs font-bold uppercase ${conn === "connected" ? "bg-red-600" : "bg-zinc-700"}`}
        >
          {CONN_LABEL[conn]}
        </span>
      </header>

      <section className="flex flex-1 flex-col items-center gap-4 px-0 pb-6 sm:px-6">
        <div className="relative aspect-video w-full max-w-4xl overflow-hidden bg-zinc-900 sm:rounded-xl">
          <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-contain" aria-label="Pratinjau kamera" />
          {!cameraOn && (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-zinc-400">Kamera mati</p>
          )}
        </div>

        {error && (
          <p role="alert" className="px-4 text-center text-sm text-red-400">
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-center gap-3 px-4">
          {!cameraOn && (
            <button type="button" onClick={startCamera} disabled={busy} className={`${btn} bg-white text-black hover:bg-zinc-200`}>
              Nyalakan Kamera
            </button>
          )}
          {cameraOn && !live && (
            <>
              <button type="button" onClick={startLive} disabled={busy} className={`${btn} bg-red-600 hover:bg-red-500`}>
                {busy ? "Memulai…" : "Mulai Siaran"}
              </button>
              <button type="button" onClick={stopCamera} disabled={busy} className={`${btn} bg-zinc-700 hover:bg-zinc-600`}>
                Matikan Kamera
              </button>
            </>
          )}
          {live && (
            <button type="button" onClick={stopLive} className={`${btn} bg-zinc-200 text-black hover:bg-white`}>
              Berhenti Siaran
            </button>
          )}
        </div>
        <p className="px-4 text-center text-xs text-zinc-500">Profil: 1280×720 · 30 fps · maks 2,5 Mbps · tanpa rekaman</p>
      </section>
    </main>
  );
}
