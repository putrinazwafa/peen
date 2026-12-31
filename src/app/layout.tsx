import type { Metadata } from "next";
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

export const metadata: Metadata = {
  title: "Student OS • Dashboard Kuliah Pribadi",
  description:
    "Dashboard kuliah pribadi untuk jadwal MK, To-Do List & Deadline, Materi Perkuliahan, dan Study Buddy AI terintegrasi Telegram.",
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
