import type { Metadata } from "next";

// Shared documents must never appear in search results or leak their address through the Referer header.
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default function PublicLayout({ children }: LayoutProps<"/">) {
  return <div className="min-h-screen bg-canvas">{children}</div>;
}
