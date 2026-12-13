import type { Metadata, Viewport } from "next";
import { Inter, Geist_Mono } from "next/font/google";
import "./globals.css";
import { DESCRIPTION, SITE_NAME, SITE_URL, TAGLINE } from "./lib/seo";
import { Analytics } from "@vercel/analytics/next";
import { IconsBoot } from "./components/IconsBoot";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  axes: ["opsz"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME}: ${TAGLINE} | open-source generative UI for AI apps`, template: `%s | ${SITE_NAME}` },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: ["generative UI", "AI chat UI", "LLM streaming", "Three.js", "WebGPU", "KaTeX", "React", "Next.js", "shadcn", "BoardUI", "open source"],
  authors: [{ name: "Amon", url: "https://github.com/Amon20044" }],
  alternates: { canonical: "/" },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-snippet": -1, "max-image-preview": "large", "max-video-preview": "large" } },
  openGraph: { type: "website", url: "/", siteName: SITE_NAME, title: `${SITE_NAME}: ${TAGLINE}`, description: DESCRIPTION, images: [{ url: "/genui-1.png", alt: "Netra renders interactive interfaces, charts, formulas and 3D inside an AI answer" }] },
  twitter: { card: "summary_large_image", title: `${SITE_NAME}: ${TAGLINE}`, description: DESCRIPTION, images: ["/genui-1.png"] },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#121212" },
  ],
  colorScheme: "light dark",
};

/** Applies saved theme (light/dark) and BoardUI accent before first paint so there is zero flash. */
const THEME_BOOT = `(function(){try{var t=localStorage.getItem("netra:theme");var a=localStorage.getItem("netra:accent");var d=document.documentElement;if(t==="dark")d.classList.add("dark");else d.classList.remove("dark");if(a&&/^(blue|violet|pink|red|orange|green|graphite)$/.test(a))d.setAttribute("data-accent",a);else d.setAttribute("data-accent","blue");}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-accent="blue"
      className={`${inter.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <IconsBoot />
        <Analytics />
      </body>
    </html>
  );
}
