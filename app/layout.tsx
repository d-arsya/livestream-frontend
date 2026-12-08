import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const SITE = "Pantau Live";
const DESCRIPTION = "Tonton siaran langsung real-time tanpa delay, langsung dari browser.";

// Icons: app/icon.png + app/apple-icon.png (same as the portfolio). OG image: app/opengraph-image.tsx.
export const metadata: Metadata = {
  metadataBase: new URL("https://pantau.arsyadkamaluddin.com"),
  title: { default: SITE, template: `%s · ${SITE}` },
  description: DESCRIPTION,
  applicationName: SITE,
  authors: [{ name: "Kamaluddin Arsyad", url: "https://arsyadkamaluddin.com" }],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: SITE,
    title: SITE,
    description: DESCRIPTION,
    locale: "id_ID",
  },
  twitter: { card: "summary_large_image", title: SITE, description: DESCRIPTION },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  viewportFit: "cover", // full-bleed video; floating buttons use env(safe-area-inset-*)
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="id"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
