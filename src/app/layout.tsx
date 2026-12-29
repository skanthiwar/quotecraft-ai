import type { Metadata, Viewport } from "next";
import { PWA_THEME } from "@/lib/pwa";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
});

export const metadata: Metadata = {
  title: "QuoteCraft AI",
  description:
    "Turn client briefs into professional, GST-ready proposals and quotations.",
  // iPhone home-screen app: full screen, with a name under the icon and the generated touch icon.
  appleWebApp: { capable: true, title: "QuoteCraft", statusBarStyle: "default" },
  icons: { apple: [{ url: "/pwa-icons/apple-180.png", sizes: "180x180", type: "image/png" }] },
};

// The phone's address bar and status bar take the brand colour.
export const viewport: Viewport = { themeColor: PWA_THEME };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${jakarta.variable} h-full`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
