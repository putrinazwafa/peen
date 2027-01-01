import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Quicksand } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-plus-jakarta",
});

const quicksand = Quicksand({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-quicksand",
});

export const viewport: Viewport = {
  themeColor: "#f472b6",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  title: "Peen OS • Dashboard Kuliah & Pribadi",
  description:
    "Dashboard pribadi Peen untuk jadwal MK, To-Do List & Pengingat Telegram, Materi Perkuliahan, Catatan Kilat, dan Study Buddy AI.",
  applicationName: "Peen OS",
  appleWebApp: {
    capable: true,
    title: "Peen OS",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className={`${plusJakarta.variable} ${quicksand.variable}`}>
      <body className="font-sans min-h-screen">{children}</body>
    </html>
  );
}
