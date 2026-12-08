import { ImageResponse } from "next/og";
import { join } from "node:path";
import { readFile } from "node:fs/promises";

export const alt = "Pantau Live — siaran langsung real-time";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const avatar = `data:image/png;base64,${await readFile(join(process.cwd(), "app/apple-icon.png"), "base64")}`;

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          gap: 64,
          padding: "0 96px",
          background: "linear-gradient(135deg, #0a0a0a 0%, #1c1917 100%)",
          color: "#fff",
          fontFamily: "sans-serif",
        }}
      >
        <img src={avatar} width={240} height={240} alt="" style={{ borderRadius: 9999 }} />
        <div style={{ display: "flex", flexDirection: "column", gap: 24, flex: 1 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 14,
              alignSelf: "flex-start",
              background: "#dc2626",
              borderRadius: 9999,
              padding: "10px 26px",
              fontSize: 32,
              fontWeight: 700,
              letterSpacing: 2,
            }}
          >
            <div style={{ width: 16, height: 16, borderRadius: 9999, background: "#fff" }} />
            LIVE
          </div>
          <div style={{ fontSize: 88, fontWeight: 700, lineHeight: 1 }}>Pantau Live</div>
          <div style={{ fontSize: 36, color: "#a1a1aa", lineHeight: 1.3 }}>Siaran langsung real-time, langsung dari browser</div>
        </div>
      </div>
    ),
    size,
  );
}
