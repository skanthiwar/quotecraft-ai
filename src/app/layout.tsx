import type { Metadata, Viewport } from "next";
import { PWA_THEME } from "@/lib/pwa";
import { Inter, Newsreader } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

// A refined serif for headings; Inter stays for body text, forms and numbers.
const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "QuoteCraft AI",
  description:
    "Turn client briefs into professional, GST-ready proposals and quotations.",
  // iPhone home-screen app: full screen, with a name under the icon and the generated touch icon.
  appleWebApp: { capable: true, title: "QuoteCraft", statusBarStyle: "default" },
  // Set explicitly: listing only the Apple icon made Next drop the file-based icon, so the page had no favicon link at all.
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/pwa-icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    shortcut: [{ url: "/favicon.ico" }],
    apple: [{ url: "/pwa-icons/apple-180.png", sizes: "180x180", type: "image/png" }],
  },
};

// The phone's address bar and status bar take the brand colour.
export const viewport: Viewport = { themeColor: PWA_THEME };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${newsreader.variable} h-full`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
