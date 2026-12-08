# livestream-frontend

Frontend Next.js (App Router, TypeScript, Tailwind) untuk live streaming WebRTC satu-ke-banyak.
Deploy: Vercel → https://pantau.arsyadkamaluddin.com

| Halaman | Fungsi |
|---|---|
| `/` | Penonton: WHEP player, status Live / Offline / Menyambung ulang, tombol **Aktifkan Suara**, auto-reconnect |
| `/cam` | Broadcaster: password → kamera 1280×720@30fps → WHIP publish (H.264 diutamakan, maks 2,5 Mbps) |

WebRTC memakai `RTCPeerConnection` bawaan browser (tanpa SDK), lihat [lib/webrtc.ts](lib/webrtc.ts).
URL WHIP/WHEP dan ICE server diambil dari backend (`GET /api/config`).

Backend + MediaMTX + panduan VPS: https://github.com/d-arsya/livestream-backend

## Env

| Variabel | Contoh |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://live-api.arsyadkamaluddin.com` |

## Lokal

```bash
cp .env.example .env.local   # arahkan ke backend lokal kalau perlu, mis. http://localhost:8080
pnpm install
pnpm dev                      # http://localhost:3000 dan http://localhost:3000/cam
```

Kamera hanya bisa dibuka di `https://` atau `http://localhost`.
