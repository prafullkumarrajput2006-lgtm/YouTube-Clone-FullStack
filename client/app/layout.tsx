import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "VideoHub — Stream, Share & Discover Videos",
  description: "Full-stack video streaming and creator platform built with Next.js, Express, and MongoDB",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="bg-zinc-950 text-zinc-100 antialiased selection:bg-rose-500/30 selection:text-rose-200">
        {children}
      </body>
    </html>
  );
}
