import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Peen OS • Dashboard Kuliah & Pribadi",
    short_name: "Peen OS",
    description:
      "Dashboard pribadi Peen untuk Jadwal Kuliah, To-Do & Pengingat, Materi Perkuliahan, Catatan Kilat, dan Study Buddy AI.",
    start_url: "/",
    display: "standalone",
    background_color: "#fdf2f6",
    theme_color: "#f472b6",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
