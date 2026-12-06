import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "SIGAP-PENS | Dashboard GIS Prediksi Risiko Kecelakaan Lalu Lintas Real-Time",
  description:
    "SIGAP-PENS: Web Dashboard GIS untuk Sistem Prediksi Risiko Kecelakaan Lalu Lintas Real-Time Berbasis IoT, Computer Vision (YOLO & DeepSORT), dan Machine Learning (Proyek Akhir PENS).",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      data-theme="dark"
      className={`${ibmPlexSans.variable} ${ibmPlexMono.variable}`}
    >
      <body className="antialiased selection:bg-sky-500/30">{children}</body>
    </html>
  );
}
