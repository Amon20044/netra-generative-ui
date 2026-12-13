import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Netra",
    short_name: "Netra",
    description: "Answers you can use: interactive interfaces, charts, formulas and 3D inside an AI answer.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#155dfc",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
