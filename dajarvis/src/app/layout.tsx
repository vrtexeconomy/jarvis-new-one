import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Chakra_Petch, IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

const chakra = Chakra_Petch({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-chakra",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-mono",
  display: "swap",
});

const plexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "J.A.R.V.I.S. — Voice Console",
  description:
    "Speech-to-text pipeline for jarvis-new-one, ported from Mark LVIII: wake word, voice activity detection, self-echo guard, push-to-talk and intent dispatch.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${chakra.variable} ${plexMono.variable} ${plexSans.variable}`}>
      <body className="bg-void text-[#c9d6e0] antialiased">{children}</body>
    </html>
  );
}
