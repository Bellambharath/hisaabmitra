import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Kalam } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Handwriting font with Devanagari, used only to render the synthetic sample bills.
const kalam = Kalam({ variable: "--font-kalam", weight: ["400", "700"], subsets: ["latin", "devanagari"] });

export const metadata: Metadata = {
  title: { default: "HisaabMitra · AI munim for MSMEs", template: "%s · HisaabMitra" },
  description: "An agentic back office for India's small businesses: read bills from a photo, check GST against GSTR-2B before filing, track the MSME 45-day payment rule, and approve every filing yourself.",
};

export const viewport: Viewport = { themeColor: "#047857", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${kalam.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
