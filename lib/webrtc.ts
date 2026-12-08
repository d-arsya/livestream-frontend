// Native-browser WHIP publisher and WHEP player (no SDK), plus backend API calls.

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080").replace(/\/+$/, "");

// One light profile, passed through by MediaMTX untouched (no server transcoding).
export const VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 30, max: 30 },
};
const VIDEO_MAX_BITRATE = 2_500_000; // bps; the browser's congestion control can still go lower

const openVideo = (c: MediaTrackConstraints) =>
  navigator.mediaDevices.getUserMedia({ video: { ...VIDEO_CONSTRAINTS, ...c } }).then((s) => s.getVideoTracks()[0]);

// Next camera after `current` (already stopped): flip front/back on phones, else cycle devices (laptops).
export async function nextCameraTrack(current: MediaTrackSettings): Promise<MediaStreamTrack> {
  if (current.facingMode === "user" || current.facingMode === "environment") {
    try {
      return await openVideo({ facingMode: { exact: current.facingMode === "user" ? "environment" : "user" } });
    } catch {
      // no camera on the other side: fall back to cycling devices
    }
  }
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
  const next = cams[(cams.findIndex((c) => c.deviceId === current.deviceId) + 1) % cams.length];
  return openVideo({ deviceId: { exact: next.deviceId } });
}

export const reopenCamera = (deviceId?: string) => openVideo(deviceId ? { deviceId: { exact: deviceId } } : {});

export async function countCameras(): Promise<number> {
  return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput").length;
}
const ICE_GATHER_TIMEOUT_MS = 2000;

export type ClientConfig = { whipUrl: string; whepUrl: string; iceServers: RTCIceServer[] };
export type StreamStatus = { live: boolean; since: string | null };
export type Session = { pc: RTCPeerConnection; stop: () => void };

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function getJSON<T>(path: string): Promise<T> {
  const res = await fetch(API_URL + path, { cache: "no-store" });
  if (!res.ok) throw new HttpError(res.status, `${path}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export const getConfig = () => getJSON<ClientConfig>("/api/config");
export const getStatus = () => getJSON<StreamStatus>("/api/stream/status");

// Broadcaster only: viewer count is never exposed to viewers.
export async function getBroadcastStats(token: string): Promise<{ live: boolean; viewers: number }> {
  const res = await fetch(API_URL + "/api/broadcast/stats", { cache: "no-store", headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status}`);
  return res.json();
}

export type SendQuality = {
  level: "baik" | "sedang" | "buruk";
  kbps: number;
  fps: number;
  width: number;
  height: number;
  rttMs: number | null;
  lossPct: number | null;
  limitation: string; // "none" | "bandwidth" | "cpu" | "other"
};

// Outgoing video quality from the publisher's own getStats(); call it periodically (bitrate needs two samples).
export function qualityMeter(pc: RTCPeerConnection) {
  let prev: { bytes: number; ts: number } | null = null;
  return async (): Promise<SendQuality | null> => {
    const all = [...(await pc.getStats()).values()];
    const out = all.find((r) => r.type === "outbound-rtp" && r.kind === "video");
    if (!out) return null;
    const remote = all.find((r) => r.type === "remote-inbound-rtp" && r.kind === "video");
    const pair = all.find((r) => r.type === "candidate-pair" && r.nominated && r.state === "succeeded");
    const kbps = prev ? Math.round(((out.bytesSent - prev.bytes) * 8) / (out.timestamp - prev.ts)) : 0;
    prev = { bytes: out.bytesSent, ts: out.timestamp };
    const rtt = remote?.roundTripTime ?? pair?.currentRoundTripTime;
    const q: SendQuality = {
      level: "baik",
      kbps,
      fps: Math.round(out.framesPerSecond ?? 0),
      width: out.frameWidth ?? 0,
      height: out.frameHeight ?? 0,
      rttMs: rtt == null ? null : Math.round(rtt * 1000),
      lossPct: remote?.fractionLost == null ? null : Math.round(remote.fractionLost * 1000) / 10,
      limitation: out.qualityLimitationReason ?? "none",
    };
    const loss = q.lossPct ?? 0;
    const rttMs = q.rttMs ?? 0;
    if (loss > 5 || rttMs > 400 || q.fps < 15 || (prev && kbps > 0 && kbps < 300)) q.level = "buruk";
    else if (loss > 2 || rttMs > 200 || q.fps < 24 || q.limitation !== "none") q.level = "sedang";
    return q;
  };
}

export async function checkBroadcastToken(token: string): Promise<boolean> {
  const res = await fetch(API_URL + "/api/broadcast/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (res.status === 401) return false;
  if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status}`);
  return true;
}

// Non-trickle ICE: wait (capped) for local candidates so a single POST carries the whole offer.
function waitIceGathering(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", onChange);
      resolve();
    };
    const onChange = () => {
      if (pc.iceGatheringState === "complete") done();
    };
    const timer = setTimeout(done, ICE_GATHER_TIMEOUT_MS);
    pc.addEventListener("icegatheringstatechange", onChange);
  });
}

// POST the SDP offer (WHIP/WHEP), apply the answer, return the session resource URL.
async function negotiate(pc: RTCPeerConnection, url: string, headers: Record<string, string>) {
  await pc.setLocalDescription(await pc.createOffer());
  await waitIceGathering(pc);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/sdp", ...headers },
    body: pc.localDescription!.sdp,
  });
  const body = await res.text();
  if (res.status !== 201) throw new HttpError(res.status, body.trim() || `HTTP ${res.status}`);
  await pc.setRemoteDescription({ type: "answer", sdp: body });
  const location = res.headers.get("Location");
  return location ? new URL(location, url).toString() : null;
}

function session(pc: RTCPeerConnection, resource: string | null, headers: Record<string, string>): Session {
  let stopped = false;
  return {
    pc,
    stop: () => {
      if (stopped) return;
      stopped = true;
      pc.close();
      // Tell MediaMTX right away instead of waiting for the ICE timeout.
      if (resource) fetch(resource, { method: "DELETE", headers, keepalive: true }).catch(() => {}); // keepalive: survives tab close
    },
  };
}

// H.264 first: hardware encode on phones and decodable by every viewer browser (incl. iOS Safari).
function preferH264(transceiver: RTCRtpTransceiver) {
  const codecs = RTCRtpReceiver.getCapabilities?.("video")?.codecs;
  if (!codecs || !transceiver.setCodecPreferences) return;
  const isH264 = (c: RTCRtpCodec) => c.mimeType.toLowerCase() === "video/h264";
  const rank = (c: RTCRtpCodec) =>
    (/packetization-mode=1/.test(c.sdpFmtpLine ?? "") ? 0 : 1) + (/profile-level-id=42e01f/.test(c.sdpFmtpLine ?? "") ? 0 : 2);
  const h264 = codecs.filter(isH264).sort((a, b) => rank(a) - rank(b));
  if (h264.length) transceiver.setCodecPreferences([...h264, ...codecs.filter((c) => !isH264(c))]);
}

export async function publishWHIP(cfg: ClientConfig, token: string, stream: MediaStream): Promise<Session> {
  const pc = new RTCPeerConnection({ iceServers: cfg.iceServers });
  for (const track of stream.getTracks()) {
    const transceiver = pc.addTransceiver(track, {
      direction: "sendonly",
      streams: [stream],
      sendEncodings: track.kind === "video" ? [{ maxBitrate: VIDEO_MAX_BITRATE, maxFramerate: 30 }] : undefined,
    });
    if (track.kind === "video") preferH264(transceiver);
  }
  const headers = { Authorization: `Bearer ${token}` };
  try {
    return session(pc, await negotiate(pc, cfg.whipUrl, headers), headers);
  } catch (e) {
    pc.close();
    throw e;
  }
}

export async function playWHEP(cfg: ClientConfig, onStream: (stream: MediaStream) => void): Promise<Session> {
  const pc = new RTCPeerConnection({ iceServers: cfg.iceServers });
  pc.addTransceiver("video", { direction: "recvonly" });
  pc.addTransceiver("audio", { direction: "recvonly" });
  const stream = new MediaStream();
  pc.ontrack = (e) => {
    stream.addTrack(e.track);
    onStream(stream);
  };
  try {
    return session(pc, await negotiate(pc, cfg.whepUrl, {}), {});
  } catch (e) {
    pc.close();
    throw e;
  }
}

const HEARTBEAT_MS = 5000; // backend forgets a silent tab after 15 s

// Viewer presence for the broadcaster's count. One browser = one viewer (id shared by all
// tabs via localStorage); only a visible tab counts. Hidden/closed tabs leave immediately.
// Returns a cleanup function.
export function startPresence(): () => void {
  let browser = localStorage.getItem("viewerId");
  if (!browser) {
    browser = crypto.randomUUID();
    localStorage.setItem("viewerId", browser);
  }
  // text/plain body = simple CORS request (no preflight), also what sendBeacon sends
  const body = JSON.stringify({ browser, tab: crypto.randomUUID() });
  const beat = () => {
    if (document.visibilityState === "visible")
      fetch(API_URL + "/api/viewer/heartbeat", { method: "POST", body, keepalive: true }).catch(() => {});
  };
  const leave = () => navigator.sendBeacon(API_URL + "/api/viewer/leave", body);
  const onVisibility = () => (document.visibilityState === "visible" ? beat() : leave());
  beat();
  const timer = setInterval(beat, HEARTBEAT_MS);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", leave);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", leave);
    leave();
  };
}
