import type { Metadata } from "next";

// The broadcaster page is private: keep it out of search results.
export const metadata: Metadata = {
  title: "Kamera Siaran",
  robots: { index: false, follow: false },
};

export default function CamLayout({ children }: LayoutProps<"/cam">) {
  return children;
}
