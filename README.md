# livestream-frontend

Frontend Next.js (App Router, TypeScript, Tailwind) untuk live streaming WebRTC satu-ke-banyak.
Deploy: Vercel → https://pantau.arsyadkamaluddin.com

| Halaman | Fungsi |
|---|---|
| `/` | Penonton layar penuh: WHEP player, status Live / Offline / Menyambung ulang, tombol melayang **Aktifkan Suara** + layar penuh, auto-reconnect |
| `/cam` | Broadcaster layar penuh: password → kamera 1280×720@30fps → WHIP publish (H.264 diutamakan, maks 2,5 Mbps), tombol melayang ganti kamera (depan/belakang, tanpa memutus siaran) |

Favicon dan apple-touch-icon sama dengan portofolio (`app/icon.png`, `app/apple-icon.png`). OG image 1200×630 dibuat dari `app/opengraph-image.tsx`.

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
